import type { TelegramGroupContext } from '../composer/TelegramComposerService.js';
import type { ResolvedWorkGroup } from '../ManageTelegramWorkGroups.js';
import type { TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';
import type { Ctx } from './context.js';
import { escapeHtml, formatSenderName } from './format.js';
import { promptOnboardingIfNeeded } from './groups.js';
import { fallbackFilename } from './mediaAttachments.js';
import { incidentOf, isCSharpFixerChat, mixedLinkedOutsider, sendReply } from './shared.js';
import type { TelegramMessage } from './types.js';

// Сбой подключения человека после успешной расшифровки — не путать с ошибкой расшифровки.
export class VoiceOnboardingError extends Error {
  constructor(readonly cause: unknown) {
    super('voice onboarding failed');
  }
}

export function excerptVoiceTranscript(text: string, limit: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, limit - 38).trimEnd()}…\n\n(Полный текст учтён в новой задаче)`;
}

export async function handleGroupVoice(
  c: Ctx,
  msg: TelegramMessage,
  attachments: readonly TelegramDraftAttachment[],
  sourceKey: string,
  ownerUserId: string | null,
  workGroup: ResolvedWorkGroup | null,
): Promise<void> {
  if (!msg.from || !msg.voice || !c.deps.voiceTranscriber) return;
  if (wasVoiceSourceProcessed(c, sourceKey)) return;
  c.processedVoiceSources.set(sourceKey, Date.now());

  try {
    const downloaded = await c.deps.client.downloadFile?.(msg.voice.file_id);
    if (!downloaded) throw new Error('Telegram voice file could not be downloaded');

    const transcript = await c.deps.voiceTranscriber.transcribe({
      data: downloaded.data,
      filename: downloaded.filename || fallbackFilename('voice', msg.message_id, 'audio/ogg'),
      mimeType: msg.voice.mime_type?.trim() || downloaded.mimeType || 'audio/ogg',
    });

    // Рабочая группа: неподключённому — инструкция, расшифровка ждёт подключения. Сбой здесь
    // не «ошибка расшифровки»: текст уже есть, поэтому пробрасываем — Telegram повторит доставку.
    const outsider = workGroup ? await mixedLinkedOutsider(c, msg, workGroup) : false;
    const voiceIncident = outsider ? null : incidentOf(c, msg.chat.id, workGroup, transcript);
    if (workGroup && !outsider && !isCSharpFixerChat(c, msg.chat.id) && !voiceIncident) {
      let waiting: boolean;
      try {
        waiting = await promptOnboardingIfNeeded(c, msg, workGroup, transcript, sourceKey);
      } catch (err) {
        c.processedVoiceSources.delete(sourceKey);
        throw new VoiceOnboardingError(err);
      }
      if (waiting) return;
    }

    const botLabel = c.deps.botUsername?.trim()
      ? `@${escapeHtml(c.deps.botUsername.replace(/^@/, ''))}`
      : 'ProjectsFlow Bot';
    const preview = excerptVoiceTranscript(transcript, 3_000);
    await sendReply(c, 
      msg.chat.id,
      `🎙 <b>Расшифровка голосового</b>\n` +
        `<blockquote>${escapeHtml(preview)}</blockquote>\n` +
        `🆕 <b>Новая задача</b> · ${botLabel}\n` +
        `<i>Переформулирую и предложу создать её ниже.</i>`,
    );

    const groupCtx: TelegramGroupContext = {
      ownerUserId,
      senderName: formatSenderName(msg.from),
      groupTitle: msg.chat.title ?? null,
      ...(voiceIncident ? { incident: voiceIncident } : {}),
    };
    await c.deps.composer.startFromMessage(
      msg.from.id,
      msg.chat.id,
      transcript,
      groupCtx,
      attachments,
      { sourceKey, background: true, sourceMessageId: msg.message_id, sourceThreadId: msg.message_thread_id ?? null, ...(msg.reply_to_message?.message_id ? { reply: true, replyToMessageId: msg.reply_to_message.message_id } : {}) },
    );
  } catch (err) {
    if (err instanceof VoiceOnboardingError) throw err.cause;
    c.processedVoiceSources.delete(sourceKey);
    console.warn('[tg-webhook] voice transcription failed:', err);
    await sendReply(c, 
      msg.chat.id,
      '⚠️ Не удалось расшифровать голосовое. Отправьте его ещё раз или напишите задачу текстом.',
    );
  }
}

export function wasVoiceSourceProcessed(c: Ctx, sourceKey: string): boolean {
  const now = Date.now();
  const ttlMs = 24 * 60 * 60 * 1_000;
  for (const [key, processedAt] of c.processedVoiceSources) {
    if (now - processedAt > ttlMs) c.processedVoiceSources.delete(key);
  }
  return c.processedVoiceSources.has(sourceKey);
}

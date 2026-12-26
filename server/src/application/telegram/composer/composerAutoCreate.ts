import { parseComposerMessage } from './parseComposerMessage.js';
import { coAssigneeAiText, coAssigneesOf } from './coAssignees.js';
import { AI_RESUME_AUTO_CREATE_SECONDS, AI_RESUME_WINDOW_MS, AUTO_RETRY_SECONDS, STALE_CONFIRMATION_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { finalize } from './composerFinalize.js';
import { finalizeSegments } from './composerFinalizeSegments.js';
import { enrichDraft } from './composerIntake.js';
import { stopActiveSpinner } from './composerIo.js';
import { isCSharpFixerDraft } from './composerOrigins.js';
import { buildAiText } from './composerResolution.js';
import { retryOrClose } from './composerRetry.js';

// Фоновый тик. Дедлайн и claim живут в БД, поэтому рестарт/несколько инстансов безопасны:
// конкретный черновик из composing в confirming переведёт только один процесс.
export async function processDueAutoCreate(c: ComposerCtx, limit = 25): Promise<number> {
  // Первый тик после старта: сначала подхватываем разборы, оборванные перезапуском, — иначе
  // этот же тик сделал бы из них сырые задачи.
  if (!c.orphansChecked) {
    c.orphansChecked = true;
    try {
      const resumed = await resumeOrphanedCompose(c);
      if (resumed > 0) console.log(`[tg-composer] resumed interrupted AI compose: ${resumed}`);
    } catch (err) {
      console.warn('[tg-composer] resume of interrupted AI compose failed:', err);
    }
  }
  await c.deps.drafts.recoverStaleConfirmations(
    STALE_CONFIRMATION_SECONDS,
    AUTO_RETRY_SECONDS,
  );
  const due = await c.deps.drafts.listDueForAutoCreate(limit);
  let processed = 0;
  for (const candidate of due) {
    const draft = await c.deps.drafts.claimForConfirmation(candidate.id, true);
    if (!draft) continue;
    await stopActiveSpinner(c, draft.id);
    processed += 1;
    try {
      const messageId = draft.tgMessageId ?? undefined;
      if (draft.segments) {
        await finalizeSegments(c,
          draft,
          draft.creatorUserId,
          draft.tgChatId,
          messageId,
          null,
          { alreadyClaimed: true, automatic: true },
        );
      } else {
        await finalize(c,
          draft,
          draft.creatorUserId,
          draft.tgChatId,
          messageId,
          null,
          { alreadyClaimed: true, automatic: true },
        );
      }
    } catch (err) {
      console.warn(`[tg-composer] auto-create draft ${draft.id} failed:`, err);
      await retryOrClose(c, draft, true);
    }
  }
  return processed;
}

// ИИ-разбор живёт в памяти процесса: перезапуск (выкладка, падение) обрывал его, черновик
// оставался в composing, ждать результат было некому, и через 10 минут авто-создание делало
// сырую задачу без проекта и перефразирования. Повторяем такие разборы в новом процессе.
// Исходное сообщение не хранится — разбираем текст черновика, ответственного из него
// подставляем по умолчанию.
export async function resumeOrphanedCompose(c: ComposerCtx): Promise<number> {
  const createdAfter = new Date(c.bootedAt.getTime() - AI_RESUME_WINDOW_MS);
  const orphans = await c.deps.drafts.listOrphanedAiDrafts(c.bootedAt, createdAfter, 20);
  let resumed = 0;
  for (const orphan of orphans) {
    if (!orphan.aiStartedAt) continue;
    const draft = await c.deps.drafts.claimAiResume(orphan.id, orphan.aiStartedAt, AI_RESUME_AUTO_CREATE_SECONDS);
    if (!draft) continue;
    resumed += 1;
    const text = draft.taskText ?? '';
    const parsed = { ...parseComposerMessage(text), projectQuery: null, assigneeQuery: null };
    void enrichDraft(c,
      draft,
      draft.creatorUserId,
      draft.tgChatId,
      text,
      parsed,
      // Исходного сообщения нет: проект черновика считаем угаданным (запасным), не явным.
      { projectId: draft.projectId, taskText: text, pinned: false },
      coAssigneesOf(draft.segments).length >= 2
        ? coAssigneeAiText(text, coAssigneesOf(draft.segments))
        : buildAiText(c, text, null),
      draft.targetStatus,
      false,
      draft.tgMessageId,
    ).catch((err) => console.warn(`[tg-composer] resumed compose ${draft.id} failed:`, err));
  }
  return resumed;
}

// Точка входа из HandleTelegramWebhook: не-командное, не-reply сообщение → задача.
// Любое сообщение прогоняется через простой/быстрый AI-compose (перефраз + авто проект/
// ответственный/дедлайн); пока AI думает — «Ожидайте, перефразирую…» со спиннером. Если AI
// недоступен (диспетчер офлайн / job упал / таймаут / битый JSON) — тихий откат на ручной
// флоу. Все AI-вызовы best-effort: любая ошибка только логируется, бот остаётся рабочим.
export async function isCSharpFixerSource(c: ComposerCtx, sourceKey: string): Promise<boolean> {
  const draft = await c.deps.drafts.findBySourceKey(sourceKey);
  return draft !== null && isCSharpFixerDraft(c, draft);
}

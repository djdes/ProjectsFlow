import { extractImageSrcs, splitDescription } from '../../../domain/task/digestFormat.js';
import { signAttachmentUrl } from '../../attachments/signedAttachmentUrl.js';
import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import {
  buildTaskTelegramContent,
  buildTaskTelegramFallbackContent,
  buildTaskTelegramRichContent,
} from '../taskTelegramContent.js';
import type { SendRichMessageMediaInput } from '../TelegramClient.js';
import { sendProjectList } from './commands.js';
import { BROWSE_LIMIT, TG_ATTACHMENT_URL_TTL_SECONDS } from './constants.js';
import type { Ctx } from './context.js';
import { escapeHtml } from './format.js';
import { sendReply, sendReturningId, visibleTasks } from './shared.js';

export async function handleBrowseCallback(c: Ctx, cq: TelegramCallbackQuery): Promise<void> {
  const data = cq.data ?? '';
  // В личном чате chat.id === from.id. Для «старых» сообщений (>48ч) Telegram НЕ
  // присылает cq.message — берём chat из from.id, иначе кнопки старого /tasks ложно
  // ругались бы «Привяжи Telegram», хотя аккаунт привязан. См.
  // core.telegram.org/bots/api#callbackquery («message ... not available if too old»).
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Сначала привяжи Telegram: в профиле на сайте нажми «Login with Telegram», затем отправь /start.',
      showAlert: true,
    });
    return;
  }
  // bt:root — экран «По проектам» из меню по ответственным.
  if (data === 'bt:root') {
    await sendProjectList(c, chatId, userId);
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  // bt:p:<projectId> | bt:t:<taskId>
  const body = data.slice('bt:'.length);
  const kind = body.slice(0, 2);
  const arg = body.slice(2);

  if (kind === 'p:') {
    const projectId = arg;
    const membership = await c.deps.members.findForProject(projectId, userId);
    if (!membership) {
      await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет доступа к проекту.', showAlert: true });
      return;
    }
    const tasks = await visibleTasks(c, 
      userId,
      (await c.deps.tasks.listByProject(projectId)).filter((t) => t.status !== 'done'),
    );
    if (tasks.length === 0) {
      await sendReply(c, chatId, '✨ В этом проекте нет открытых задач.');
      await c.deps.client.answerCallbackQuery(cq.id);
      return;
    }
    const shown = tasks.slice(0, BROWSE_LIMIT);
    const rows = shown.map((t) => {
      // Есть картинки в описании → префикс 🖼 (в кнопке видно, что внутри фото).
      const hasImg = extractImageSrcs(t.description).length > 0;
      // Лейбл — plain-НАЗВАНИЕ (первая непустая строка без markdown), не обрывок описания.
      const cap = hasImg ? 52 : 56;
      const title = splitDescription(t.description).name;
      const clipped = title.length <= cap ? title : title.slice(0, cap - 1).trimEnd() + '…';
      return [{ text: `${hasImg ? '🖼 ' : ''}${clipped}`, callback_data: `bt:t:${t.id}` }];
    });
    const note =
      tasks.length > BROWSE_LIMIT
        ? `\n\n<i>Показаны первые ${BROWSE_LIMIT} из ${tasks.length}.</i>`
        : '';
    await sendReply(c, chatId, `📋 <b>Задачи:</b> (нажми, чтобы открыть)${note}`, {
      inline_keyboard: rows,
    });
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }

  if (kind === 't:') {
    const taskId = arg;
    const task = await c.deps.tasks.getById(taskId);
    if (!task) {
      await c.deps.client.answerCallbackQuery(cq.id, { text: 'Задача удалена.', showAlert: true });
      return;
    }
    const membership = await c.deps.members.findForProject(task.projectId, userId);
    // Общий проект (db/182): скрытая правилами задача — как чужая.
    if (!membership || (await visibleTasks(c, userId, [task])).length === 0) {
      await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет доступа к задаче.', showAlert: true });
      return;
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    const base = c.deps.appUrl.replace(/\/$/, '');
    const url = `${base}/projects/${task.projectId}?task=${task.id}`;
    const taskAttachments = await c.deps.attachments.listByTask(task.id).catch((err) => {
      console.warn('[tg-webhook] list task attachments failed:', err);
      return [];
    });
    const attachmentsById = new Map(
      taskAttachments.map((attachment) => [attachment.id, attachment]),
    );
    const attachmentData = new Map<string, Buffer | null>();
    const readAttachment = async (attachmentId: string): Promise<Buffer | undefined> => {
      if (attachmentData.has(attachmentId)) {
        return attachmentData.get(attachmentId) ?? undefined;
      }
      const attachment = attachmentsById.get(attachmentId);
      if (!attachment) return undefined;
      const stored = await c.deps.attachmentStorage.read(attachment.storageKey).catch((err) => {
        console.warn('[tg-webhook] read task attachment failed:', err);
        return null;
      });
      const data = stored?.data ?? null;
      attachmentData.set(attachmentId, data);
      return data ?? undefined;
    };
    const now = Date.now();
    const content = buildTaskTelegramContent(task.description, taskAttachments, (attachmentId) =>
      signAttachmentUrl(
        base,
        `/api/attachments/${attachmentId}`,
        c.deps.signingSecret,
        TG_ATTACHMENT_URL_TTL_SECONDS,
        now,
      ),
    );
    const registerMessage = async (messageId: number | null): Promise<void> => {
      if (messageId === null) return;
      try {
        await c.deps.taskMessages.upsert({
          tgChatId: chatId,
          tgMessageId: messageId,
          recipientUserId: userId,
          taskId: task.id,
          projectId: task.projectId,
        });
      } catch (err) {
        console.warn('[tg-webhook] task content message upsert failed:', err);
      }
    };

    const richFooter =
      `<footer><a href="${escapeHtml(url)}">Открыть в ProjectsFlow</a><br/>` +
      `↩️ Ответь reply'ем на это сообщение, чтобы добавить комментарий.</footer>`;
    // One task must remain one Telegram message. Bot API 10.2 can embed photos, videos,
    // animations and audio directly in this rich card. General documents aren't accepted as
    // rich media, so the content builder keeps their signed download links in the same card.
    const richContent = buildTaskTelegramRichContent(content, richFooter);
    if (richContent && c.deps.client.sendRichMessage) {
      const richMedia: SendRichMessageMediaInput[] = [];
      // Read sequentially: even within the aggregate upload budget, dozens of concurrent disk
      // reads and Buffer copies create avoidable heap spikes under parallel Telegram requests.
      for (const media of richContent.media) {
        richMedia.push({
          ...media,
          data: await readAttachment(media.attachmentId),
        });
      }
      const result = await c.deps.client
        .sendRichMessage({
          chatId,
          html: richContent.html,
          media: richMedia,
        })
        .catch((err) => {
          console.warn('[tg-webhook] send task rich content failed:', err);
          return null;
        });
      if (result?.kind === 'ok') {
        await registerMessage(result.messageId);
        return;
      } else if (result) {
        const detail = result.kind === 'rate_limited'
          ? `retry_after=${result.retryAfter}`
          : result.description;
        console.warn(
          `[tg-webhook] task rich content rejected: kind=${result.kind}; ${detail}; ` +
            `media_count=${richContent.media.length}`,
        );
        // A forbidden/rate-limited delivery can't be fixed by another immediate send. A
        // transport failure may have reached Telegram despite the lost response, so sending a
        // fallback would risk duplicating the task.
        if (
          result.kind === 'forbidden' ||
          result.kind === 'rate_limited' ||
          (result.kind === 'error' && result.deliveryUnknown)
        ) {
          return;
        }
      } else {
        return;
      }
    }

    // Compatibility fallback preserves the one-task/one-message contract too.
    const fallbackMessageId = await sendReturningId(c, 
      chatId,
      buildTaskTelegramFallbackContent(content, url),
    );
    await registerMessage(fallbackMessageId);
    return;
  }

  await c.deps.client.answerCallbackQuery(cq.id);
}

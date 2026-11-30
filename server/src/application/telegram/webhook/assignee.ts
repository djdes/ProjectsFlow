import {
  buildWorkspaceAssigneeDigestMessage,
  buildWorkspaceAssigneeDigestRichMessage,
} from '../../digest/SendWorkspaceAssigneeDigest.js';
import {
  buildAssigneeTaskCards,
  collectAssigneeProjectTasks,
  resolveAssigneeByName,
} from '../assigneeBrowse.js';
import { telegramIdOfMention } from '../composer/personMatch.js';
import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import { sendAssigneeMenu } from './commands.js';
import type { Ctx } from './context.js';
import { chunk2, escapeHtml } from './format.js';
import { answerNeedsLink, assigneeDeps, sendReply, sendReturningId } from './shared.js';

// ba:<userId> — карточки открытых задач выбранного ответственного (экран 2).
// Охват — проекты НАЖАВШЕГО (гейт членства встроен: listProjectsForUser). Каждая карточка
// регистрируется в telegram_task_messages → reply на неё = комментарий (handleTaskReplyComment).
export async function handleAssigneeCallback(c: Ctx, cq: TelegramCallbackQuery): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) {
    await answerNeedsLink(c, cq.id);
    return;
  }
  const assigneeUserId = (cq.data ?? '').slice('ba:'.length);
  const sent = await sendAssigneeCards(c, chatId, userId, assigneeUserId);
  if (!sent) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Открытых задач не нашлось.',
      showAlert: true,
    });
    return;
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

// Отрисовать карточки открытых задач ответственного (заголовок + карточка на задачу).
// false = задач нет. Каждая карточка регистрируется в telegram_task_messages (reply на неё
// становится комментарием к задаче). Общий код для кнопки ba:<id> и текстового «@Человек».
export async function sendAssigneeCards(
  c: Ctx,
  chatId: number,
  viewerUserId: string,
  assigneeUserId: string,
): Promise<boolean> {
  const result = await buildAssigneeTaskCards(
    assigneeDeps(c),
    viewerUserId,
    assigneeUserId,
    c.deps.appUrl,
  );
  if (result.cards.length === 0) return false;
  const who = result.assigneeName ?? 'Ответственный';
  const extra =
    result.totalCount > result.cards.length
      ? ` (первые ${result.cards.length} из ${result.totalCount})`
      : '';
  await sendReply(c, chatId, `👤 <b>${escapeHtml(who)}</b> — открытые задачи${extra}:`);
  for (const card of result.cards) {
    const messageId = await sendReturningId(c, chatId, card.text, card.keyboard);
    if (messageId !== null) {
      try {
        await c.deps.taskMessages.upsert({
          tgChatId: chatId,
          tgMessageId: messageId,
          recipientUserId: viewerUserId,
          taskId: card.taskId,
          projectId: card.projectId,
        });
      } catch (err) {
        console.warn('[tg-webhook] assignee card taskMessage upsert failed:', err);
      }
    }
  }
  return true;
}

// Сводка открытых задач ОДНОГО человека — в формате «сводки по ответственным» (одно rich-
// сообщение, задачи сгруппированы по проектам). false = задач нет. Тот же билдер, что у
// ежедневной сводки (buildWorkspaceAssigneeDigest*), чтобы вид был единый.
export async function sendAssigneeDigest(
  c: Ctx,
  chatId: number,
  viewerUserId: string,
  assigneeUserId: string,
  // Группа: личные заметки показываем только самому их владельцу (requester — кто спросил).
  // undefined — личный чат с ботом, ограничений нет.
  group?: { readonly requesterUserId: string | null },
): Promise<boolean> {
  const { displayName, projects } = await collectAssigneeProjectTasks(
    assigneeDeps(c),
    viewerUserId,
    assigneeUserId,
    group ? { requesterUserId: group.requesterUserId } : {},
  );
  if (projects.length === 0) return false;

  // Привязки TG нет (нашёлся по имени) — в заголовке просто имя.
  const link = await c.deps.users.getTelegramLink(assigneeUserId).catch(() => null);
  const name = displayName ?? 'Участник';
  const richHtml = buildWorkspaceAssigneeDigestRichMessage({
    displayName: name,
    telegramLink: link,
    projects,
    appUrl: c.deps.appUrl,
  });
  const fallbackHtml = buildWorkspaceAssigneeDigestMessage({
    displayName: name,
    telegramLink: link,
    projects,
    appUrl: c.deps.appUrl,
  });

  let messageId: number | null = null;
  let allowFallback = !c.deps.client.sendRichMessage;
  if (c.deps.client.sendRichMessage) {
    try {
      const res = await c.deps.client.sendRichMessage({ chatId, html: richHtml });
      if (res.kind === 'ok') messageId = res.messageId;
      else allowFallback = res.kind === 'error' && res.deliveryUnknown !== true;
    } catch (err) {
      console.warn('[tg-webhook] assignee digest rich failed:', err);
      allowFallback = false;
    }
  }
  if (messageId === null && allowFallback) {
    const res = await c.deps.client
      .sendMessage({ chatId, text: fallbackHtml, parseMode: 'HTML', disableWebPagePreview: true })
      .catch(() => null);
    if (res?.kind === 'ok') messageId = res.messageId;
  }
  if (messageId === null) return false;
  // Reply на эту сводку — комментарий к задаче из неё (по цитате названия или кнопкой).
  await c.deps.messageTasks
    ?.attach({
      chatId,
      messageId,
      tasks: projects.flatMap((group) =>
        group.tasks.map((task) => ({ taskId: task.id, projectId: group.project.id })),
      ),
    })
    .catch((err: unknown) => console.warn('[tg-webhook] assignee digest message tasks failed:', err));
  return true;
}

// «@Bot @Человек» (в группе) / «@Человек» (в личке) без текста задачи → открытые задачи
// этого человека по проектам (сводка «что осталось»). Резолв имени — среди тех, у кого есть
// открытые задачи (fuzzyMatch по displayName); неоднозначность → кнопки выбора; нет — подсказка.
export async function handleAssigneeTasksRequest(
  c: Ctx,
  chatId: number,
  tgUserId: number,
  isGroup: boolean,
  assigneeQuery: string,
): Promise<void> {
  const ownerUserId = isGroup
    ? await c.deps.groupOwners.getOwnerUserId(chatId)
    : await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!ownerUserId) {
    await sendReply(c, 
      chatId,
      isGroup
        ? '⚠️ Группа не привязана к аккаунту. Отправь /start, чтобы привязать её к себе.'
        : '⚠️ Сначала привяжи Telegram через /profile.',
    );
    return;
  }

  // В группе сводку видят все: чужие личные заметки в неё не попадают (см. sendAssigneeDigest).
  const groupScope = isGroup
    ? { requesterUserId: await c.deps.users.findUserIdByTelegramUserId(tgUserId) }
    : undefined;

  // Случайно просочившееся упоминание САМОГО бота (@Bot) — не «человек», показываем меню.
  const bu = c.deps.botUsername;
  if (bu && assigneeQuery.toLowerCase() === bu.toLowerCase()) {
    return sendAssigneeMenu(c, chatId, ownerUserId);
  }

  // 1) Резолв по Telegram @username — в TG людей упоминают именно так (@hotspotping), а не
  //    по отображаемому имени. Нашли пользователя → сразу его карточки.
  if (assigneeQuery.length > 0) {
    const tgId = telegramIdOfMention(assigneeQuery);
    const byUsername = tgId !== null
      ? await c.deps.users.findUserIdByTelegramUserId(tgId)
      : await c.deps.users.findUserIdByTelegramUsername(assigneeQuery);
    if (byUsername) {
      const sent = await sendAssigneeDigest(c, chatId, ownerUserId, byUsername, groupScope);
      if (!sent) {
        const who = tgId !== null ? 'этого человека' : `@${escapeHtml(assigneeQuery)}`;
        await sendReply(c, chatId, `✨ У ${who} нет открытых задач в проектах.`);
      }
      return;
    }
  }

  // 2) Фоллбэк: по отображаемому имени среди тех, у кого есть открытые задачи.
  const res = await resolveAssigneeByName(assigneeDeps(c), ownerUserId, assigneeQuery);
  if (res.kind === 'no_projects') {
    await sendReply(c, chatId, '📭 Пока нет проектов с открытыми задачами.');
    return;
  }
  if (res.kind === 'none') {
    await sendReply(c, 
      chatId,
      `🤷 Не нашёл «${escapeHtml(assigneeQuery)}» среди тех, у кого есть открытые задачи. Проверь имя или открой меню: /tasks`,
    );
    return;
  }
  if (res.kind === 'ambiguous') {
    const rows = chunk2(
      res.options.map((o) => ({
        text: `👤 ${o.name.slice(0, 32)} (${o.count})`,
        callback_data: `ba:${o.userId}`,
      })),
    );
    await sendReply(c, chatId, '🔎 Уточни, кто именно:', { inline_keyboard: rows });
    return;
  }
  const sent = await sendAssigneeDigest(c, chatId, ownerUserId, res.assigneeUserId, groupScope);
  if (!sent) {
    await sendReply(c, chatId, `✨ У «${escapeHtml(res.assigneeName)}» нет открытых задач.`);
  }
}

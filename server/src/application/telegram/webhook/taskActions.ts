import {
  ApprovalPrAlreadyClosedError,
  ApprovalPrMergeConflictError,
  ApprovalPrNotFoundError,
} from '../../../domain/approval-summary/errors.js';
import { GithubNotConnectedError } from '../../../domain/github/errors.js';
import { NotTaskApproverError, TaskNotPendingApprovalError } from '../../../domain/task/errors.js';
import type { Task } from '../../../domain/task/Task.js';
import { requireTaskDeleteAccess, requireTaskReadAccess } from '../../task/taskAuthorization.js';
import type { TaskRepository } from '../../task/TaskRepository.js';
import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import {
  closeProposalResolvedKeyboard,
  taskActionKeyboard,
  taskCompletedKeyboard,
  taskDeleteKeyboard,
} from '../taskActionKeyboard.js';
import type { Ctx } from './context.js';
import { escapeHtml, excerptShort } from './format.js';
import { answerNeedsLink, sendReply } from './shared.js';

// Общий гейт callback'а: резолв юзера + задача + членство. null → уже ответили alert'ом.
export async function resolveTaskAction(
  c: Ctx,
  cq: TelegramCallbackQuery,
  taskId: string,
): Promise<{ userId: string; task: NonNullable<Awaited<ReturnType<TaskRepository['getById']>>> } | null> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) {
    await answerNeedsLink(c, cq.id);
    return null;
  }
  const task = await c.deps.tasks.getById(taskId);
  if (!task) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Задача удалена.', showAlert: true });
    return null;
  }
  try {
    // The HTTP task gate also handles personal/delegated inbox tasks. Membership
    // alone incorrectly rejects an assignee who is not a member of a private inbox.
    await requireTaskReadAccess(c.deps, task.projectId, task.id, userId);
  } catch {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет доступа к задаче.', showAlert: true });
    return null;
  }
  return { userId, task };
}

// Карточка задачи (после «Отменить» / для повторного показа действий).
export async function renderTaskCard(c: Ctx, chatId: number, messageId: number, task: Pick<Task, 'description' | 'status'>, taskId: string): Promise<void> {
  await c.deps.client.editMessageText({
    chatId,
    messageId,
    text: `${task.status === 'manual' ? '▶️ <b>В работе</b>\n' : '📌 '}${escapeHtml(excerptShort(task.description, 300))}`,
    parseMode: 'HTML',
    disableWebPagePreview: true,
    replyMarkup: taskActionKeyboard(taskId, task.status),
  });
}

// Карточка «завершено» с кнопкой отмены.
export async function renderCompleted(
  c: Ctx,
  chatId: number,
  messageId: number,
  description: string | null,
  name: string | null,
  taskId: string,
  awaitingApproval = false,
): Promise<void> {
  const who = name ? ` · ${escapeHtml(name)}` : '';
  await c.deps.client.editMessageText({
    chatId,
    messageId,
    text: `${awaitingApproval ? '📨 <b>На утверждении</b>' : '✅ <b>Завершено</b>'}${who}\n${escapeHtml(excerptShort(description, 300))}`,
    parseMode: 'HTML',
    disableWebPagePreview: true,
    replyMarkup: awaitingApproval
      ? { inline_keyboard: [[{ text: '💬 Комментировать', callback_data: `nc:${taskId}` }]] }
      : taskCompletedKeyboard(taskId),
  });
}

export async function handlePersonalDigestPage(c: Ctx, cq: TelegramCallbackQuery, data: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(data) || !cq.message) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Эта кнопка устарела.', showAlert: true });
    return;
  }
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) return answerNeedsLink(c, cq.id);
  // Only the actor's tasks, delivered to their linked DM, even for forwarded buttons.
  await c.deps.client.answerCallbackQuery(cq.id, { text: 'Загружаю следующие задачи…' });
  const result = await c.deps.sendPersonalDigestPage(data, userId, cq.message.chat.id, cq.message.message_id);
  if (result.sentCount === 0) await sendReply(c, cq.from.id, 'Больше доступных задач в этой сводке нет.');
}

export async function handleTaskWork(c: Ctx, cq: TelegramCallbackQuery, taskId: string): Promise<void> {
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  if (task.status === 'manual') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Уже в работе.' });
    return;
  }
  if (task.status === 'done' || task.status === 'pending_approval') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Задача уже сдана. Откройте её актуальную карточку.', showAlert: true });
    return;
  }
  let updated: Task;
  try {
    updated = await c.deps.moveTask.execute({
      projectId: task.projectId, ownerUserId: userId, taskId,
      // Human work must never enter the worker's todo/in_progress pipeline.
      targetStatus: 'manual', beforeTaskId: null, afterTaskId: null,
    });
  } catch {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Не удалось взять задачу в работу.', showAlert: true });
    return;
  }
  c.deps.notifyStatusChanged(task.projectId, taskId, task.status, updated.status, userId);
  c.deps.notifyTaskChanged(task.projectId);
  await c.deps.client.answerCallbackQuery(cq.id, { text: '▶️ В работе' });
  if (cq.message) await renderTaskCard(c, cq.message.chat.id, cq.message.message_id, updated, taskId);
}

export async function handleTaskDelete(c: Ctx, cq: TelegramCallbackQuery, data: string): Promise<void> {
  const confirmed = data.startsWith('y:');
  const cancelled = data.startsWith('n:');
  const taskId = confirmed || cancelled ? data.slice(2) : data;
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { task, userId } = ctx;
  const chatId = cq.message?.chat.id ?? cq.from.id;
  if (cancelled) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Задача оставлена.' });
    if (cq.message) await renderTaskCard(c, chatId, cq.message.message_id, task, taskId);
    return;
  }
  try {
    await requireTaskDeleteAccess(c.deps, task.projectId, taskId, userId, 'delete_task');
  } catch {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет права удалять эту задачу.', showAlert: true });
    return;
  }
  if (!confirmed) {
    await c.deps.client.answerCallbackQuery(cq.id);
    await c.deps.client.sendMessage({
      chatId, parseMode: 'HTML',
      text: `Переместить в корзину «${escapeHtml(excerptShort(task.description, 160))}»?`,
      replyMarkup: taskDeleteKeyboard(taskId),
    });
    return;
  }
  try {
    await c.deps.deleteTask.execute(task.projectId, userId, taskId);
  } catch {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Не удалось удалить задачу.', showAlert: true });
    return;
  }
  c.deps.notifyTaskChanged(task.projectId);
  await c.deps.client.answerCallbackQuery(cq.id, { text: '🗑 В корзине' });
  if (cq.message) await c.deps.client.editMessageText({
    chatId, messageId: cq.message.message_id, parseMode: 'HTML',
    text: `🗑 <b>В корзине</b>\n${escapeHtml(excerptShort(task.description, 300))}`,
    replyMarkup: { inline_keyboard: [] },
  });
}

// Completion follows the same approval policy as the web app.
export async function handleTaskDone(c: Ctx, cq: TelegramCallbackQuery, taskId: string): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id ?? null;
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  if (task.status === 'done') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Уже завершена.' });
    if (messageId !== null) await renderCompleted(c, chatId, messageId, task.description, null, taskId);
    return;
  }
  let updated: Task;
  try {
    updated = await c.deps.moveTask.execute({
      projectId: task.projectId,
      ownerUserId: userId,
      taskId,
      targetStatus: 'done',
      beforeTaskId: null,
      afterTaskId: null,
    });
  } catch (err) {
    console.warn('[tg-webhook] task complete failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Не удалось завершить.', showAlert: true });
    return;
  }
  c.deps.notifyStatusChanged(task.projectId, taskId, task.status, updated.status, userId);
  c.deps.notifyTaskChanged(task.projectId);
  const awaitingApproval = updated.status === 'pending_approval';
  await c.deps.client.answerCallbackQuery(cq.id, { text: awaitingApproval ? '📨 Отправлено на утверждение' : '✅ Завершено' });
  const name = (await c.deps.users.getById(userId).catch(() => null))?.displayName ?? null;
  if (messageId !== null) await renderCompleted(c, chatId, messageId, task.description, name, taskId, awaitingApproval);
}

// Compact daily-digest action. Unlike a single-task notification, a digest contains many
// tasks, so completing one row must not replace the entire message or its other buttons.
export async function handleDigestTaskDone(
  c: Ctx,
  cq: TelegramCallbackQuery,
  taskId: string,
): Promise<void> {
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  if (task.status === 'done') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Уже завершена.' });
    return;
  }
  let updated: Task;
  try {
    updated = await c.deps.moveTask.execute({
      projectId: task.projectId,
      ownerUserId: userId,
      taskId,
      targetStatus: 'done',
      beforeTaskId: null,
      afterTaskId: null,
    });
  } catch (err) {
    console.warn('[tg-webhook] digest task complete failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Не удалось завершить задачу.',
      showAlert: true,
    });
    return;
  }
  await c.deps.client.answerCallbackQuery(cq.id, { text: updated.status === 'pending_approval' ? 'Отправлено на утверждение' : '✓ Задача завершена' });
  c.deps.notifyStatusChanged(task.projectId, taskId, task.status, updated.status, userId);
  c.deps.notifyTaskChanged(task.projectId);
}

// «↩️ Отменить»: возвращаем задачу из done в прежний статус (status_before_done).
export async function handleTaskUndo(c: Ctx, cq: TelegramCallbackQuery, taskId: string): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id ?? null;
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  if (task.status !== 'done') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Уже в работе.' });
    if (messageId !== null) await renderTaskCard(c, chatId, messageId, task, taskId);
    return;
  }
  const target = task.statusBeforeDone ?? 'todo';
  let updated: Task;
  try {
    updated = await c.deps.moveTask.execute({
      projectId: task.projectId,
      ownerUserId: userId,
      taskId,
      targetStatus: target,
      beforeTaskId: null,
      afterTaskId: null,
      restore: true,
    });
  } catch (err) {
    console.warn('[tg-webhook] task undo failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Не удалось отменить.', showAlert: true });
    return;
  }
  await c.deps.client.answerCallbackQuery(cq.id, { text: '↩️ Возвращено' });
  if (messageId !== null) await renderTaskCard(c, chatId, messageId, updated, taskId);
  c.deps.notifyStatusChanged(task.projectId, taskId, 'done', updated.status, userId);
  c.deps.notifyTaskChanged(task.projectId);
}

// «✅ Закрыть» на предложении (db/101): подтверждает закрытие. Любой участник (viewer+).
export async function handleCloseProposalConfirm(
  c: Ctx,
  cq: TelegramCallbackQuery,
  proposalId: string,
): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id ?? null;
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) {
    await answerNeedsLink(c, cq.id);
    return;
  }
  let result;
  try {
    result = await c.deps.confirmCloseProposal.execute({ proposalId, userId });
  } catch (err) {
    console.warn('[tg-webhook] close-proposal confirm failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Предложение не найдено.', showAlert: true });
    return;
  }
  if (result.status === 'not_member') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет доступа к проекту.', showAlert: true });
    return;
  }
  const name = (await c.deps.users.getById(userId).catch(() => null))?.displayName ?? null;
  const who = name ? ` · ${escapeHtml(name)}` : '';
  await c.deps.client.answerCallbackQuery(cq.id, {
    text: result.status === 'confirmed' ? '✅ Закрыто' : 'Уже обработано',
  });
  if (messageId !== null) {
    await c.deps.client
      .editMessageText({
        chatId,
        messageId,
        text: `✅ <b>Задача закрыта</b>${who}`,
        parseMode: 'HTML',
        disableWebPagePreview: true,
        replyMarkup: closeProposalResolvedKeyboard(),
      })
      .catch(() => {});
  }
  if (result.status === 'confirmed') c.deps.notifyTaskChanged(result.proposal.projectId);
}

// «✕ Не она» на предложении (db/101): отклоняет. Задача остаётся, повторно не предлагаем.
export async function handleCloseProposalDismiss(
  c: Ctx,
  cq: TelegramCallbackQuery,
  proposalId: string,
): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id ?? null;
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId) {
    await answerNeedsLink(c, cq.id);
    return;
  }
  let result;
  try {
    result = await c.deps.dismissCloseProposal.execute({ proposalId, userId });
  } catch (err) {
    console.warn('[tg-webhook] close-proposal dismiss failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Предложение не найдено.', showAlert: true });
    return;
  }
  if (result.status === 'not_member') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Нет доступа к проекту.', showAlert: true });
    return;
  }
  await c.deps.client.answerCallbackQuery(cq.id, { text: '✕ Оставлено открытым' });
  if (messageId !== null) {
    await c.deps.client
      .editMessageText({
        chatId,
        messageId,
        text: '✕ <b>Оставлено открытым</b> — задача не закрыта.',
        parseMode: 'HTML',
        disableWebPagePreview: true,
        replyMarkup: closeProposalResolvedKeyboard(),
      })
      .catch(() => {});
  }
}

// «💬 Комментировать»: шлём force-reply приглашение, привязанное к задаче. Ответ юзера
// ловит handleReply → handleTaskReplyComment (комментарий + рассылка участникам).
export async function handleTaskCommentPrompt(c: Ctx, cq: TelegramCallbackQuery, taskId: string): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  await c.deps.client.answerCallbackQuery(cq.id);
  let res;
  try {
    res = await c.deps.client.sendMessage({
      chatId,
      text: `✍️ Комментарий к «${escapeHtml(excerptShort(task.description, 80))}» — ответьте на это сообщение:`,
      parseMode: 'HTML',
      disableWebPagePreview: true,
      replyMarkup: { force_reply: true, input_field_placeholder: 'Ваш комментарий…' },
    });
  } catch (err) {
    console.warn('[tg-webhook] comment prompt send failed:', err);
    return;
  }
  if (res.kind === 'ok') {
    try {
      await c.deps.taskMessages.upsert({
        tgChatId: chatId,
        tgMessageId: res.messageId,
        recipientUserId: userId,
        taskId,
        projectId: task.projectId,
      });
    } catch (err) {
      console.warn('[tg-webhook] comment prompt taskMessage upsert failed:', err);
    }
  }
}

// «🔀 Принять и смержить PR» (callback `am:<taskId>`, db/201).
export async function handleTaskAcceptAndMerge(
  c: Ctx,
  cq: TelegramCallbackQuery,
  taskId: string,
): Promise<void> {
  const chatId = cq.message?.chat.id ?? cq.from.id;
  const messageId = cq.message?.message_id ?? null;
  const ctx = await resolveTaskAction(c, cq, taskId);
  if (!ctx) return;
  const { userId, task } = ctx;
  if (!c.deps.acceptAndMergeTaskPr) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Слияние PR недоступно.', showAlert: true });
    return;
  }
  try {
    const result = await c.deps.acceptAndMergeTaskPr.execute({
      projectId: task.projectId,
      taskId,
      actorUserId: userId,
    });
    c.deps.notifyTaskChanged(task.projectId);
    c.deps.notifyCommentAdded(
      task.projectId,
      taskId,
      result.comment.id,
      userId,
      result.comment.actorKind,
      result.comment.agentName,
    );
    c.deps.notifyStatusChanged(task.projectId, taskId, 'pending_approval', result.task.status, userId);
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: `✅ Принято и смержено (PR #${result.pr.number})`,
    });
    const name = (await c.deps.users.getById(userId).catch(() => null))?.displayName ?? null;
    const who = name ? ` · ${escapeHtml(name)}` : '';
    if (messageId !== null) {
      await c.deps.client.editMessageText({
        chatId,
        messageId,
        text: `✅ <b>Принято и смержено</b>${who}\n🔀 <a href="${escapeHtml(result.pr.url)}">PR #${result.pr.number}</a>\n${escapeHtml(excerptShort(task.description, 260))}`,
        parseMode: 'HTML',
        disableWebPagePreview: true,
        replyMarkup: taskCompletedKeyboard(taskId),
      });
    }
  } catch (err) {
    const message =
      err instanceof NotTaskApproverError
        ? 'Принять и смержить PR может только руководитель.'
        : err instanceof TaskNotPendingApprovalError
          ? 'Задача уже снята с утверждения.'
          : err instanceof ApprovalPrNotFoundError
            ? 'К задаче не привязан Pull Request.'
            : err instanceof ApprovalPrAlreadyClosedError
              ? err.message
              : err instanceof ApprovalPrMergeConflictError
                ? err.message.slice(0, 190)
                : err instanceof GithubNotConnectedError
                  ? 'Подключите GitHub в профиле ProjectsFlow.'
                  : 'Не удалось смержить PR.';
    console.warn('[tg-webhook] accept-and-merge failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: message, showAlert: true });
  }
}

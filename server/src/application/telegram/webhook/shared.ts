import type { VisibleTaskLike } from '../../project/TaskVisibility.js';
import { csharpFixerConfig } from '../composer/csharpFixerIntake.js';
import { mixedRouteOf } from '../composer/mixedRouting.js';
import type { ResolvedWorkGroup } from '../ManageTelegramWorkGroups.js';
import type { InlineKeyboardMarkup } from '../TelegramClient.js';
import type { Ctx } from './context.js';
import type { TelegramMessage } from './types.js';

// Обращение «воркеру» рабочей группы: режим incident целиком, а в смешанном (db/193) — только
// сообщение без исполнителя (с исполнителем — обычный поток группы, задача человеку).
// Чат из CSHARP_FIXER_* (env) пока обслуживается старым путём.
export function incidentOf(
  c: Ctx,
  chatId: number,
  workGroup: ResolvedWorkGroup | null,
  text: string,
): { readonly addedByUserId: string | null; readonly mode: 'incident' | 'mixed' } | null {
  if (!workGroup || isCSharpFixerChat(c, chatId)) return null;
  if (workGroup.mode === 'incident') return { addedByUserId: workGroup.addedByUserId, mode: 'incident' };
  if (workGroup.mode === 'mixed' && mixedRouteOf(text) === 'worker') {
    return { addedByUserId: workGroup.addedByUserId, mode: 'mixed' };
  }
  return null;
}

export function isCSharpFixerChat(c: Ctx, chatId: number): boolean {
  return process.env.CSHARP_FIXER_CHAT_ID === String(chatId) && csharpFixerConfig()?.chatId === chatId;
}

// --- Инлайн-действия задачных уведомлений (nd/nc/nu) — email-аналог «Завершить/Комментировать»
//     прямо в чате, без авторизации и редиректа (TG-аккаунт уже привязан к юзеру). ---

export async function answerNeedsLink(c: Ctx, cqId: string): Promise<void> {
  await c.deps.client.answerCallbackQuery(cqId, {
    text: 'Сначала привяжи Telegram: в профиле на сайте нажми «Login with Telegram», затем /start.',
    showAlert: true,
  });
}

// --- Рабочие группы пространства (db/181) ---

export async function workGroupFor(c: Ctx, chatId: number): Promise<ResolvedWorkGroup | null> {
  if (!c.deps.workGroups) return null;
  try {
    return await c.deps.workGroups.resolveChat(chatId);
  } catch (err) {
    console.warn('[tg-webhook] work group lookup failed:', err);
    return null;
  }
}

// true — сообщение ушло в подключение (задачу не создаём сейчас).
// Смешанная группа: автор без аккаунта (или не участник пространства) может ставить задачи
// людям — их создаёт тот, кто подключил группу. null — автор подключён или группа не смешанная.
// Смешанная группа: отправитель привязан к ProjectsFlow, но не участник пространства группы.
export async function mixedLinkedOutsider(c: Ctx, msg: TelegramMessage, workGroup: ResolvedWorkGroup): Promise<boolean> {
  if (workGroup.mode !== 'mixed' || !msg.from || isCSharpFixerChat(c, msg.chat.id)) return false;
  const userId = await c.deps.users.findUserIdByTelegramUserId(msg.from.id);
  return !!userId && !(await isWorkspaceMember(c, workGroup.workspaceId, userId));
}

export async function mixedActAs(c: Ctx, msg: TelegramMessage, workGroup: ResolvedWorkGroup): Promise<string | null> {
  if (workGroup.mode !== 'mixed' || !workGroup.addedByUserId || !msg.from || isCSharpFixerChat(c, msg.chat.id)) return null;
  const userId = await c.deps.users.findUserIdByTelegramUserId(msg.from.id);
  if (userId) return null;
  return workGroup.addedByUserId;
}

export async function isWorkspaceMember(c: Ctx, workspaceId: string, userId: string): Promise<boolean> {
  if (!c.deps.isWorkspaceMember) return true;
  try {
    return await c.deps.isWorkspaceMember(workspaceId, userId);
  } catch (err) {
    console.warn('[tg-webhook] membership lookup failed:', err);
    return true;
  }
}

export function isThisBot(c: Ctx, member: { readonly is_bot?: boolean; readonly username?: string }): boolean {
  const bot = c.deps.botUsername?.replace(/^@/, '').toLowerCase();
  return member.is_bot === true && !!bot && member.username?.toLowerCase() === bot;
}

// Общий проект (db/182): только задачи, видимые человеку (в боте нет пространства запроса —
// объединение правил его пространств).
export async function visibleTasks<T extends VisibleTaskLike>(c: Ctx, userId: string, list: readonly T[]): Promise<T[]> {
  if (list.length === 0 || !c.deps.members.filterVisibleTasks) return [...list];
  return c.deps.members.filterVisibleTasks(userId, list);
}

// Привязано ли сообщение к задаче: уточнение бота, карточка задачи или сообщение со списком
// задач (сводка, «На утверждении»). Сбой поиска — считаем привязанным: прежнее поведение
// (комментарий или подсказка) лучше, чем лишняя задача.
export async function isTaskLinkedMessage(c: Ctx, chatId: number, messageId: number): Promise<boolean> {
  try {
    if (await c.deps.ralphQuestionMessages.findByMessage(chatId, messageId)) return true;
    if (await c.deps.taskMessages.findByMessage(chatId, messageId)) return true;
    const listed = (await c.deps.messageTasks?.listByMessage(chatId, messageId)) ?? [];
    return listed.length > 0;
  } catch (err) {
    console.warn('[tg-webhook] reply link lookup failed:', err);
    return true;
  }
}

// Узкий deps-набор для билдеров assigneeBrowse.
export function assigneeDeps(c: Ctx) {
  return {
    members: c.deps.members,
    tasks: c.deps.tasks,
  };
}

export async function sendReply(
  c: Ctx,
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<void> {
  try {
    await c.deps.client.sendMessage({
      chatId,
      text,
      parseMode: 'HTML',
      disableWebPagePreview: true,
      replyMarkup,
    });
  } catch (err) {
    console.warn('[tg-webhook] reply failed', err);
  }
}

// Как reply, но ответом на конкретное сообщение (в группе ответ виден рядом с репликой).
export async function sendReplyTo(
  c: Ctx,
  chatId: number,
  replyToMessageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<void> {
  try {
    await c.deps.client.sendMessage({
      chatId,
      text,
      parseMode: 'HTML',
      disableWebPagePreview: true,
      replyMarkup,
      ...(replyToMessageId > 0 ? { replyToMessageId } : {}),
    });
  } catch (err) {
    console.warn('[tg-webhook] reply failed', err);
  }
}

// Как reply, но возвращает message_id (для маппинга task-сообщения). null при ошибке.
export async function sendReturningId(
  c: Ctx,
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<number | null> {
  try {
    const res = await c.deps.client.sendMessage({
      chatId,
      text,
      parseMode: 'HTML',
      disableWebPagePreview: true,
      replyMarkup,
    });
    return res.kind === 'ok' ? res.messageId : null;
  } catch (err) {
    console.warn('[tg-webhook] sendReturningId failed', err);
    return null;
  }
}

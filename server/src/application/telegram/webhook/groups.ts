import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import type { ResolvedWorkGroup } from '../ManageTelegramWorkGroups.js';
import {
  BOT_GONE_STATUSES,
  BOT_IN_GROUP_STATUSES,
  DRAFT_WORKSPACE_CALLBACK_PREFIX,
} from './constants.js';
import type { Ctx } from './context.js';
import { escapeHtml, formatSenderName } from './format.js';
import { isWorkspaceMember, sendReply, workGroupFor } from './shared.js';
import type { TelegramChatMemberUpdated, TelegramMessage, TelegramMyChatMember } from './types.js';

export async function promptOnboardingIfNeeded(
  c: Ctx,
  msg: TelegramMessage,
  workGroup: ResolvedWorkGroup,
  text: string,
  sourceKey: string,
): Promise<boolean> {
  if (!c.deps.onboarding || !msg.from) return false;
  const userId = await c.deps.users.findUserIdByTelegramUserId(msg.from.id);
  if (userId && (await isWorkspaceMember(c, workGroup.workspaceId, userId))) return false;
  await c.deps.onboarding.prompt({
    chatId: msg.chat.id,
    groupTitle: msg.chat.title ?? null,
    workspaceId: workGroup.workspaceId,
    workspaceName: workGroup.workspaceName,
    tgUserId: msg.from.id,
    senderName: formatSenderName(msg.from),
    text,
    sourceKey,
    replyToMessageId: msg.message_id,
    linkedUserId: userId,
  });
  return true;
}

export async function greetAddedBot(c: Ctx, chatId: number): Promise<void> {
  const delay = c.deps.greetingDelayMs ?? 3_000;
  if (delay <= 0) return sendGreetingIfUnbound(c, chatId);
  const timer = setTimeout(() => void sendGreetingIfUnbound(c, chatId), delay);
  timer.unref?.();
}

export async function sendGreetingIfUnbound(c: Ctx, chatId: number): Promise<void> {
  const boundAt = c.recentlyBoundChats.get(chatId);
  if (boundAt !== undefined && Date.now() - boundAt < 60_000) return;
  if (await workGroupFor(c, chatId)) return;
  const bot = c.deps.botUsername?.replace(/^@/, '') ?? 'ProjectsFlow_Bot';
  await sendReply(c, 
    chatId,
    `👋 Привет! Я бот ProjectsFlow.\nID этой группы: <code>${chatId}</code>\n\n` +
      'Чтобы ставить задачи из группы, подключите её к пространству: «Настройки пространства» → ' +
      '«Telegram-группы» → «Подключить группу».\n' +
      `Задачи пишите так: <code>@${escapeHtml(bot)} текст задачи</code>`,
  );
}

// Бота добавили в группу / удалили из неё (my_chat_member, db/189). Добавили — не рабочая
// группа становится черновиком пространства пригласившего (подтверждает руководитель в
// настройках). Удалили — рабочая группа отключается.
export async function handleMyChatMember(c: Ctx, update: TelegramMyChatMember): Promise<void> {
  const workGroups = c.deps.workGroups;
  if (!workGroups) return;
  if (update.chat.type !== 'group' && update.chat.type !== 'supergroup') return;
  const chatId = update.chat.id;
  const status = update.new_chat_member.status;
  if (BOT_GONE_STATUSES.has(status)) {
    await workGroups.handleBotRemoved?.(chatId).catch((err) => {
      console.warn('[tg-webhook] work group disconnect failed:', err);
    });
    return;
  }
  if (!BOT_IN_GROUP_STATUSES.has(status)) return;
  // Бот стал администратором (начнут приходить chat_member) или перестал им быть.
  if (c.deps.groupMembers && update.old_chat_member?.status !== status) {
    await c.deps.groupMembers.handleBotRightsChanged(chatId, status === 'administrator').catch((err) => {
      console.warn('[tg-webhook] group members bot rights failed:', err);
    });
  }
  // Права бота поменялись, а сам он в группе был и раньше — не новое добавление.
  if (update.old_chat_member && BOT_IN_GROUP_STATUSES.has(update.old_chat_member.status)) return;
  const run = () =>
    createGroupDraft(c, chatId, update.chat.title ?? null, update.from.id).catch((err) => {
      console.warn('[tg-webhook] work group draft failed:', err);
    });
  // Кнопка «Подключить группу» шлёт /start с кодом сразу после добавления: даём ему успеть,
  // тогда черновик не нужен (как с приветствием).
  const delay = c.deps.greetingDelayMs ?? 3_000;
  if (delay <= 0) return run();
  const timer = setTimeout(() => void run(), delay);
  timer.unref?.();
}

// Участники рабочей группы (db/191): вступившие и вышедшие из сервисных сообщений, иначе —
// автор сообщения. Боты не участники. Сбой не мешает обработке сообщения.
export async function trackGroupMembers(c: Ctx, msg: TelegramMessage): Promise<void> {
  const members = c.deps.groupMembers;
  if (!members || !msg.from) return;
  const chatId = msg.chat.id;
  const fail = (err: unknown): void => console.warn('[tg-webhook] group member tracking failed:', err);
  if (msg.new_chat_members || msg.left_chat_member) {
    for (const joined of msg.new_chat_members ?? []) {
      if (!joined.is_bot) await members.handleMemberUpdate(chatId, joined.id, 'member').catch(fail);
    }
    const left = msg.left_chat_member;
    if (left && !left.is_bot) await members.handleMemberUpdate(chatId, left.id, 'left').catch(fail);
    return;
  }
  if (msg.from.is_bot) return;
  await members.recordMessageAuthor(chatId, msg.from.id).catch(fail);
}

// chat_member: участник вступил, вышел, его повысили или ограничили (бот — админ группы).
export async function handleChatMember(c: Ctx, update: TelegramChatMemberUpdated): Promise<void> {
  if (!c.deps.groupMembers) return;
  if (update.chat.type !== 'group' && update.chat.type !== 'supergroup') return;
  const member = update.new_chat_member;
  if (member.user.is_bot) return;
  await c.deps.groupMembers
    .handleMemberUpdate(update.chat.id, member.user.id, member.status, {
      ...(member.is_member !== undefined ? { isMember: member.is_member } : {}),
    })
    .catch((err) => console.warn('[tg-webhook] chat_member failed:', err));
}

export async function createGroupDraft(c: Ctx, chatId: number, title: string | null, inviterTgUserId: number): Promise<void> {
  const workGroups = c.deps.workGroups;
  if (!workGroups?.handleBotAdded) return;
  const boundAt = c.recentlyBoundChats.get(chatId);
  if (boundAt !== undefined && Date.now() - boundAt < 60_000) return;
  const result = await workGroups.handleBotAdded({ id: chatId, title }, inviterTgUserId);
  const label = title ? `Группа «${escapeHtml(title)}»` : 'Группа';
  if (result.kind === 'draft') {
    // Приветствие «как подключить» уже не нужно: группа ждёт подтверждения.
    c.recentlyBoundChats.set(chatId, Date.now());
    await sendReply(c, 
      chatId,
      `🕓 ${label} добавлена в пространство «${escapeHtml(result.workspaceName)}» и ждёт подтверждения.

` +
        'Владелец или руководитель пространства подключит её в «Настройках пространства» → ' +
        '«Рабочие Telegram-группы» и выберет проекты группы.',
    );
    return;
  }
  if (result.kind === 'choose') {
    // Пространство выбирает пригласивший — в личке, чтобы не показывать группе чужие пространства.
    const rows = result.options.slice(0, 20).map((option) => [
      { text: option.name, callback_data: `${DRAFT_WORKSPACE_CALLBACK_PREFIX}${chatId}:${option.id}` },
    ]);
    await c.deps.client
      .sendMessage({
        chatId: inviterTgUserId,
        text: `В какое пространство добавить ${label.charAt(0).toLowerCase()}${label.slice(1)}? ` +
          'После выбора её подтвердит владелец или руководитель пространства.',
        parseMode: 'HTML',
        replyMarkup: { inline_keyboard: rows },
      })
      .catch((err) => console.warn('[tg-webhook] draft workspace choice DM failed:', err));
  }
  if (result.kind === 'draft_elsewhere') {
    c.recentlyBoundChats.set(chatId, Date.now());
    await sendReply(c, chatId, '⚠️ Группа уже ждёт подтверждения в другом пространстве. Подключить её можно только там.');
    return;
  }
  if (result.kind === 'transfer_requested') {
    c.recentlyBoundChats.set(chatId, Date.now());
    await sendReply(c, 
      chatId,
      '🕓 Группа раньше была подключена к другому пространству. Его владельцу отправлен запрос на перенос: ' +
          'группа подключится, когда он одобрит его в «Настройках пространства».',
    );
    return;
  }
  // not_linked / no_workspace — черновик не создаём, приветствие объяснит подключение кодом.
}

// «Разрешить перенос» / «Отклонить» в личке владельца прежнего пространства группы.
export async function handleTransferDecision(c: Ctx, cq: TelegramCallbackQuery, payload: string): Promise<void> {
  const match = /^([ar]):(-\d+)$/.exec(payload);
  const workGroups = c.deps.workGroups;
  if (!match || !workGroups?.decideTransferFromTelegram) {
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const result = await workGroups.decideTransferFromTelegram(Number(match[2]), cq.from.id, match[1] === 'a');
  if (result.kind === 'forbidden') {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Решить может только владелец пространства группы.',
      showAlert: true,
    });
    return;
  }
  const decided = 'groupTitle' in result ? result : null;
  const group = decided?.groupTitle ? `«${escapeHtml(decided.groupTitle)}»` : '';
  const target = decided?.toWorkspaceName ? ` в «${escapeHtml(decided.toWorkspaceName)}»` : '';
  const text =
    result.kind === 'approved'
      ? `✅ Перенос группы ${group}${target} разрешён.`
      : result.kind === 'rejected'
        ? `🚫 Перенос группы ${group}${target} отклонён: группа осталась у вас отключённой.`
        : 'ℹ️ Запрос на перенос уже решён или отменён.';
  await c.deps.client.answerCallbackQuery(cq.id);
  if (cq.message) {
    await c.deps.client
      .editMessageText({ chatId: cq.message.chat.id, messageId: cq.message.message_id, text, parseMode: 'HTML' })
      .catch(() => sendReply(c, cq.message!.chat.id, text));
  } else {
    await sendReply(c, cq.from.id, text);
  }
}

export async function handleDraftWorkspaceChoice(c: Ctx, cq: TelegramCallbackQuery, payload: string): Promise<void> {
  const match = /^(-\d+):([0-9a-f-]{36})$/i.exec(payload);
  const workGroups = c.deps.workGroups;
  if (!match || !workGroups?.chooseDraftWorkspace) {
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const chatId = Number(match[1]);
  const chat = await c.deps.client.getChat?.(chatId).catch(() => null);
  const title = chat?.title ?? null;
  const result = await workGroups.chooseDraftWorkspace({ id: chatId, title }, match[2]!, cq.from.id);
  const text =
    result.kind === 'draft'
      ? `🕓 Группа добавлена в пространство «${escapeHtml(result.workspaceName)}» и ждёт подтверждения в настройках пространства.`
      : result.kind === 'active'
        ? 'ℹ️ Группа уже подключена к пространству.'
        : result.kind === 'draft_elsewhere'
          ? '⚠️ Группа уже ждёт подтверждения в другом пространстве.'
          : result.kind === 'transfer_requested'
            ? '🕓 Группа раньше была подключена к другому пространству: его владельцу отправлен запрос на перенос.'
            : '⚠️ Добавить группу в это пространство могут только его владелец или руководитель.';
  await c.deps.client.answerCallbackQuery(cq.id);
  if (cq.message) {
    await c.deps.client
      .editMessageText({ chatId: cq.message.chat.id, messageId: cq.message.message_id, text, parseMode: 'HTML' })
      .catch(() => sendReply(c, cq.message!.chat.id, text));
  } else {
    await sendReply(c, cq.from.id, text);
  }
}

export async function handleWorkGroupBind(
  c: Ctx,
  chatId: number,
  title: string | null,
  code: string,
  senderTelegramUserId: number,
): Promise<void> {
  const result = await c.deps.workGroups!.bindFromCode(code, { id: chatId, title }, senderTelegramUserId);
  const label = title ? `Группа «${escapeHtml(title)}»` : 'Группа';
  const bot = escapeHtml(c.deps.botUsername?.replace(/^@/, '') ?? 'ProjectsFlow_Bot');
  for (const [key, at] of c.recentlyBoundChats) {
    if (Date.now() - at > 60_000) c.recentlyBoundChats.delete(key);
  }
  switch (result.kind) {
    case 'bound':
      c.recentlyBoundChats.set(chatId, Date.now());
      await sendReply(c, 
        chatId,
        `✅ ${label} подключена к пространству «${escapeHtml(result.workspaceName)}».\n\n` +
          `Пишите задачи: <code>@${bot} текст задачи</code> — я перефразирую и поставлю. ` +
          'Кто ещё не подключён к ProjectsFlow, подскажу, как подключиться за минуту.',
      );
      return;
    case 'already':
      c.recentlyBoundChats.set(chatId, Date.now());
      await sendReply(c, chatId, `ℹ️ ${label} уже подключена к пространству «${escapeHtml(result.workspaceName)}».`);
      return;
    case 'main':
      c.recentlyBoundChats.set(chatId, Date.now());
      await sendReply(c, 
        chatId,
        `✅ ${label} — основная группа пространства «${escapeHtml(result.workspaceName)}»: ` +
          'сюда будут приходить сводки и напоминания.',
      );
      return;
    case 'taken':
      await sendReply(c, chatId, '⚠️ Эта группа уже подключена к другому пространству. Сначала отключите её там.');
      return;
    case 'draft_elsewhere':
      await sendReply(c, chatId, '⚠️ Группа уже ждёт подтверждения в другом пространстве. Подключить её можно только там.');
      return;
    case 'transfer_requested':
      await sendReply(c, 
        chatId,
        '🕓 Группа раньше была подключена к другому пространству. Его владельцу отправлен запрос на перенос: ' +
          'группа подключится, когда он одобрит его в «Настройках пространства».',
      );
      return;
    case 'not_admin':
      await sendReply(c, 
        chatId,
        '⚠️ Подключить группу может только её администратор. Попросите администратора нажать ' +
          '«Подключить группу» в настройках пространства и выбрать эту группу.',
      );
      return;
    case 'invalid': {
      // Повторная доставка того же /start после успешной привязки: код уже погашен.
      const bound = await workGroupFor(c, chatId);
      if (bound) {
        if (c.recentlyBoundChats.has(chatId)) return;
        await sendReply(c, chatId, `ℹ️ ${label} уже подключена к пространству «${escapeHtml(bound.workspaceName)}».`);
        return;
      }
      await sendReply(c, 
        chatId,
        '⚠️ Ссылка устарела или уже использована. Откройте настройки пространства и нажмите «Подключить группу» ещё раз.',
      );
      return;
    }
  }
}

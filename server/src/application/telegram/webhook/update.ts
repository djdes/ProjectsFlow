import { parseComposerMessage } from '../composer/parseComposerMessage.js';
import { inlineTextMentions } from '../composer/personMatch.js';
import type { TelegramGroupContext } from '../composer/TelegramComposerService.js';
import { TRANSFER_CALLBACK_PREFIX, WORK_GROUP_CODE_PREFIX } from '../ManageTelegramWorkGroups.js';
import { ONBOARDING_CALLBACK_PREFIX, ONBOARDING_START_PREFIX } from '../TelegramGroupOnboarding.js';
import type {
  TelegramDraftAttachment,
  TelegramReplyContext,
} from '../TelegramTaskDraftRepository.js';
import { handleAssigneeCallback, handleAssigneeTasksRequest } from './assignee.js';
import { handleBrowseCallback } from './browse.js';
import {
  handleChatId,
  handleGroupAssigneeMenu,
  handleGroupStart,
  handleHelp,
  handlePause,
  handlePending,
  handleStart,
  handleTasks,
} from './commands.js';
import { DRAFT_WORKSPACE_CALLBACK_PREFIX } from './constants.js';
import type { Ctx } from './context.js';
import { formatSenderName, isWorkerIntakeMode, replyContextOf } from './format.js';
import {
  greetAddedBot,
  handleChatMember,
  handleDraftWorkspaceChoice,
  handleMyChatMember,
  handleTransferDecision,
  handleWorkGroupBind,
  promptOnboardingIfNeeded,
  trackGroupMembers,
} from './groups.js';
import { messageAttachments, neutralMediaText } from './mediaAttachments.js';
import { handleReply, handleReplyCommentChoice } from './replyComments.js';
import {
  incidentOf,
  isCSharpFixerChat,
  isTaskLinkedMessage,
  isThisBot,
  mixedActAs,
  mixedLinkedOutsider,
  sendReply,
  workGroupFor,
} from './shared.js';
import {
  handleCloseProposalConfirm,
  handleCloseProposalDismiss,
  handleDigestTaskDone,
  handlePersonalDigestPage,
  handleTaskAcceptAndMerge,
  handleTaskCommentPrompt,
  handleTaskDelete,
  handleTaskDone,
  handleTaskUndo,
  handleTaskWork,
} from './taskActions.js';
import type { TelegramMessage, TelegramUpdate } from './types.js';
import { handleGroupVoice } from './voice.js';

export async function executeUpdate(c: Ctx, update: TelegramUpdate): Promise<void> {
  // Нажатие inline-кнопки. `bt:` — навигация /tasks (наш handler); остальное (tp/td/
  // tc/tx/a*/ts) — конструктор задач. Легаси da:/dd: гаснут в композере молча.
  if (update.callback_query) {
    const cq = update.callback_query;
    const data = cq.data ?? '';
    // Действия задачных уведомлений (nd/nc/nu/am) — до фолбэка на композер.
    if (data.startsWith('nd:')) return handleTaskDone(c, cq, data.slice(3));
    if (data.startsWith('am:')) return handleTaskAcceptAndMerge(c, cq, data.slice(3));
    if (data.startsWith('nw:')) return handleTaskWork(c, cq, data.slice(3));
    if (data.startsWith('nx:')) return handleTaskDelete(c, cq, data.slice(3));
    if (data.startsWith('np:')) return handlePersonalDigestPage(c, cq, data.slice(3));
    if (data.startsWith('dg:')) return handleDigestTaskDone(c, cq, data.slice(3));
    if (data.startsWith('nc:')) return handleTaskCommentPrompt(c, cq, data.slice(3));
    if (data.startsWith('rc:')) return handleReplyCommentChoice(c, cq, data.slice(3));
    if (data.startsWith('nu:')) return handleTaskUndo(c, cq, data.slice(3));
    // Предложения закрыть (db/101): pd: подтвердить, px: отклонить.
    if (data.startsWith('pd:')) return handleCloseProposalConfirm(c, cq, data.slice(3));
    if (data.startsWith('px:')) return handleCloseProposalDismiss(c, cq, data.slice(3));
    if (data.startsWith(ONBOARDING_CALLBACK_PREFIX) && c.deps.onboarding) {
      return c.deps.onboarding.handleJoinCallback(cq, data.slice(ONBOARDING_CALLBACK_PREFIX.length));
    }
    if (data.startsWith(TRANSFER_CALLBACK_PREFIX)) {
      return handleTransferDecision(c, cq, data.slice(TRANSFER_CALLBACK_PREFIX.length));
    }
    if (data.startsWith(DRAFT_WORKSPACE_CALLBACK_PREFIX)) {
      return handleDraftWorkspaceChoice(c, cq, data.slice(DRAFT_WORKSPACE_CALLBACK_PREFIX.length));
    }
    if (data.startsWith('ba:')) return handleAssigneeCallback(c, cq);
    if (data.startsWith('bt:')) return handleBrowseCallback(c, cq);
    return c.deps.composer.handleCallback(cq);
  }
  if (update.my_chat_member) return handleMyChatMember(c, update.my_chat_member);
  if (update.chat_member) return handleChatMember(c, update.chat_member);
  // Inline-режим (Phase D).
  if (update.inline_query) {
    return handleInlineQuery(c, 
      update.inline_query.id,
      update.inline_query.from.id,
      update.inline_query.query,
    );
  }

  if (update.edited_message) return handleEditedMessage(c, update.edited_message);

  const msg = update.message;
  if (!msg || !msg.from) return;
  const attachments = messageAttachments(msg);
  if (msg.media_group_id && attachments.length > 0) {
    return queueMediaGroup(c, msg, attachments);
  }
  return handleMessage(c, 
    msg,
    attachments,
    `m:${msg.chat.id}:${msg.message_id}`,
  );
}

const EDIT_SOURCES_LIMIT = 5_000;

// Правка сообщения: в группе часто пишут без @упоминания, а бота дописывают правкой. Telegram
// присылает это отдельным edited_message, поэтому без этой ветки бот молчал. Правку ведём как
// обычное сообщение ТОЛЬКО если: группа; текст/подпись теперь обращается к боту по @упоминанию;
// это не альбом и не голосовое; reply на сообщение бота и команды уже обработаны при исходной
// доставке; по этому сообщению ещё ничего не создано (ни черновика, ни связи с задачей).
export async function handleEditedMessage(c: Ctx, msg: TelegramMessage): Promise<void> {
  if (!msg.from) return;
  if (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup') return;
  if (msg.media_group_id || msg.voice) return;
  if (msg.reply_to_message?.from?.is_bot === true) return;

  const text = (await textWithMentions(c, msg)).trim();
  if (text.startsWith('/')) return;
  const bu = c.deps.botUsername;
  if (!bu || !new RegExp('@' + bu + '\\b', 'i').test(text)) return;

  const sourceKey = `m:${msg.chat.id}:${msg.message_id}`;
  if (c.processedEditSources.has(sourceKey)) return;
  // Отмечаем до первого await: два быстрых edited_message с упоминанием не запустят две обработки.
  c.processedEditSources.add(sourceKey);
  if (c.processedEditSources.size > EDIT_SOURCES_LIMIT) {
    const oldest = c.processedEditSources.values().next().value;
    if (oldest !== undefined) c.processedEditSources.delete(oldest);
  }
  try {
    if (await c.deps.drafts.findBySourceKey(sourceKey)) return;
    if (await isTaskLinkedMessage(c, msg.chat.id, msg.message_id)) return;
    await handleMessage(c, msg, messageAttachments(msg), sourceKey);
  } catch (err) {
    // Ошибка — не «обработано»: повторная доставка правки должна иметь шанс.
    c.processedEditSources.delete(sourceKey);
    throw err;
  }
}

// Текст сообщения, где люди без @username (text_mention) превращены в @-упоминания.
export async function textWithMentions(c: Ctx, msg: TelegramMessage): Promise<string> {
  const raw = msg.text ?? msg.caption ?? '';
  const entities = msg.text !== undefined ? msg.entities : msg.caption_entities;
  if (!entities?.some((e) => e.type === 'text_mention')) return raw;
  return inlineTextMentions(raw, entities, async (id) => (await c.deps.users.findUserIdByTelegramUserId(id)) !== null);
}

export async function handleMessage(
  c: Ctx,
  msg: TelegramMessage,
  attachments: readonly TelegramDraftAttachment[],
  sourceKey: string,
): Promise<void> {
  if (!msg.from) return;

  let text = (await textWithMentions(c, msg)).trim();
  const tgUserId = msg.from.id;
  const chatId = msg.chat.id;

  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';

  // Pairing is handled before reply/comment/composer routing. A token pasted into a group
  // must never bind that group or create a task containing the secret.
  const pairingCommand = /^\/start(?:@[a-zA-Z0-9_]+)?\s+(connect_\S*)$/i.exec(text);
  if (pairingCommand) {
    if (msg.chat.type !== 'private') return;
    const result = await c.deps.pairing?.complete({
      payload: pairingCommand[1]!, chatType: msg.chat.type, chatId, from: msg.from,
    }) ?? 'expired';
    const message = result === 'connected'
      ? '✅ Telegram подключён! Уведомления будут приходить сюда. Вернитесь в профиль — статус обновится автоматически.\n\nЧтобы создать задачу, отправьте мне её текст. Все команды — /help.'
      : result === 'already_linked'
        ? 'Этот Telegram или аккаунт ProjectsFlow уже подключён. Для смены привязки сначала отключите Telegram в профиле.'
        : 'Ссылка подключения устарела или уже использована. Откройте профиль ProjectsFlow и нажмите «Подключить Telegram» ещё раз.';
    await sendReply(c, chatId, message);
    // Telegram привязан самим владельцем аккаунта — пора создать задачи, ждавшие этого
    // человека в рабочих группах (db/181).
    if (result === 'connected' && c.deps.onboarding) {
      await c.deps.onboarding.completeAfterPairing(msg.from.id).catch((err) => {
        console.warn('[tg-webhook] onboarding after pairing failed:', err);
      });
    }
    return;
  }

  // Личка: «/start wj_<id>» — кнопка «Подключиться» под инструкцией в рабочей группе (db/181).
  const onboardingStart = new RegExp(
    `^/start(?:@[a-zA-Z0-9_]+)?\\s+${ONBOARDING_START_PREFIX}([A-Za-z0-9_-]{12})$`,
  ).exec(text);
  if (onboardingStart && msg.chat.type === 'private' && c.deps.onboarding) {
    return c.deps.onboarding.handlePrivateStart({ id: onboardingStart[1]!, chatId, from: msg.from });
  }

  // Сервисные сообщения группы. Переезд в супергруппу меняет id — переносим привязки.
  if (isGroup && (msg.migrate_to_chat_id || msg.migrate_from_chat_id)) {
    const fromChatId = msg.migrate_to_chat_id ? chatId : (msg.migrate_from_chat_id ?? chatId);
    const toChatId = msg.migrate_to_chat_id ?? chatId;
    if (fromChatId !== toChatId) {
      await c.deps.workGroups?.migrateChat(fromChatId, toChatId).catch((err) => {
        console.warn('[tg-webhook] chat migration failed:', err);
      });
    }
    return;
  }
  if (isGroup && c.deps.groupMembers) await trackGroupMembers(c, msg);
  // Бота добавили в группу вручную — здороваемся и сразу называем id группы.
  if (isGroup && msg.new_chat_members?.some((member) => isThisBot(c, member))) {
    return greetAddedBot(c, chatId);
  }

  // Voice messages are the one deliberate exception to the group mention gate. Only a group
  // explicitly linked to a ProjectsFlow account (owner /start or a workspace work group) is
  // considered a work chat; unrelated groups remain silent. The composer is invoked directly
  // because Telegram does not deliver a bot's own outgoing transcription back as a new update.
  if (isGroup && msg.voice && c.deps.voiceTranscriber?.enabled) {
    const ownerUserId = await c.deps.groupOwners.getOwnerUserId(chatId);
    const workGroup = await workGroupFor(c, chatId);
    if (ownerUserId !== null || workGroup) {
      return handleGroupVoice(c, msg, attachments, sourceKey, ownerUserId, workGroup);
    }
  }

  // В групповых чатах бот реагирует ТОЛЬКО когда к нему обращаются: упоминание
  // @<botUsername> в тексте ИЛИ reply на сообщение самого бота. Иначе молчим — иначе он
  // отвечал бы на каждое сообщение группы. Личка (private) — без ограничений.
  if (isGroup) {
    const bu = c.deps.botUsername;
    const repliedToBot = msg.reply_to_message?.from?.is_bot === true;
    const mentioned = bu ? new RegExp('@' + bu + '\\b', 'i').test(text) : false;
    const continuation = sourceKey.startsWith('g:') &&
      (isCSharpFixerChat(c, chatId) || isWorkerIntakeMode((await workGroupFor(c, chatId))?.mode)) &&
      await c.deps.composer.isCSharpFixerSource?.(sourceKey);
    if (!repliedToBot && !mentioned && !continuation) return;
    // Вырезаем @упоминание из текста: чтобы оно не попало в текст задачи и чтобы команды
    // вида «/help@BotName» (так TG шлёт команды в группах) распознавались как «/help».
    if (bu) text = text.replace(new RegExp('@' + bu, 'ig'), '').replace(/\s+/g, ' ').trim();
  }

  // Стикеры/геолокации/служебные message без текста и без поддерживаемого файла игнорируем.
  if (!isGroup && text.length === 0 && attachments.length === 0) return;

  // Медиа может прийти без caption. Это всё равно полноценная задача: даём ей нейтральный
  // текст, а бинарник сохраняем как обычное вложение. В группе делаем это после удаления
  // @упоминания, чтобы «@Bot + файл» не превратился в меню задач.
  if (text.length === 0 && attachments.length > 0) text = neutralMediaText(attachments);

  // Reply→ralph-answer / комментарий ловим ДО командного роутинга — юзер может reply'нуть
  // просто текстом, без слэш-префикса (типичный TG UX). Это ответы на сообщения, привязанные
  // к задаче (карточка, сводка, уточнение бота). Ответ на любое другое сообщение (алерт другого
  // бота, реплика коллеги) — новая задача, а то сообщение уходит ей в комментарий.
  let replyContext: TelegramReplyContext | null = null;
  let replyToMessageId: number | null = null;
  if (msg.reply_to_message?.message_id) {
    const context = replyContextOf(msg.reply_to_message);
    // Задачу есть из чего сделать: свой текст/файл или текст сообщения, на которое ответили.
    const canBeTask = text.length > 0 || attachments.length > 0 || context !== null;
    if (!canBeTask || (await isTaskLinkedMessage(c, chatId, msg.reply_to_message.message_id))) {
      return handleReply(c, tgUserId, chatId, msg.reply_to_message.message_id, text, {
        quote: msg.quote?.text ?? null,
        messageId: msg.message_id,
        senderName: formatSenderName(msg.from),
      });
    }
    replyContext = context;
    replyToMessageId = msg.reply_to_message.message_id;
    // Только «@бот» в ответ на сообщение — задачей становится само это сообщение.
    if (text.length === 0 && attachments.length === 0 && context) text = context.text;
  }

  // «Пустое» @упоминание в группе (только @bot, без другого текста) → меню задач
  // «по ответственным» в охвате ВЛАДЕЛЬЦА привязки группы (telegram_group_owners).
  // Сюда попадаем только если бот был упомянут/reply'нут (гейт isGroup выше), а после
  // вырезания @упоминания текст пуст. Упоминание с текстом — ниже, composer как раньше.
  if (isGroup && text.length === 0 && attachments.length === 0) {
    return handleGroupAssigneeMenu(c, chatId);
  }

  // «@Человек» без текста задачи (в группе @упоминание бота уже вырезано выше) → сводка
  // открытых задач этого человека по проектам. «@Человек» С текстом («купить молоко @Ваня»)
  // — это создание задачи (композер ниже), сюда НЕ попадает.
  if (attachments.length === 0) {
    const parsed = parseComposerMessage(text);
    if (parsed.assigneeQuery !== null && parsed.taskText.trim().length === 0) {
      return handleAssigneeTasksRequest(c, chatId, tgUserId, isGroup, parsed.assigneeQuery);
    }
  }

  // Routing по первому слову.
  const cmd = text.split(/\s+/, 1)[0]?.toLowerCase() ?? '';
  // «Подключить группу» в настройках пространства: Telegram прислал /start с кодом в выбранную
  // группу — бот сам узнал её id и привязывает к пространству (db/181).
  if (cmd === '/start' && isGroup && c.deps.workGroups) {
    const code = new RegExp(`^/start\\s+${WORK_GROUP_CODE_PREFIX}([A-Za-z0-9_-]{20,64})$`).exec(text);
    if (code) return handleWorkGroupBind(c, chatId, msg.chat.title ?? null, code[1]!, tgUserId);
  }
  if (cmd === '/id') return handleChatId(c, chatId, isGroup, msg.chat.title ?? null);
  // В группе /start привязывает чат к аккаунту отправителя (а не трогает его личный DM-чат).
  if (cmd === '/start')
    return isGroup
      ? handleGroupStart(c, tgUserId, chatId)
      : handleStart(c, tgUserId, chatId, msg.from.first_name);
  if (cmd === '/pause') return handlePause(c, tgUserId, chatId);
  if (cmd === '/pending') return handlePending(c, tgUserId, chatId);
  if (cmd === '/tasks') return handleTasks(c, tgUserId, chatId);
  if (cmd === '/help') return handleHelp(c, chatId);
  // Неизвестная slash-команда — не превращаем в задачу.
  if (cmd.startsWith('/')) return handleHelp(c, chatId);
  // Любой прочий текст → черновик задачи (фаза «любой текст = задача»). Без `+проекта`
  // уходит во «Входящие»; с `+проект`/`@ответственный` — конструктор уточнит кнопками. В группе
  // передаём groupCtx: композер решает — создавать «как отправитель» или уронить в «Входящие»
  // владельца группы (гибрид-маршрутизация, см. spec telegram-group-multi-user-tasks).
  if (isGroup) {
    // Рабочая группа пространства: кто ещё не может ставить задачи (нет аккаунта/Telegram или
    // не участник), получает инструкцию с кнопкой, а текст ждёт подключения.
    const workGroup = await workGroupFor(c, chatId);
    // Группа инцидентов (spec 2026-11-17, раздел 3): писать может любой участник, аккаунт не нужен.
    // Смешанная группа: привязанный пользователь из другого пространства ставит задачи как в
    // обычной группе — в свои проекты, без воркера этой группы и без онбординга.
    const outsider = workGroup ? await mixedLinkedOutsider(c, msg, workGroup) : false;
    const incident = outsider ? null : incidentOf(c, chatId, workGroup, text);
    const actAsUserId = !outsider && !incident && workGroup ? await mixedActAs(c, msg, workGroup) : null;
    if (!outsider && !isCSharpFixerChat(c, chatId) && !incident && !actAsUserId && workGroup && (await promptOnboardingIfNeeded(c, msg, workGroup, text, sourceKey))) return;
    const groupCtx: TelegramGroupContext = {
      ownerUserId: await c.deps.groupOwners.getOwnerUserId(chatId),
      senderName: formatSenderName(msg.from),
      groupTitle: msg.chat.title ?? null,
      ...(incident ? { incident } : {}),
      ...(actAsUserId ? { actAsUserId } : {}),
    };
    return c.deps.composer.startFromMessage(tgUserId, chatId, text, groupCtx, attachments, {
      sourceKey,
      sourceMessageId: msg.message_id,
      sourceThreadId: msg.message_thread_id ?? null,
      background: true,
      ...(replyContext ? { replyContext } : {}),
      ...(replyToMessageId !== null ? { replyToMessageId } : {}),
    });
  }
  return c.deps.composer.startFromMessage(tgUserId, chatId, text, undefined, attachments, {
    sourceKey,
    background: true,
    ...(replyContext ? { replyContext } : {}),
    ...(replyToMessageId !== null ? { replyToMessageId } : {}),
  });
}

// Telegram присылает альбом как несколько update с общим media_group_id, причём caption
// обычно есть только у одного. Небольшой debounce собирает фото/видео/аудио/документы в один
// durable intake. Promise каждого update завершается только после handleMessage: вызывающий
// webhook/poller может подтверждать update уже после сохранения черновика.
export function queueMediaGroup(
  c: Ctx,
  msg: TelegramMessage,
  attachments: readonly TelegramDraftAttachment[],
): Promise<void> {
  if (!msg.from || !msg.media_group_id) return Promise.resolve();
  const key = `${msg.chat.id}:${msg.from.id}:${msg.media_group_id}`;
  return new Promise<void>((resolve, reject) => {
    const current = c.mediaGroups.get(key);
    if (current) {
      clearTimeout(current.timer);
      for (const attachment of attachments) {
        const attachmentKey = attachment.fileUniqueId ?? attachment.fileId;
        if (!current.attachments.has(attachmentKey)) {
          current.attachments.set(attachmentKey, {
            attachment,
            messageId: msg.message_id,
          });
        }
      }
      if (!current.message.caption && msg.caption) current.message = msg;
      current.waiters.push({ resolve, reject });
      current.timer = setTimeout(() => void flushMediaGroup(c, key), 1_000);
      return;
    }
    const media = new Map<
      string,
      { readonly attachment: TelegramDraftAttachment; readonly messageId: number }
    >();
    for (const attachment of attachments) {
      media.set(attachment.fileUniqueId ?? attachment.fileId, {
        attachment,
        messageId: msg.message_id,
      });
    }
    const entry = {
      message: msg,
      attachments: media,
      timer: setTimeout(() => void flushMediaGroup(c, key), 1_000),
      waiters: [{ resolve, reject }],
    };
    c.mediaGroups.set(key, entry);
  });
}

export async function flushMediaGroup(c: Ctx, key: string): Promise<void> {
  const entry = c.mediaGroups.get(key);
  if (!entry) return;
  c.mediaGroups.delete(key);
  const attachments = [...entry.attachments.values()]
    .sort((a, b) => a.messageId - b.messageId)
    .map(({ attachment }) => attachment);
  try {
    await handleMessage(c, 
      entry.message,
      attachments,
      `g:${key}`,
    );
    for (const waiter of entry.waiters) waiter.resolve();
  } catch (err) {
    console.warn('[tg-webhook] media group failed:', err);
    for (const waiter of entry.waiters) waiter.reject(err);
  }
}

// Inline-режим (Phase D): живой dropdown проектов и ответственных.
export async function handleInlineQuery(
  c: Ctx,
  inlineQueryId: string,
  tgUserId: number,
  query: string,
): Promise<void> {
  await c.deps.composer.handleInlineQuery(inlineQueryId, tgUserId, query);
}

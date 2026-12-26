import type { TelegramMessageEntity } from '../composer/personMatch.js';
import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import type { TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';

// Минимальный набор полей TG Update, которые мы реально обрабатываем (allowed_updates
// = message + edited_message + callback_query + inline_query). Структура совпадает с Telegram Bot API:
// https://core.telegram.org/bots/api#update
export type TelegramUpdate = {
  readonly update_id: number;
  readonly message?: {
    readonly message_id: number;
    readonly message_thread_id?: number;
    readonly from?: {
      readonly id: number;
      readonly is_bot?: boolean;
      readonly username?: string;
      readonly first_name?: string;
      readonly last_name?: string;
    };
    // title — есть у group/supergroup (для атрибуции задачи-фолбэка).
    readonly chat: { readonly id: number; readonly type: string; readonly title?: string };
    readonly text?: string;
    readonly caption?: string;
    // Разметка текста/подписи; нужна ради text_mention — упоминания людей без @username.
    readonly entities?: readonly TelegramMessageEntity[];
    readonly caption_entities?: readonly TelegramMessageEntity[];
    readonly media_group_id?: string;
    readonly photo?: readonly {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly width: number;
      readonly height: number;
      readonly file_size?: number;
    }[];
    readonly document?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly file_name?: string;
      readonly mime_type?: string;
      readonly file_size?: number;
    };
    readonly video?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly width: number;
      readonly height: number;
      readonly duration: number;
      readonly file_name?: string;
      readonly mime_type?: string;
      readonly file_size?: number;
    };
    readonly audio?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly duration: number;
      readonly file_name?: string;
      readonly mime_type?: string;
      readonly file_size?: number;
    };
    readonly voice?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly duration: number;
      readonly mime_type?: string;
      readonly file_size?: number;
    };
    readonly animation?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly width: number;
      readonly height: number;
      readonly duration: number;
      readonly file_name?: string;
      readonly mime_type?: string;
      readonly file_size?: number;
    };
    readonly video_note?: {
      readonly file_id: string;
      readonly file_unique_id?: string;
      readonly length: number;
      readonly duration: number;
      readonly file_size?: number;
    };
    // Reply на наше сообщение → ловим как ralph-answer ИЛИ комментарий к задаче. См. spec
    // C:/www/ralph/prompts/telegram-reply-to-ralph-answer.md.
    readonly reply_to_message?: {
      readonly message_id: number;
      readonly from?: {
        readonly id: number;
        readonly is_bot?: boolean;
        readonly first_name?: string;
        readonly last_name?: string;
        readonly username?: string;
      };
      // Сообщение от имени канала/группы — тогда автор здесь, а не во from.
      readonly sender_chat?: { readonly title?: string };
      readonly text?: string;
      readonly caption?: string;
    };
    // Ответ с цитатой: выделенный фрагмент сообщения, на которое отвечают (Bot API 7.0).
    // По нему reply на сводку находит задачу, к которой относится комментарий.
    readonly quote?: { readonly text: string };
    // Сервисные сообщения группы (приходят и в privacy mode): кого добавили и переезд группы
    // в супергруппу с новым id (рабочие группы, db/181).
    readonly new_chat_members?: ReadonlyArray<{
      readonly id: number;
      readonly is_bot?: boolean;
      readonly username?: string;
    }>;
    readonly left_chat_member?: { readonly id: number; readonly is_bot?: boolean };
    readonly migrate_to_chat_id?: number;
    readonly migrate_from_chat_id?: number;
  };
  // Правка уже отправленного сообщения (тот же вид, что message). Нужна, когда @упоминание
  // бота дописали правкой: без неё бот не видит обращения.
  readonly edited_message?: TelegramMessage;
  // Нажатие inline-кнопки (конструктор задач, Принять/Отказать, /tasks-навигация).
  readonly callback_query?: TelegramCallbackQuery;
  // Бота добавили в группу или удалили из неё (db/189): черновик/отключение рабочей группы.
  readonly my_chat_member?: TelegramMyChatMember;
  // Участник группы вступил/вышел/сменил права (db/191). Приходит, только если бот — админ.
  readonly chat_member?: TelegramChatMemberUpdated;
  // Inline-режим (Phase D): `@ProjectsFlow_Bot ...` в поле ввода.
  readonly inline_query?: {
    readonly id: string;
    readonly from: { readonly id: number };
    readonly query: string;
  };
};

// https://core.telegram.org/bots/api#chatmemberupdated — только нужные поля.
export type TelegramMyChatMember = {
  readonly chat: { readonly id: number; readonly type: string; readonly title?: string };
  readonly from: { readonly id: number };
  readonly new_chat_member: { readonly status: string; readonly user?: { readonly id: number } };
  readonly old_chat_member?: { readonly status: string };
};

// https://core.telegram.org/bots/api#chatmemberupdated — событие об обычном участнике группы.
export type TelegramChatMemberUpdated = {
  readonly chat: { readonly id: number; readonly type: string };
  readonly new_chat_member: {
    readonly status: string;
    readonly user: { readonly id: number; readonly is_bot?: boolean };
    // Только у restricted: состоит ли человек в группе.
    readonly is_member?: boolean;
  };
};

export type TelegramMessage = NonNullable<TelegramUpdate['message']>;

export type TelegramAttachmentKind = TelegramDraftAttachment['kind'];

import type { InlineKeyboardButton, InlineKeyboardMarkup } from './TelegramClient.js';

export type ForceReplyMarkup = {
  readonly force_reply: true;
  readonly input_field_placeholder?: string;
  readonly selective?: boolean;
};

export type AgentReplyMarkup = InlineKeyboardMarkup | ForceReplyMarkup;

const MAX_ROWS = 8;
const MAX_BUTTONS = 8;
// Actions the bot handles for a task, always pressed with the recipient's own rights.
const TASK_CALLBACK = /^(?:nd|nw|nc|nx|nu|bt:t):(.+)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function button(raw: unknown, taskId: string | null): InlineKeyboardButton | null {
  if (!isRecord(raw)) return null;
  const { text, url, callback_data: data } = raw;
  if (typeof text !== 'string' || text.length === 0 || text.length > 64) return null;
  const extra = Object.keys(raw).filter((key) => key !== 'text' && key !== 'url' && key !== 'callback_data');
  if (extra.length > 0) return null;
  if (typeof url === 'string' && data === undefined) {
    return url.length <= 512 && /^https:\/\//i.test(url) ? { text, url } : null;
  }
  if (typeof data === 'string' && url === undefined) {
    return taskId !== null && TASK_CALLBACK.exec(data)?.[1] === taskId ? { text, callback_data: data } : null;
  }
  return null;
}

// Keyboards the worker may attach: links, this task's action buttons and a forced reply. Anything
// else (login_url, web_app, inline switches, reply keyboards, other callbacks) is dropped, and the
// message is still sent.
export function agentReplyMarkup(
  raw: unknown,
  taskId: string | null,
): { readonly markup: AgentReplyMarkup | undefined; readonly dropped: boolean } {
  if (raw === undefined || raw === null) return { markup: undefined, dropped: false };
  if (!isRecord(raw)) return { markup: undefined, dropped: true };

  if (raw['force_reply'] === true) {
    const placeholder = raw['input_field_placeholder'];
    return {
      markup: {
        force_reply: true,
        ...(typeof placeholder === 'string' ? { input_field_placeholder: placeholder.slice(0, 64) } : {}),
        ...(raw['selective'] === true ? { selective: true } : {}),
      },
      dropped: false,
    };
  }

  const rows = raw['inline_keyboard'];
  if (!Array.isArray(rows)) return { markup: undefined, dropped: true };
  let dropped = rows.length > MAX_ROWS;
  const keyboard = rows.slice(0, MAX_ROWS).map((row) => {
    if (!Array.isArray(row)) {
      dropped = true;
      return [];
    }
    if (row.length > MAX_BUTTONS) dropped = true;
    return row.slice(0, MAX_BUTTONS).flatMap((item) => {
      const kept = button(item, taskId);
      if (!kept) dropped = true;
      return kept ? [kept] : [];
    });
  }).filter((row) => row.length > 0);

  return { markup: keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined, dropped };
}

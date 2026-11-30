import { stripAllMarkdown } from '../../../domain/task/digestFormat.js';
import type { TelegramReplyContext } from '../TelegramTaskDraftRepository.js';
import type { TelegramMessage } from './types.js';

// Разбивка списка кнопок по 2 в ряд.
export function chunk2<T>(items: readonly T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }
  return rows;
}

// Чистый однострочный excerpt: снимаем markdown-разметку (#, **, `, -, [ссылки], картинки),
// схлопываем пробелы и обрезаем. Кнопки/детали Telegram показывают текст, а не разметку.
export function excerptShort(text: string | null, limit: number): string {
  const s = stripAllMarkdown(text).replace(/\s+/g, ' ').trim();
  if (s.length === 0) return '(без описания)';
  return s.length <= limit ? s : s.slice(0, limit - 1).trimEnd() + '…';
}

// Человекочитаемое имя отправителя для атрибуции задачи-фолбэка: «Имя Фамилия (@username)».
// Сообщение, на которое ответили: автор и текст (или подпись к медиа). Пустое — не контекст.
export function replyContextOf(
  reply: NonNullable<TelegramMessage['reply_to_message']>,
): TelegramReplyContext | null {
  const text = (reply.text ?? reply.caption ?? '').trim();
  if (!text) return null;
  const from = reply.sender_chat?.title?.trim() || (reply.from ? formatSenderName(reply.from) : '');
  return { from: from || null, text };
}

export function formatSenderName(from: {
  readonly first_name?: string;
  readonly last_name?: string;
  readonly username?: string;
}): string {
  const full = [from.first_name, from.last_name]
    .filter((s): s is string => !!s && s.trim().length > 0)
    .join(' ')
    .trim();
  if (full && from.username) return `${full} (@${from.username})`;
  if (full) return full;
  if (from.username) return `@${from.username}`;
  return 'участник';
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

// Группы, где обращения без исполнителя уходят воркеру: incident и смешанная (db/193).
export function isWorkerIntakeMode(mode: string | undefined): boolean {
  return mode === 'incident' || mode === 'mixed';
}

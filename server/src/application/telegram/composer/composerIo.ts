import { type InlineKeyboardMarkup } from '../TelegramClient.js';
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';

// Шлёт сообщение и возвращает messageId (для спиннера / последующего edit). null при ошибке.
export async function sendReturningId(
  c: ComposerCtx,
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
    console.warn('[tg-composer] sendReturningId failed:', err);
    return null;
  }
}

// Редактируем waitMsgId если он есть, иначе шлём новое сообщение.
export async function respond(
  c: ComposerCtx,
  chatId: number,
  waitMsgId: number | null,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<number | null> {
  if (waitMsgId !== null) {
    await edit(c, chatId, waitMsgId, text, replyMarkup);
    return waitMsgId;
  }
  return sendReturningId(c, chatId, text, replyMarkup);
}

// Анимация ожидания: периодически редактирует сообщение кадрами брайля. Возвращает stop().
// Рекурсивный setTimeout (не setInterval) — чтобы тики не накладывались, если edit подвис;
// stop() гарантированно гасит таймер. Все edit'ы best-effort.
export function startSpinner(
  c: ComposerCtx,
  chatId: number,
  messageId: number,
  draftId: string,
): () => Promise<void> {
  let i = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> = Promise.resolve();
  const startedAt = Date.now();
  const tick = async (): Promise<void> => {
    if (stopped) return;
    const current = await c.deps.drafts.getById(draftId).catch(() => null);
    if (!current || current.status !== 'composing') {
      stopped = true;
      return;
    }
    i = (i + 1) % SPINNER_FRAMES.length;
    const sec = Math.round((Date.now() - startedAt) / 1000);
    // После >60с — явно говорим, что процесс идёт и ничего не зависло (большой промпт).
    const text =
      sec < 60
        ? `${SPINNER_FRAMES[i]} Перефразирую…`
        : `${SPINNER_FRAMES[i]} Большой промпт, обрабатываю… ничего не зависло (${sec}с)`;
    if (stopped) return;
    inFlight = c.deps.client
      .editMessageText({
        chatId,
        messageId,
        text,
        parseMode: 'HTML',
        disableWebPagePreview: true,
      })
      .catch(() => {});
    await inFlight;
    if (!stopped) timer = setTimeout(() => void tick(), SPINNER_INTERVAL_MS);
  };
  timer = setTimeout(() => void tick(), SPINNER_INTERVAL_MS);
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    await inFlight;
  };
}

export async function stopActiveSpinner(c: ComposerCtx, draftId: string): Promise<void> {
  await c.activeSpinners.get(draftId)?.();
  c.activeSpinners.delete(draftId);
}

export function notLinkedText(c: ComposerCtx): string {
  const profileUrl = `${c.deps.appUrl.replace(/\/$/, '')}/profile`;
  return `👋 Сначала привяжи аккаунт: открой <a href="${profileUrl}">${profileUrl}</a> и нажми «Login with Telegram», затем отправь /start.`;
}

// replyMarkup — не только inline-клавиатура: для просьбы прислать текст уходит ForceReply.
export async function send(
  c: ComposerCtx,
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup | { force_reply: true; selective?: boolean },
): Promise<void> {
  await c.deps.client
    .sendMessage({ chatId, text, parseMode: 'HTML', disableWebPagePreview: true, replyMarkup })
    .catch((err: unknown) => console.warn('[tg-composer] send failed:', err));
}

export async function edit(
  c: ComposerCtx,
  chatId: number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<void> {
  await c.deps.client.editMessageText({
    chatId,
    messageId,
    text,
    parseMode: 'HTML',
    disableWebPagePreview: true,
    replyMarkup,
  });
}

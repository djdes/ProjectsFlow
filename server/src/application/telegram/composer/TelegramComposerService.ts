import { type TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';
import { isCSharpFixerSource, processDueAutoCreate, resumeOrphanedCompose } from './composerAutoCreate.js';
import { handleCallback } from './composerCallbacks.js';
import { type ComposerCtx, createComposerContext } from './composerContext.js';
import { startFromMessage } from './composerIntake.js';
import { handleInlineQuery } from './composerManualFlow.js';
import { tryApplyPendingText } from './composerSegmentCallbacks.js';
import { type Deps, type TelegramCallbackQuery, type TelegramGroupContext, type TelegramMessageIngestOptions } from './composerTypes.js';
export type { TelegramCallbackQuery, TelegramGroupContext, TelegramMessageIngestOptions } from './composerTypes.js';
export { parseRunModeCallback, runModeKeyboard } from './composerCallbackData.js';
export { aiFailureNotice, replyContextBlock } from './composerText.js';
export { MIXED_PROJECT_CALLBACK_PREFIX, MIXED_CONFIRM_CALLBACK_PREFIX, MIXED_ASSIGNEE_CALLBACK_PREFIX, mixedWorkerConfirmText, mixedWorkerAcceptedText } from './composerMixedText.js';

export class TelegramComposerService {
  private readonly ctx: ComposerCtx;

  constructor(deps: Deps) {
    this.ctx = createComposerContext(deps);
  }

  // Фоновый тик. Дедлайн и claim живут в БД, поэтому рестарт/несколько инстансов безопасны:
  // конкретный черновик из composing в confirming переведёт только один процесс.
  async processDueAutoCreate(limit = 25): Promise<number> {
    return processDueAutoCreate(this.ctx, limit);
  }

  // ИИ-разбор живёт в памяти процесса: перезапуск (выкладка, падение) обрывал его, черновик
  // оставался в composing, ждать результат было некому, и через 10 минут авто-создание делало
  // сырую задачу без проекта и перефразирования. Повторяем такие разборы в новом процессе.
  // Исходное сообщение не хранится — разбираем текст черновика, ответственного из него
  // подставляем по умолчанию.
  async resumeOrphanedCompose(): Promise<number> {
    return resumeOrphanedCompose(this.ctx);
  }

  // Точка входа из HandleTelegramWebhook: не-командное, не-reply сообщение → задача.
  // Любое сообщение прогоняется через простой/быстрый AI-compose (перефраз + авто проект/
  // ответственный/дедлайн); пока AI думает — «Ожидайте, перефразирую…» со спиннером. Если AI
  // недоступен (диспетчер офлайн / job упал / таймаут / битый JSON) — тихий откат на ручной
  // флоу. Все AI-вызовы best-effort: любая ошибка только логируется, бот остаётся рабочим.
  async isCSharpFixerSource(sourceKey: string): Promise<boolean> {
    return isCSharpFixerSource(this.ctx, sourceKey);
  }

  async startFromMessage(
    tgUserId: number,
    chatId: number,
    rawText: string,
    groupCtx?: TelegramGroupContext,
    attachments: readonly TelegramDraftAttachment[] = [],
    options: TelegramMessageIngestOptions = {},
  ): Promise<void> {
    return startFromMessage(this.ctx, tgUserId, chatId, rawText, groupCtx, attachments, options);
  }

  // Phase D — inline-режим: `@ProjectsFlow_Bot текст задачи [@ответственный]` показывает живой
  // список проектов. Выбор отправляет канонический `+<Проект> текст @ответственный` в чат, который
  // затем проходит через тот же конструктор (startFromMessage) — без дублирования логики.
  async handleInlineQuery(inlineQueryId: string, tgUserId: number, query: string): Promise<void> {
    return handleInlineQuery(this.ctx, inlineQueryId, tgUserId, query);
  }

  // Точка входа из HandleTelegramWebhook для callback_query (нажатия кнопок).
  async handleCallback(cq: TelegramCallbackQuery): Promise<void> {
    return handleCallback(this.ctx, cq);
  }

  /**
   * Пришёл ответ на просьбу прислать текст. Возвращает true, если сообщение поглощено правкой —
   * тогда вызывающий НЕ создаёт из него новую задачу.
   *
   * Проверяем, что правит автор черновика: карточка живёт в общем чате, и сосед не должен
   * переписывать чужую задачу своим ответом.
   */
  async tryApplyPendingText(userId: string, chatId: number, text: string): Promise<boolean> {
    return tryApplyPendingText(this.ctx, userId, chatId, text);
  }
}

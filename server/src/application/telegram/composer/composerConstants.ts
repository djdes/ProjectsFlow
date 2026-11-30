import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';
import { type WorkspaceView } from './composerTypes.js';

export const WORKSPACE_OFF: WorkspaceView = {
  mode: 'off',
  current: null,
  options: [],
  multiple: false,
};

// composing-черновик по запросу владельца практически не истекает (~10 лет) — можно вернуться
// к карточке «Новая задача» когда угодно.
export const DRAFT_TTL_SECONDS = 3650 * 24 * 60 * 60;

export const AUTO_CREATE_SECONDS = 10 * 60;

export const AUTO_RETRY_SECONDS = 60;

// Временный сбой (БД, сеть) повторяем раз в минуту, но не дольше суток от создания черновика:
// ошибку, которую повтор не лечит, иначе молотили бы вечно.
export const AUTO_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

export const STALE_CONFIRMATION_SECONDS = 15 * 60;

// Оборванный перезапуском ИИ-разбор повторяем, если он начат не раньше чем столько назад:
// разбор постарше уже не ждут — пусть идёт обычным путём авто-создания.
export const AI_RESUME_WINDOW_MS = 2 * 60 * 60 * 1000;

// Повторный разбор не должно обогнать авто-создание сырой задачи.
export const AI_RESUME_AUTO_CREATE_SECONDS = 3 * 60;

export const PAGE_SIZE = 6;

// кнопок-вариантов на страницу пикера
export const ATTACHMENT_TASK_PAGE_SIZE = 6;

export const EXCERPT_LIMIT = 120;

// --- AI-перефраз (compose pass-1) ---
export const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export const SPINNER_INTERVAL_MS = 2500;

export const WAIT_TEXT = '⏳ Ожидайте, перефразирую…';

// compose-job long-poll: каждый WaitForAiPromptJob блокирует до ~50с; до 20 попыток ≈1000с
// (≈16 мин) — большой/длинный черновик у диспетчера может идти минуты (watchdog в ralph до
// 15 мин); НЕ бросаем раньше, иначе ложный таймаут. Цикл привязан к числу попыток, а НЕ к
// wall-clock — чтобы тест с мгновенным моком (null/таймаут) не уходил в busy-loop.
export const COMPOSE_WAIT_MS = 50_000;

export const COMPOSE_MAX_ATTEMPTS = 20;

export const SEGMENT_TERMINAL = new Set<string>(['succeeded', 'failed', 'cancelled']);

export const EDIT_BTNS_PER_ROW = 4;

// кнопок «✏️ N» в ряд на многосегментной карточке

// --- Колонки канбана (выбор колонки/статуса при создании) ---
// Короткие коды для callback_data (64-байт лимит): статус ↔ 1-символьный код.
export const STATUS_TO_CODE: Record<VisibleKanbanStatus, string> = {
  backlog: 'b',
  manual: 'm',
  todo: 't',
  done: 'd',
};

export const CODE_TO_STATUS: Record<string, VisibleKanbanStatus> = {
  b: 'backlog',
  m: 'manual',
  t: 'todo',
  d: 'done',
};

// Дефолтная колонка при создании задачи из бота (ЧЕРНОВИКИ) — задача не уходит сразу в
// очередь воркера, пока пользователь не выберет «ВОРКЕР»/todo.
export const DEFAULT_COLUMN: VisibleKanbanStatus = 'backlog';

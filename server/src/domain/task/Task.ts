import type { TaskAssignee } from './TaskAssignee.js';
import type { TaskCreator } from './TaskCreator.js';
import type { TaskRecurrence } from './TaskRecurrence.js';

// 'awaiting_clarification' — активная работа на паузе до действия человека
// (ответ на ralph-question, разбор после maxAttempts retry, переформулировка задачи,
// auto-timeout F11). В пайплайне сидит между in_progress и done, поэтому в массиве
// тоже между ними — порядок определяет колонки канбана и фильтры.
//
// 'manual' — отдельная ветка ВНЕ pipeline'а: задачи которые делает человек руками.
// Не имеет авто-переходов; в array идёт в конец чтобы numeric storage order существующих
// строк MariaDB ENUM не менялся (см. db/038).
// 'pending_approval' — работа исполнителем закончена и ждёт приёмки руководителем
// (db/150). Появляется только в пространствах с включённой приёмкой; в 'done' такую
// задачу переводит лишь lead/owner. Стоит перед 'done' — это предпоследний шаг pipeline'а.
// 'custom_1'..'custom_5' — резервные слоты под кастомные колонки проекта (db/154).
// Колонка «существует» только пока в projects.kanban_settings у слота задан label;
// сам статус — обычный, без авто-переходов, как 'manual'. См. domain/kanban/KanbanSettings.
export type TaskStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'awaiting_clarification'
  | 'pending_approval'
  | 'done'
  | 'manual'
  | 'custom_1'
  | 'custom_2'
  | 'custom_3'
  | 'custom_4'
  | 'custom_5';

export const TASK_STATUSES: readonly TaskStatus[] = [
  'backlog',
  'todo',
  'in_progress',
  'awaiting_clarification',
  'pending_approval',
  'done',
  'manual',
  'custom_1',
  'custom_2',
  'custom_3',
  'custom_4',
  'custom_5',
];

// Режим работы Ralph по задаче. См. spec C:/www/ralph/prompts/task-ralph-mode.md.
//   'normal'  — дефолт: worker может задать ralph-question; pre-worker grillme — по триггерам.
//   'silent'  — worker не задаёт вопросов; при неясности сразу blocked. Grillme skip.
//   'grillme' — принудительно запускается grillme (до 10 вопросов), затем worker как normal.
export type RalphMode = 'normal' | 'silent' | 'grillme';

export const RALPH_MODES: readonly RalphMode[] = ['normal', 'silent', 'grillme'];

// Режим запуска воркера по задаче (spec 2026-11-17 §5, db/188). Выбирает человек.
//   'quick' — «Обычное изменение»: исполнитель без ревьюера (дефолт, дешевле и быстрее).
//   'full'  — «Полный прогон»: проверки, ревьюер, эскалация, доставка (токенов в 2–3 раза больше).
export type RunMode = 'quick' | 'full';

export const RUN_MODES: readonly RunMode[] = ['quick', 'full'];

// Приоритет в стиле Todoist: 1=urgent (red), 2=high (orange), 3=medium (blue),
// 4=low (slate). null = без приоритета (без подсветки). См. db/041.
export type TaskPriority = 1 | 2 | 3 | 4;

export const TASK_PRIORITIES: readonly TaskPriority[] = [1, 2, 3, 4];

// Тип задачи: новая функциональность или починка сломанного. null = не определён
// (все задачи до db/153 и всё, что заводят без явного типа). Compose-пайплайн
// проставляет автоматически, человек может переопределить в панели задачи.
export type TaskType = 'feature' | 'bug';

export const TASK_TYPES: readonly TaskType[] = ['feature', 'bug'];

export function isTaskType(value: unknown): value is TaskType {
  return value === 'feature' || value === 'bug';
}

export type Task = {
  readonly id: string;
  readonly projectId: string;
  // Кто создал задачу — серверная атрибуция для аудита/метеринга. null для
  // старых задач (db/088). Заполняется на create; репозиторий читает колонку.
  readonly createdBy: string | null;
  // Создатель показывается только как часть свойства «Создано». Это не владелец задачи
  // и не участник назначения. Optional сохраняет совместимость со старыми fake-репозиториями.
  readonly creator?: TaskCreator | null;
  // Единственный обязательный ответственный. Не зависит от createdBy: любой участник
  // проекта может переназначить задачу или забрать её себе (db/113).
  readonly assignee: TaskAssignee;
  readonly description: string | null;
  // Иконка задачи: эмодзи / lucide:Name[:color] / data-URL картинки. null = без иконки. См. db/093.
  readonly icon: string | null;
  // Обложка задачи (Notion-style): CSS-градиент/пресет или data-URL картинки. null = без обложки. См. db/094.
  readonly cover: string | null;
  // Вертикальное положение фокуса обложки (0..100). Дефолт 50 = центр. См. db/094.
  readonly coverPosition: number;
  readonly status: TaskStatus;
  // Статус задачи до перехода в 'done'. Снимок ставится при move→done, очищается при
  // move из done. Снятие галочки «выполнено» восстанавливает его (фолбэк 'todo', если
  // null/нерасстанавливаемый). См. db/055, MoveTask.
  readonly statusBeforeDone: TaskStatus | null;
  readonly position: number;
  readonly ralphMode: RalphMode;
  readonly runMode: RunMode;
  // Pull-based cancel: момент когда юзер запросил отмену Ralph-работы (NULL = нет
  // запроса). См. db/037, spec C:/www/ralph/prompts/task-ralph-cancel.md.
  readonly ralphCancelRequestedAt: Date | null;
  // Кто запросил (FK на users). NULL когда запроса нет.
  readonly ralphCancelRequestedBy: string | null;
  // Display name запросившего — заполняется через LEFT JOIN users в repository.
  // Null если запроса нет ИЛИ юзер удалён.
  readonly ralphCancelRequestedByDisplayName: string | null;
  // Срок выполнения. Date-only ISO-string 'YYYY-MM-DD' для избегания TZ-багов
  // (UI рендерит через Intl.DateTimeFormat, parsing через new Date(value)).
  // null = без deadline. См. db/041.
  readonly deadline: string | null;
  // Дата начала работ (db/106): диапазон startDate → deadline (Notion date range).
  // null = событие одного дня. Тот же формат 'YYYY-MM-DD'.
  readonly startDate: string | null;
  // Подзадачи (db/107): id родительской задачи. null = верхний уровень.
  readonly parentTaskId: string | null;
  // Релиз / спринт (db/204): id записи из project_milestones. null = без релиза.
  // Optional — старые fake-репозитории поле не заполняют; Drizzle-репозиторий отдаёт всегда.
  readonly milestoneId?: string | null;
  // Приоритет 1..4 (1=urgent, 4=low). null = без приоритета. См. db/041.
  readonly priority: TaskPriority | null;
  // Тип задачи: 'feature' | 'bug'. null = не определён. См. db/153.
  readonly taskType: TaskType | null;
  // Пространство, в котором задачу создали (общий проект, db/182). null = основное
  // пространство проекта. Optional — старые fake-репозитории его не заполняют.
  readonly originWorkspaceId?: string | null;
  // Рабочая Telegram-группа, из которой поставили задачу (db/190). null — не из группы.
  // Optional — старые fake-репозитории его не заполняют.
  readonly groupOrigin?: TaskGroupOrigin | null;
  // Правило повтора (db/185). null = не повторяется. При переходе в 'done' сервер ставит
  // следующий повтор (SpawnNextRecurringTask). Optional — старые fake-репозитории его не
  // заполняют; Drizzle-репозиторий отдаёт всегда.
  readonly recurrence?: TaskRecurrence | null;
  // Уже поставленный следующий повтор (db/185) — серверная пометка идемпотентности,
  // клиенту не отдаётся. null = ещё не ставили.
  readonly recurrenceNextTaskId?: string | null;
  // Автозапуск воркера (перевод из backlog/manual в todo) после выполнения всех блокеров (db/200).
  readonly autoStartOnUnblock?: boolean;
  // Мягкое удаление (db/134). null = живая задача, Date = лежит в корзине.
  // Optional, а не обязательное: обычные выборки задач отдают только живые задачи,
  // поэтому подавляющее большинство мест не должно думать про это поле —
  // заполнено оно только в trash-выборках.
  readonly deletedAt?: Date | null;
  readonly deletedBy?: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

// Откуда пришла задача: рабочая Telegram-группа (db/190). Снимки названия и имени автора —
// на момент постановки; время постановки — createdAt задачи.
export type TaskGroupOrigin = {
  readonly chatId: number;
  readonly title: string | null;
  readonly authorUserId: string | null;
  readonly authorName: string | null;
};

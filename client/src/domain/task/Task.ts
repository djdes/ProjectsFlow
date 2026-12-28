import type { TaskAssignee } from './TaskAssignee';
import type { TaskCreator } from './TaskCreator';
import type { TaskRecurrence } from './TaskRecurrence';

// 'awaiting_clarification' — активная задача на паузе до действия человека (ответ на
// ralph-question, разбор после maxAttempts retry, переформулировка). Между in_progress
// и done — порядок в массиве определяет колонки канбана.
//
// 'manual' — отдельная ветка ВНЕ pipeline'а: колонка для задач, которые делает человек
// руками. Не имеет авто-переходов. В array идёт в конец чтобы зеркалить ENUM (db/038).
export type TaskStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'awaiting_clarification'
  // Работа закончена исполнителем и ждёт приёмки руководителем (db/150). Только
  // lead/owner переводит такую задачу в 'done'.
  | 'pending_approval'
  | 'done'
  | 'manual'
  // Резервные слоты под кастомные колонки проекта (db/154). Колонка существует, пока
  // у слота задан label в kanban_settings; авто-переходов нет, как у 'manual'.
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

// Режим работы Ralph по задаче. Mirrors server/src/domain/task/Task.ts.
// См. spec C:/www/ralph/prompts/task-ralph-mode.md.
export type RalphMode = 'normal' | 'silent' | 'grillme';

export const RALPH_MODES: readonly RalphMode[] = ['normal', 'silent', 'grillme'];

// Приоритет в стиле Todoist: 1=urgent (red), 2=high (orange), 3=medium (blue),
// 4=low (slate). null = без приоритета. См. db/041, domain/task/priorityMeta.ts
// для label/color metadata.
export type TaskPriority = 1 | 2 | 3 | 4;

export const TASK_PRIORITIES: readonly TaskPriority[] = [1, 2, 3, 4];

// Тип задачи: новая функциональность или починка сломанного. null = не определён.
// Проставляется автоматически при разборе сообщения, меняется вручную в панели задачи.
// Mirrors server/src/domain/task/Task.ts. См. db/153.
export type TaskType = 'feature' | 'bug';

export const TASK_TYPES: readonly TaskType[] = ['feature', 'bug'];

export const TASK_TYPE_LABEL: Record<TaskType, string> = {
  feature: 'Фича',
  bug: 'Баг',
};

// Метаданные для UI dropdown / badge — label, описание (tooltip), иконка.
// Иконки — emoji для быстрой визуальной идентификации в плотной канбан-сетке.
export const RALPH_MODE_META: Record<RalphMode, { label: string; description: string; icon: string }> = {
  normal: {
    label: 'Обычный',
    description: 'Стандартный режим, если есть вопросы — задаются',
    icon: '🤖',
  },
  silent: {
    label: 'Тихий',
    description: 'Ничего не спрашивает, просто делает',
    icon: '🔇',
  },
  grillme: {
    label: 'Много вопросов',
    description: 'Скилл GrillMe: много вопросов, потом работа',
    icon: '🎓',
  },
};

// Режим запуска воркера по задаче (spec 2026-11-17 §5, db/188). Выбирает человек.
export type RunMode = 'quick' | 'full';

export const RUN_MODES: readonly RunMode[] = ['quick', 'full'];

export const RUN_MODE_META: Record<RunMode, { label: string; description: string }> = {
  quick: {
    label: 'Обычное изменение',
    description: 'Исполнитель без ревьюера — быстрее и дешевле',
  },
  full: {
    label: 'Полный прогон',
    description: 'Проверки, ревьюер, эскалация, доставка; расход токенов в 2–3 раза выше',
  },
};

export type Task = {
  // Task-scoped capability returned by the direct task endpoint.
  readonly canEdit?: boolean;
  // Остановка работы воркера: доступна любому редактору, который видит задачу, даже без canEdit.
  readonly canCancelWork?: boolean;
  readonly canTransferProject?: boolean;
  readonly context?: {
    readonly projectName: string;
    readonly workspaceId: string;
    readonly isInbox: boolean;
    readonly canReadProject: boolean;
  };
  readonly id: string;
  readonly projectId: string;
  // Исторический автор. Показывается только рядом с датой в свойстве «Создано» и
  // не участвует в назначении. Optional — для совместимости с кэшами старого API.
  readonly creator?: TaskCreator | null;
  // Единственный обязательный ответственный (db/113). Создатель задачи не участвует
  // в назначении и отображается отдельно только в метаданных «Создано».
  readonly assignee: TaskAssignee;
  readonly description: string | null;
  // Иконка задачи: эмодзи / lucide:Name[:color] / data-URL картинки. null = без иконки. См. db/093.
  readonly icon: string | null;
  // Обложка задачи (Notion-style): CSS-градиент/пресет или data-URL картинки. null = без обложки. См. db/094.
  readonly cover: string | null;
  // Вертикальное положение фокуса обложки (0..100). Дефолт 50 = центр. См. db/094.
  readonly coverPosition: number;
  readonly status: TaskStatus;
  // Статус до перехода в 'done' — для восстановления прежней колонки при снятии галочки.
  // null = нет снапшота. Заполняется backend'ом (db/055). Optional на проводе.
  readonly statusBeforeDone: TaskStatus | null;
  readonly position: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  // Заполняются list-эндпоинтом. Для одиночных task-fetch'ей могут отсутствовать.
  readonly commitCount?: number;
  readonly attachmentCount?: number;
  readonly commentCount?: number;
  // Режим работы Ralph (default 'normal' если backend без 035).
  readonly ralphMode: RalphMode;
  // Режим запуска воркера (default 'quick', если backend без db/188).
  readonly runMode: RunMode;
  // Pull-based отмена Ralph-работы (db/037). null = нет запроса. См. spec
  // C:/www/ralph/prompts/task-ralph-cancel.md.
  readonly ralphCancelRequestedAt: Date | null;
  readonly ralphCancelRequestedBy: string | null;
  readonly ralphCancelRequestedByDisplayName: string | null;
  // Срок выполнения. ISO-string 'YYYY-MM-DD' (без времени). null = не задан. См. db/041.
  readonly deadline: string | null;
  // Дата начала работ (db/106): диапазон startDate → deadline (Notion date range).
  // null = событие одного дня (только deadline).
  readonly startDate: string | null;
  // Подзадачи (db/107): id родительской задачи. null = верхний уровень.
  readonly parentTaskId: string | null;
  // Релиз / спринт (db/204): id записи из project_milestones. null = без релиза.
  readonly milestoneId?: string | null;
  // Приоритет 1..4 (1=urgent, 4=low). null = без приоритета. См. db/041.
  readonly priority: TaskPriority | null;
  // Тип задачи ('feature' | 'bug'). null = не определён. См. db/153.
  readonly taskType: TaskType | null;
  // Пространство, где создана задача общего проекта (db/182). null — основное.
  readonly originWorkspaceId?: string | null;
  // Рабочая Telegram-группа, из которой поставили задачу (db/190). null — не из группы.
  // Optional — старые кэши/фикстуры поля не знают.
  readonly groupOrigin?: TaskGroupOrigin | null;
  // Правило повтора (db/185). null = не повторяется. Выполнили задачу — сервер сам ставит
  // следующую. Optional — старые кэши/фикстуры поля не знают.
  readonly recurrence?: TaskRecurrence | null;
  // Автозапуск воркера после снятия всех зависимостей-блокеров (db/200).
  readonly autoStartOnUnblock?: boolean;
};

// Откуда пришла задача: рабочая Telegram-группа (db/190). Снимки названия группы и имени
// автора — на момент постановки; время — createdAt задачи.
export type TaskGroupOrigin = {
  readonly chatId: number;
  readonly title: string | null;
  readonly authorUserId: string | null;
  readonly authorName: string | null;
};

// Короткий ID задачи (первые 8 hex-символов UUID без дефисов) — для вставки в commit
// message в формате `[xxxxxxxx]`. Server'ный SyncTaskCommits парсит этот pattern.
export function taskShortId(taskId: string): string {
  return taskId.replace(/-/g, '').slice(0, 8).toLowerCase();
}

import type { RalphMode, RunMode, Task, TaskPriority, TaskGroupOrigin, TaskStatus, TaskType } from '../../domain/task/Task.js';
import type { TaskRecurrence } from '../../domain/task/TaskRecurrence.js';

export type CreateTaskInput = {
  readonly id: string;
  readonly projectId: string;
  // Кто создал — серверная атрибуция для аудита/метеринга (db/088).
  readonly createdBy: string | null;
  // Кто выполнил действие. Может отличаться от createdBy у автоматизаций.
  readonly actorUserId?: string | null;
  // Обязательный ответственный новой задачи. CreateTask по умолчанию передаёт actor'а.
  readonly assigneeUserId: string;
  readonly description: string;
  // Иконка задачи: эмодзи / lucide:Name[:color] / data-URL. null/undefined = без иконки. См. db/093.
  readonly icon?: string | null;
  // Обложка задачи: CSS-градиент/пресет или data-URL. null/undefined = без обложки. См. db/094.
  readonly cover?: string | null;
  // Вертикальное положение фокуса обложки (0..100). undefined = дефолт 50. См. db/094.
  readonly coverPosition?: number;
  readonly status: TaskStatus;
  readonly position: number;
  // Режим работы Ralph (default 'normal'). См. domain RalphMode.
  readonly ralphMode?: RalphMode;
  readonly runMode?: RunMode;
  // Срок выполнения (ISO 'YYYY-MM-DD'). null = без deadline.
  readonly deadline?: string | null;
  // Дата начала (диапазон startDate → deadline). null = событие одного дня.
  readonly startDate?: string | null;
  // Подзадача: id родителя (тот же проект). null/undefined = верхний уровень.
  readonly parentTaskId?: string | null;
  // Релиз / спринт (db/204). null/undefined = без релиза.
  readonly milestoneId?: string | null;
  // Приоритет 1..4 (1=urgent, 4=low). null = без приоритета.
  readonly priority?: TaskPriority | null;
  // Тип задачи. null/undefined = не определён.
  readonly taskType?: TaskType | null;
  // Пространство создания в общем проекте (db/182). null/undefined = основное.
  readonly originWorkspaceId?: string | null;
  // Правило повтора (db/185). null/undefined = не повторяется.
  readonly recurrence?: TaskRecurrence | null;
};

export type UpdateTaskPatch = {
  readonly assigneeUserId?: string;
  readonly description?: string | null;
  // null = очистить иконку. undefined = не менять. См. db/093.
  readonly icon?: string | null;
  // null = очистить обложку. undefined = не менять. См. db/094.
  readonly cover?: string | null;
  // Вертикальное положение фокуса обложки (0..100). undefined = не менять. См. db/094.
  readonly coverPosition?: number;
  readonly status?: TaskStatus;
  // Снимок статуса до 'done'. null = очистить. undefined = не менять. См. db/055, MoveTask.
  readonly statusBeforeDone?: TaskStatus | null;
  readonly position?: number;
  readonly ralphMode?: RalphMode;
  readonly runMode?: RunMode;
  // null = очистить deadline. undefined = не менять.
  readonly deadline?: string | null;
  // null = очистить дату начала. undefined = не менять.
  readonly startDate?: string | null;
  // null = убрать связь с родительской задачей. undefined = не менять.
  readonly parentTaskId?: string | null;
  // null = отвязать от релиза/спринта. undefined = не менять. См. db/204.
  readonly milestoneId?: string | null;
  // null = убрать приоритет. undefined = не менять.
  readonly priority?: TaskPriority | null;
  // null = сбросить тип в «не определён». undefined = не менять.
  readonly taskType?: TaskType | null;
  // null = больше не повторять. undefined = не менять. См. db/185.
  readonly recurrence?: TaskRecurrence | null;
  // Автозапуск воркера после снятия всех зависимостей-блокеров (db/200).
  readonly autoStartOnUnblock?: boolean;
};

/**
 * Пометка «следующий повтор уже поставлен» у выполненной задачи (db/185). Отдельный порт,
 * а не методы TaskRepository: он нужен одному use-case'у (SpawnNextRecurringTask), и так
 * не приходится дописывать заглушки во все fake-репозитории задач.
 */
export interface TaskRecurrenceLedger {
  /**
   * Атомарно занять слот следующего повтора: записать `nextTaskId`, только если слот пуст.
   * true — слот наш (ставим копию), false — копию уже ставили (повторное выполнение).
   */
  claimNextOccurrence(taskId: string, nextTaskId: string): Promise<boolean>;
  /**
   * Заменить значение слота, если там всё ещё `expected` (резерв → id созданной задачи;
   * резерв → null, если создать копию не удалось и слот надо освободить).
   */
  replaceNextOccurrence(taskId: string, expected: string, next: string | null): Promise<void>;
}

// Лёгкая ссылка на задачу в корзине (для авто-purge).
export type TrashedTaskRef = {
  readonly id: string;
  readonly projectId: string;
  readonly deletedAt: Date;
};

export type TaskListOptions = {
  readonly excludeDone?: boolean;
};

export interface TaskRepository {
  listByProject(projectId: string, options?: TaskListOptions): Promise<Task[]>;
  // Пометить задачу как поставленную из рабочей Telegram-группы (db/190). Optional — старые
  // fake-репозитории без него.
  setGroupOrigin?(taskId: string, origin: TaskGroupOrigin): Promise<void>;
  /**
   * Сколько задач пользователя закрыто — по пространствам. Считаем ТЕКУЩЕЕ состояние
   * доски (status='done', ответственный — он), а не события журнала: журнал чистится
   * через 30 дней, и «за всё время» по нему посчитать нельзя.
   */
  countDoneByWorkspaceForAssignee(
    userId: string,
  ): Promise<Array<{ workspaceId: string; count: number }>>;
  /**
   * Массовый перевод статуса в нескольких проектах. Нужен выключению воркера (db/152):
   * колонка «Воркер» исчезает, и лежащие в ней задачи уезжают в «Черновики», чтобы не
   * пропасть с доски вместе с колонкой. Возвращает число перенесённых задач.
   */
  bulkChangeStatus(
    projectIds: readonly string[],
    from: TaskStatus,
    to: TaskStatus,
  ): Promise<number>;
  // Батч-выборка задач по id (для верхнего личного канбана — задачи из разных проектов).
  // Порядок результата не гарантируется; вызывающий строит Map по id.
  listByIds(taskIds: readonly string[]): Promise<Task[]>;
  // Живые задачи сразу нескольких проектов одним запросом. Порядок — как в listByProject
  // (project, status, position). Access-check делает вызывающий use-case.
  listByProjects(projectIds: readonly string[], options?: TaskListOptions): Promise<Task[]>;
  /**
   * Подсчёт открытых живых задач (`todo`, `in_progress`, `awaiting_clarification`)
   * по списку проектов одним GROUP BY запросом. Проекты с 0 открытых задач могут
   * отсутствовать в возвращаемой Map (вызывающий трактует отсутствие как 0).
   */
  countOpenByProjectIds(projectIds: readonly string[]): Promise<Map<string, number>>;
  // Все задачи, где userId — текущий ответственный (в любых проектах).
  listAssignedTo(userId: string): Promise<Task[]>;
  // Как listAssignedTo, но только задачи проектов заданного пространства (изоляция
  // «Входящих» по активному team-пространству — см. ListTasksAssignedToMe).
  listAssignedToInWorkspace(userId: string, workspaceId: string, options?: TaskListOptions): Promise<Task[]>;
  // Задачи в одном статусе по всем проектам пространства (именованным и личным) — очередь
  // приёмки руководителя (ListApprovalQueue). Access-check делает вызывающий use-case.
  listByStatusInWorkspace(workspaceId: string, status: TaskStatus): Promise<Task[]>;
  // Все выборки выше и getById отдают ТОЛЬКО живые задачи: удалённая задача (db/134)
  // не должна «воскресать» ни в одном виде.
  getById(taskId: string): Promise<Task | null>;
  /**
   * Чтение задачи вместе с удалёнными — только для корзины/восстановления. Обычный
   * код должен звать getById: иначе удалённая задача просочится в UI/уведомления.
   */
  getByIdIncludingDeleted(taskId: string): Promise<Task | null>;
  // Содержимое корзины проекта: только удалённые задачи, свежие сверху.
  listTrashedByProject(projectId: string): Promise<Task[]>;
  /**
   * Из переданных id вернуть те, что больше НЕ доступны как живая задача (в корзине или
   * физически снесены). Нужно лог-сущностям (уведомления, лента активности): они хранят
   * taskId денормализованно и не джойнятся с tasks, поэтому чтение помечает такие записи
   * флагом, а не правит историю задним числом.
   */
  findDeletedTaskIds(taskIds: readonly string[]): Promise<Set<string>>;
  /**
   * Задачи, пролежавшие в корзине дольше cutoff — вход авто-purge (PurgeTrashedTasks).
   * Глобально по всем проектам: чистильщик системный, не привязан к вызывающему.
   * Отдаём только ссылки, а не Task: purge-циклу нужны лишь id, а полный Task тянет
   * джойны пользователей на каждую строку.
   */
  listTrashedBefore(cutoff: Date, limit: number): Promise<readonly TrashedTaskRef[]>;
  create(input: CreateTaskInput): Promise<Task>;
  update(
    taskId: string,
    patch: UpdateTaskPatch,
    actorUserId?: string | null,
    expected?: { readonly projectId: string; readonly status: TaskStatus },
    workerOrigin?: boolean,
  ): Promise<Task | null>;
  /**
   * Мягкое удаление (db/134): проставляет deleted_at/deleted_by, строка и все её
   * child-таблицы остаются на месте. Идемпотентно — повторный вызов на уже удалённой
   * задаче возвращает false и НЕ переписывает deleted_at.
   * Возвращает true, если задача была живой и стала удалённой.
   */
  softDelete(taskId: string, deletedByUserId: string | null): Promise<boolean>;
  /**
   * Снять метку удаления. Возвращает задачу с ТЕМ ЖЕ id (не пересоздаёт), поэтому
   * комментарии, версии, привязанные коммиты и внешние ссылки переживают откат.
   * null, если задачи нет или она не была удалена.
   */
  restore(taskId: string, actorUserId?: string | null): Promise<Task | null>;
  // Физическое удаление одной строки. Осталось для purge-сценариев; обычное удаление
  // задачи — softDelete.
  delete(taskId: string): Promise<boolean>;
  /**
   * ФИЗИЧЕСКИ удалить задачу вместе со ВСЕМИ её child-строками (комментарии, аттачи, коммиты,
   * версии, legacy-история назначений, live-сессии/события, telegram-маппинги,
   * email-токены) в одной
   * транзакции. Без этого удаление задачи оставляло сироты (FK на схеме нет). Возвращает
   * true, если задача существовала.
   */
  deleteWithChildren(taskId: string): Promise<boolean>;
  // Возвращает min/max позицию в колонке — для расчёта новой position при insert "сверху" / "снизу".
  getPositionBounds(projectId: string, status: TaskStatus): Promise<{ min: number; max: number } | null>;
  /**
   * Перенумеровать колонку (projectId, status) целыми с равным шагом по текущему
   * порядку position. Нужно когда float-midpoint между соседями схлопывается (после
   * ~десятков вставок в одно место) и новую position уже не вставить без коллизии.
   * Атомарно (одна TX). Возвращает актуальную position указанной задачи после
   * перенумерации (или null, если её нет в колонке).
   */
  rebalanceColumn(projectId: string, status: TaskStatus, taskId: string): Promise<number | null>;
  /**
   * Установить ralph_cancel_requested_at = now() и ralph_cancel_requested_by = userId.
   * Идемпотентно: если уже установлено — оставляем существующие значения. Используется
   * RequestRalphCancel для signal'а Ralph диспетчеру.
   */
  requestRalphCancel(taskId: string, userId: string): Promise<Task | null>;
  /**
   * Сброс ralph_cancel_requested_at + by (NULL). Используется:
   *  - RevokeRalphCancel когда юзер передумал отменять
   *  - AckRalphCancel когда Ralph обработал отмену
   */
  clearRalphCancel(taskId: string, actorUserId?: string | null): Promise<Task | null>;
  /**
   * Перенос задачи в другой проект (только для inbox → реальный). Меняет
   * tasks.project_id. Используется MoveTaskToProject use-case'ом.
   * Position не пересчитываем — задача попадает в проект с её текущим position
   * и status (как правило 'todo'/'done'); UI отсортирует.
   */
  moveToProject(
    taskId: string,
    targetProjectId: string,
    assigneeUserId: string,
    actorUserId?: string | null,
    // Пространство создания в новом проекте (db/182); null — основное.
    originWorkspaceId?: string | null,
  ): Promise<Task | null>;
}

import { aliasedTable, and, asc, desc, eq, inArray, lt, max, min, ne, sql, or } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  taskDelegations,
  taskDependencies,
  tasks,
  projects,
  users,
  taskComments,
  taskAttachments,
  taskCommits,
  taskVersions,
  taskProgressEvents,
  liveSessions,
  recentTaskViews,
  telegramTaskMessages,
  emailActionTokens,
  type TaskRow, projectWorkspaceAccess } from '../db/schema.js';
import {
  TASK_STATUSES,
  isTaskType,
  type RalphMode,
  type RunMode,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type TaskGroupOrigin,
} from '../../domain/task/Task.js';
import type {
  CreateTaskInput,
  TaskListOptions,
  TaskRecurrenceLedger,
  TaskRepository,
  TrashedTaskRef,
  UpdateTaskPatch,
} from '../../application/task/TaskRepository.js';
import { memoKey, type RequestMemo } from '../request/RequestMemo.js';
import { parseTaskRecurrence, serializeTaskRecurrence } from '../../domain/task/TaskRecurrence.js';
import type { TaskVersionRecorder } from '../../application/task/TaskVersionRecorder.js';
import { activeTasks, taskDeleted } from './taskSoftDelete.js';

// Row shape с заджойненным display_name запросившего отмену Ralph.
type TaskRowJoined = Omit<TaskRow, 'deletedAt' | 'deletedBy'> & {
  deletedAt?: Date | null;
  deletedBy?: string | null;
} & {
  cancelByDisplayName: string | null;
  assigneeDisplayName: string | null;
  assigneeAvatarUrl: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
};

// status_before_done — VARCHAR в БД, поэтому валидируем против enum (а не голый cast):
// невалидное/legacy значение читаем как null (фолбэк восстановления — 'todo').
function asTaskStatus(v: string | null | undefined): TaskStatus | null {
  return v && (TASK_STATUSES as readonly string[]).includes(v) ? (v as TaskStatus) : null;
}

function toTask(row: TaskRowJoined): Task {
  return {
    id: row.id,
    projectId: row.projectId,
    createdBy: row.createdBy ?? null,
    creator: row.createdBy
      ? {
          userId: row.createdBy,
          displayName: row.creatorDisplayName ?? 'Удалённый пользователь',
          avatarUrl: row.creatorAvatarUrl ?? null,
        }
      : null,
    assignee: {
      userId: row.assigneeUserId,
      displayName: row.assigneeDisplayName ?? 'Удалённый пользователь',
      avatarUrl: row.assigneeAvatarUrl ?? null,
    },
    description: row.description ?? null,
    icon: row.icon ?? null,
    cover: row.cover ?? null,
    coverPosition: row.coverPosition ?? 50,
    status: row.status as TaskStatus,
    statusBeforeDone: asTaskStatus(row.statusBeforeDone),
    position: row.position,
    // VARCHAR в БД, cast в domain enum. Дефолт 'normal' — соответствует SQL DEFAULT,
    // защита от unexpected значений (если миграция/ручной UPDATE проставит чушь).
    ralphMode: (row.ralphMode as RalphMode) ?? 'normal',
    runMode: row.runMode === 'full' ? 'full' : ('quick' as RunMode),
    ralphCancelRequestedAt: row.ralphCancelRequestedAt ?? null,
    ralphCancelRequestedBy: row.ralphCancelRequestedBy ?? null,
    ralphCancelRequestedByDisplayName: row.cancelByDisplayName ?? null,
    // Drizzle с mysql2 возвращает DATE-колонку как string 'YYYY-MM-DD' (см. drizzle docs).
    // Cast не нужен — TypeScript $inferSelect уже даёт string | null.
    deadline: row.deadline ?? null,
    startDate: row.startDate ?? null,
    parentTaskId: row.parentTaskId ?? null,
    milestoneId: row.milestoneId ?? null,
    // tinyint 1..4 — на проводе number. Cast в TaskPriority безопасен (валидация в zod
    // на write-path; на read возможно увидим число вне диапазона если кто-то сделал
    // ручной UPDATE — но это edge-case).
    priority: row.priority !== null && row.priority !== undefined
      ? (row.priority as TaskPriority)
      : null,
    // VARCHAR в БД: неизвестное значение (ручной UPDATE, будущий тип со старого клиента)
    // читаем как «не определён», а не протаскиваем мусор в домен.
    taskType: isTaskType(row.taskType) ? row.taskType : null,
    originWorkspaceId: row.originWorkspaceId ?? null,
    groupOrigin:
      row.originGroupChatId !== null && row.originGroupChatId !== undefined
        ? {
            chatId: Number(row.originGroupChatId),
            title: row.originGroupTitle ?? null,
            authorUserId: row.originGroupAuthorUserId ?? null,
            authorName: row.originGroupAuthorName ?? null,
          }
        : null,
    // VARCHAR в БД (db/185): битая строка читается как «не повторяется».
    recurrence: parseTaskRecurrence(row.recurrence),
    recurrenceNextTaskId: row.recurrenceNextTaskId ?? null,
    autoStartOnUnblock: Boolean(row.autoStartOnUnblock),
    deletedAt: row.deletedAt ?? null,
    deletedBy: row.deletedBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleTaskRepository implements TaskRepository, TaskRecurrenceLedger {
  constructor(
    private readonly db: Database,
    private readonly history?: TaskVersionRecorder,
    private readonly memo?: Pick<RequestMemo, 'memoize'>,
  ) {}

  // Базовый SELECT с LEFT JOIN users для display name запросившего cancel.
  // LEFT JOIN — потому что флаг чаще NULL (стандартный кейс).
  private baseSelect() {
    const assigneeUser = aliasedTable(users, 'task_assignee_user');
    const creatorUser = aliasedTable(users, 'task_creator_user');
    return this.db
      .select({
        id: tasks.id,
        projectId: tasks.projectId,
        // ВАЖНО: без этой строки row.createdBy = undefined → toTask даёт null → воркер метерит
        // на диспетчера, а не на создателя задачи (баг: `as TaskRowJoined` прятал это от tsc).
        createdBy: tasks.createdBy,
        assigneeUserId: tasks.assigneeUserId,
        assigneeDisplayName: assigneeUser.displayName,
        assigneeAvatarUrl: assigneeUser.avatarUrl,
        creatorDisplayName: creatorUser.displayName,
        creatorAvatarUrl: creatorUser.avatarUrl,
        description: tasks.description,
        icon: tasks.icon,
        cover: tasks.cover,
        coverPosition: tasks.coverPosition,
        status: tasks.status,
        statusBeforeDone: tasks.statusBeforeDone,
        position: tasks.position,
        ralphMode: tasks.ralphMode,
        runMode: tasks.runMode,
        ralphCancelRequestedAt: tasks.ralphCancelRequestedAt,
        ralphCancelRequestedBy: tasks.ralphCancelRequestedBy,
        deadline: tasks.deadline,
        startDate: tasks.startDate,
        parentTaskId: tasks.parentTaskId,
        milestoneId: tasks.milestoneId,
        priority: tasks.priority,
        taskType: tasks.taskType,
        originWorkspaceId: tasks.originWorkspaceId,
        originGroupChatId: tasks.originGroupChatId,
        originGroupTitle: tasks.originGroupTitle,
        originGroupAuthorUserId: tasks.originGroupAuthorUserId,
        originGroupAuthorName: tasks.originGroupAuthorName,
        recurrence: tasks.recurrence,
        recurrenceNextTaskId: tasks.recurrenceNextTaskId,
        autoStartOnUnblock: tasks.autoStartOnUnblock,
        deletedAt: tasks.deletedAt,
        deletedBy: tasks.deletedBy,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
        cancelByDisplayName: users.displayName,
      })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.ralphCancelRequestedBy))
      .leftJoin(assigneeUser, eq(assigneeUser.id, tasks.assigneeUserId))
      .leftJoin(creatorUser, eq(creatorUser.id, tasks.createdBy));
  }

  async listByProject(projectId: string, options?: TaskListOptions): Promise<Task[]> {
    const cond = options?.excludeDone
      ? and(eq(tasks.projectId, projectId), ne(tasks.status, 'done'))
      : eq(tasks.projectId, projectId);
    const rows = await this.baseSelect()
      .where(activeTasks(cond))
      .orderBy(asc(tasks.status), asc(tasks.position), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async listByIds(taskIds: readonly string[]): Promise<Task[]> {
    if (taskIds.length === 0) return [];
    const rows = await this.baseSelect().where(activeTasks(inArray(tasks.id, [...taskIds])));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async listByProjects(projectIds: readonly string[], options?: TaskListOptions): Promise<Task[]> {
    if (projectIds.length === 0) return [];
    const cond = options?.excludeDone
      ? and(inArray(tasks.projectId, [...projectIds]), ne(tasks.status, 'done'))
      : inArray(tasks.projectId, [...projectIds]);
    const rows = await this.baseSelect()
      .where(activeTasks(cond))
      .orderBy(asc(tasks.projectId), asc(tasks.status), asc(tasks.position), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async countOpenByProjectIds(projectIds: readonly string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const uniqueIds = [...new Set(projectIds)];
    if (uniqueIds.length === 0) return counts;
    const rows = await this.db
      .select({
        projectId: tasks.projectId,
        n: sql<number>`COUNT(*)`,
      })
      .from(tasks)
      .where(
        activeTasks(
          inArray(tasks.projectId, uniqueIds),
          inArray(tasks.status, ['todo', 'in_progress', 'awaiting_clarification']),
        ),
      )
      .groupBy(tasks.projectId);
    for (const row of rows) {
      counts.set(row.projectId, Number(row.n));
    }
    return counts;
  }

  async listAssignedTo(userId: string): Promise<Task[]> {
    const rows = await this.baseSelect()
      .where(activeTasks(eq(tasks.assigneeUserId, userId)))
      .orderBy(asc(tasks.status), asc(tasks.position), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async listAssignedToInWorkspace(
    userId: string,
    workspaceId: string,
    options?: TaskListOptions,
  ): Promise<Task[]> {
    // Скоуп по пространству — через принадлежность проекта задачи: основное пространство
    // или подключённое (общий проект, db/182). Список id вместо join, чтобы не трогать
    // leftJoin-набор baseSelect.
    const projectIds = await this.workspaceProjectIds(workspaceId);
    if (projectIds.length === 0) return [];
    const cond = options?.excludeDone
      ? and(eq(tasks.assigneeUserId, userId), inArray(tasks.projectId, projectIds), ne(tasks.status, 'done'))
      : and(eq(tasks.assigneeUserId, userId), inArray(tasks.projectId, projectIds));
    const rows = await this.baseSelect()
      .where(activeTasks(cond))
      .orderBy(asc(tasks.status), asc(tasks.position), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  // Проекты пространства: основные и подключённые к нему (db/182). Сначала резолвим id —
  // OR двух IN-подзапросов не даёт MariaDB полусоединение и сканирует tasks целиком.
  private async workspaceProjectIds(workspaceId: string): Promise<string[]> {
    const load = async (): Promise<string[]> => {
      const [home, linked] = await Promise.all([
        this.db.select({ id: projects.id }).from(projects).where(eq(projects.workspaceId, workspaceId)),
        this.db
          .select({ id: projectWorkspaceAccess.projectId })
          .from(projectWorkspaceAccess)
          .where(eq(projectWorkspaceAccess.workspaceId, workspaceId)),
      ]);
      return [...new Set([...home, ...linked].map((row) => row.id))];
    };
    return this.memo ? this.memo.memoize(memoKey('tasks.workspaceProjectIds', workspaceId), load) : load();
  }

  async listByStatusInWorkspace(workspaceId: string, status: TaskStatus): Promise<Task[]> {
    // Тот же скоуп по пространству, что у listAssignedToInWorkspace: через проект задачи.
    const projectIds = await this.workspaceProjectIds(workspaceId);
    if (projectIds.length === 0) return [];
    const rows = await this.baseSelect()
      .where(activeTasks(and(eq(tasks.status, status), inArray(tasks.projectId, projectIds))))
      .orderBy(asc(tasks.updatedAt), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async getById(taskId: string): Promise<Task | null> {
    const rows = await this.baseSelect().where(activeTasks(eq(tasks.id, taskId))).limit(1);
    return rows[0] ? toTask(rows[0] as TaskRowJoined) : null;
  }

  async getByIdIncludingDeleted(taskId: string): Promise<Task | null> {
    const rows = await this.baseSelect().where(eq(tasks.id, taskId)).limit(1);
    return rows[0] ? toTask(rows[0] as TaskRowJoined) : null;
  }

  async listTrashedByProject(projectId: string): Promise<Task[]> {
    const rows = await this.baseSelect()
      .where(and(eq(tasks.projectId, projectId), taskDeleted()))
      .orderBy(desc(tasks.deletedAt), asc(tasks.id));
    return rows.map((r) => toTask(r as TaskRowJoined));
  }

  async findDeletedTaskIds(taskIds: readonly string[]): Promise<Set<string>> {
    if (taskIds.length === 0) return new Set();
    const rows = await this.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(activeTasks(inArray(tasks.id, [...taskIds])));
    // Строки могли и вовсе исчезнуть (purge проекта) — «нет среди живых» тоже считаем удалённой.
    const alive = new Set(rows.map((r) => r.id));
    return new Set([...taskIds].filter((id) => !alive.has(id)));
  }

  async listTrashedBefore(cutoff: Date, limit: number): Promise<readonly TrashedTaskRef[]> {
    const rows = await this.db
      .select({ id: tasks.id, projectId: tasks.projectId, deletedAt: tasks.deletedAt })
      .from(tasks)
      .where(and(taskDeleted(), lt(tasks.deletedAt, cutoff)))
      // Сначала самые залежавшиеся: при упоре в limit следующий проход добирает остаток.
      .orderBy(asc(tasks.deletedAt), asc(tasks.id))
      .limit(limit);
    return rows.map((r) => ({ id: r.id, projectId: r.projectId, deletedAt: r.deletedAt as Date }));
  }

  async setGroupOrigin(taskId: string, origin: TaskGroupOrigin): Promise<void> {
    await this.db
      .update(tasks)
      .set({
        originGroupChatId: origin.chatId,
        originGroupTitle: origin.title?.slice(0, 255) ?? null,
        originGroupAuthorUserId: origin.authorUserId,
        originGroupAuthorName: origin.authorName?.slice(0, 255) ?? null,
        // Пометка происхождения — не правка задачи: updated_at не трогаем.
        updatedAt: sql`${tasks.updatedAt}`,
      })
      .where(eq(tasks.id, taskId));
  }

  async create(input: CreateTaskInput): Promise<Task> {
    await this.db.insert(tasks).values({
      id: input.id,
      projectId: input.projectId,
      createdBy: input.createdBy,
      assigneeUserId: input.assigneeUserId,
      description: input.description,
      icon: input.icon ?? null,
      cover: input.cover ?? null,
      coverPosition: input.coverPosition ?? 50,
      status: input.status,
      position: input.position,
      // Не выставляем если undefined — пусть отработает SQL DEFAULT.
      ...(input.ralphMode !== undefined ? { ralphMode: input.ralphMode } : {}),
      ...(input.runMode !== undefined ? { runMode: input.runMode } : {}),
      ...(input.deadline !== undefined ? { deadline: input.deadline } : {}),
      ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
      ...(input.parentTaskId !== undefined ? { parentTaskId: input.parentTaskId } : {}),
      ...(input.milestoneId !== undefined ? { milestoneId: input.milestoneId } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.taskType !== undefined ? { taskType: input.taskType } : {}),
      ...(input.originWorkspaceId ? { originWorkspaceId: input.originWorkspaceId } : {}),
      ...(input.recurrence ? { recurrence: serializeTaskRecurrence(input.recurrence) } : {}),
    });
    const created = await this.getById(input.id);
    if (!created) throw new Error('Failed to read back task after insert');
    await this.history?.record(created, input.actorUserId ?? input.createdBy);
    return created;
  }

  async update(
    taskId: string,
    patch: UpdateTaskPatch,
    actorUserId: string | null = null,
    expected?: { readonly projectId: string; readonly status: TaskStatus },
    workerOrigin = false,
  ): Promise<Task | null> {
    const before = this.history ? await this.getById(taskId) : null;
    const set: Partial<
      Pick<
        TaskRow,
        | 'description'
        | 'assigneeUserId'
        | 'icon'
        | 'cover'
        | 'coverPosition'
        | 'status'
        | 'statusBeforeDone'
        | 'position'
        | 'ralphMode'
        | 'runMode'
        | 'deadline'
        | 'startDate'
        | 'parentTaskId'
        | 'milestoneId'
        | 'priority'
        | 'taskType'
        | 'recurrence'
        | 'autoStartOnUnblock'
        | 'ralphCancelRequestedAt'
        | 'ralphCancelRequestedBy'
      >
    > = {};
    if (patch.assigneeUserId !== undefined) set.assigneeUserId = patch.assigneeUserId;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.icon !== undefined) set.icon = patch.icon;
    if (patch.cover !== undefined) set.cover = patch.cover;
    if (patch.coverPosition !== undefined) set.coverPosition = patch.coverPosition;
    if (patch.status !== undefined) {
      set.status = patch.status;
      // Cancellation belongs to the current run. Requeueing must not leave a
      // stale stop flag that makes the dispatcher skip/cancel the next worker.
      if (patch.status !== 'in_progress' && patch.status !== 'awaiting_clarification') {
        set.ralphCancelRequestedAt = null;
        set.ralphCancelRequestedBy = null;
      }
    }
    if (patch.statusBeforeDone !== undefined) set.statusBeforeDone = patch.statusBeforeDone;
    if (patch.position !== undefined) set.position = patch.position;
    if (patch.ralphMode !== undefined) set.ralphMode = patch.ralphMode;
    if (patch.runMode !== undefined) set.runMode = patch.runMode;
    if (patch.deadline !== undefined) set.deadline = patch.deadline;
    if (patch.startDate !== undefined) set.startDate = patch.startDate;
    if (patch.parentTaskId !== undefined) set.parentTaskId = patch.parentTaskId;
    if (patch.milestoneId !== undefined) set.milestoneId = patch.milestoneId;
    if (patch.priority !== undefined) set.priority = patch.priority;
    if (patch.taskType !== undefined) set.taskType = patch.taskType;
    if (patch.recurrence !== undefined) set.recurrence = serializeTaskRecurrence(patch.recurrence);
    if (patch.autoStartOnUnblock !== undefined) set.autoStartOnUnblock = patch.autoStartOnUnblock;

    if (Object.keys(set).length > 0) {
      const result = await this.db.update(tasks).set(set).where(activeTasks(
        eq(tasks.id, taskId),
        expected && eq(tasks.projectId, expected.projectId),
        expected && eq(tasks.status, expected.status),
      ));
      if (expected && result[0].affectedRows === 0) return null;
    }
    const updated = await this.getById(taskId);
    if (updated && before) await this.history?.record(updated, actorUserId, before, undefined, workerOrigin);
    return updated;
  }

  async claimNextOccurrence(taskId: string, nextTaskId: string): Promise<boolean> {
    // Атомарный захват: из двух параллельных «выполнено» слот достанется ровно одному.
    const result = await this.db
      .update(tasks)
      // Служебная пометка, не правка задачи: updated_at не трогаем (иначе «Изменено» прыгает).
      .set({ recurrenceNextTaskId: nextTaskId, updatedAt: sql`${tasks.updatedAt}` })
      .where(and(eq(tasks.id, taskId), sql`${tasks.recurrenceNextTaskId} IS NULL`));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async replaceNextOccurrence(taskId: string, expected: string, next: string | null): Promise<void> {
    await this.db
      .update(tasks)
      .set({ recurrenceNextTaskId: next, updatedAt: sql`${tasks.updatedAt}` })
      .where(and(eq(tasks.id, taskId), eq(tasks.recurrenceNextTaskId, expected)));
  }

  async softDelete(taskId: string, deletedByUserId: string | null): Promise<boolean> {
    const before = this.history ? await this.getById(taskId) : null;
    // Идемпотентно: повторный клик «Удалить» (двойной клик / ретрай запроса) не должен
    // переписывать deleted_at — иначе окно Undo и порядок в корзине уезжают.
    // Подзадачи НЕ отвязываем (в отличие от физического deleteWithChildren): parent_task_id
    // должен пережить откат, иначе восстановление вернёт задачу с тем же id, но без детей.
    const result = await this.db
      .update(tasks)
      .set({ deletedAt: sql`CURRENT_TIMESTAMP`, deletedBy: deletedByUserId })
      .where(activeTasks(eq(tasks.id, taskId)));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    if (affected > 0 && before) await this.history?.record(before, deletedByUserId, before, ['deleted']);
    return affected > 0;
  }

  async restore(taskId: string, actorUserId: string | null = null): Promise<Task | null> {
    const before = this.history ? await this.getByIdIncludingDeleted(taskId) : null;
    // Снимаем метку и читаем задачу обратно — тот же id, те же комментарии/версии/коммиты.
    await this.db
      .update(tasks)
      .set({ deletedAt: null, deletedBy: null })
      .where(and(eq(tasks.id, taskId), taskDeleted()));
    const restored = await this.getById(taskId);
    if (restored && before?.deletedAt) await this.history?.record(restored, actorUserId, before, ['restored']);
    return restored;
  }

  async delete(taskId: string): Promise<boolean> {
    const result = await this.db.delete(tasks).where(eq(tasks.id, taskId));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async deleteWithChildren(taskId: string): Promise<boolean> {
    let existed = false;
    await this.db.transaction(async (tx) => {
      // Child-таблицы задачи (FK на схеме нет — чистим вручную). Порядок не важен.
      await tx.delete(taskComments).where(eq(taskComments.taskId, taskId));
      await tx.delete(taskAttachments).where(eq(taskAttachments.taskId, taskId));
      await tx.delete(taskCommits).where(eq(taskCommits.taskId, taskId));
      await tx.delete(taskVersions).where(eq(taskVersions.taskId, taskId));
      await tx.delete(taskDelegations).where(eq(taskDelegations.taskId, taskId));
      await tx
        .delete(taskDependencies)
        .where(or(eq(taskDependencies.taskId, taskId), eq(taskDependencies.dependsOnTaskId, taskId)));
      await tx.delete(taskProgressEvents).where(eq(taskProgressEvents.taskId, taskId));
      await tx.delete(liveSessions).where(eq(liveSessions.taskId, taskId));
      await tx.delete(recentTaskViews).where(eq(recentTaskViews.taskId, taskId));
      await tx.delete(telegramTaskMessages).where(eq(telegramTaskMessages.taskId, taskId));
      await tx.delete(emailActionTokens).where(eq(emailActionTokens.taskId, taskId));
      // Подзадачи не удаляем — отвязываем на верхний уровень (db/107).
      await tx.update(tasks).set({ parentTaskId: null }).where(eq(tasks.parentTaskId, taskId));
      const result = await tx.delete(tasks).where(eq(tasks.id, taskId));
      const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
      existed = affected > 0;
    });
    return existed;
  }

  async getPositionBounds(
    projectId: string,
    status: TaskStatus,
  ): Promise<{ min: number; max: number } | null> {
    const rows = await this.db
      .select({ minPos: min(tasks.position), maxPos: max(tasks.position) })
      .from(tasks)
      .where(activeTasks(eq(tasks.projectId, projectId), eq(tasks.status, status)));
    const row = rows[0];
    if (!row || row.minPos === null || row.maxPos === null) return null;
    return { min: Number(row.minPos), max: Number(row.maxPos) };
  }

  async requestRalphCancel(taskId: string, userId: string): Promise<Task | null> {
    const before = this.history ? await this.getById(taskId) : null;
    // Идемпотентно — пишем только если ralph_cancel_requested_at IS NULL.
    // Это гарантирует что повторный POST не «обновляет» timestamp (важно для UI который
    // показывает «N сек назад»).
    await this.db
      .update(tasks)
      .set({
        ralphCancelRequestedAt: sql`CURRENT_TIMESTAMP`,
        ralphCancelRequestedBy: userId,
      })
      .where(activeTasks(
        eq(tasks.id, taskId),
        sql`(${tasks.status} IN ('in_progress', 'awaiting_clarification') OR
          (${tasks.status} <> 'done' AND EXISTS (
            SELECT 1 FROM ${liveSessions} WHERE ${liveSessions.taskId} = ${tasks.id}
              AND ${liveSessions.projectId} = ${tasks.projectId} AND ${liveSessions.status} = 'running'
          )))`,
        sql`${tasks.ralphCancelRequestedAt} IS NULL`,
      ));
    const updated = await this.getById(taskId);
    if (updated && before) await this.history?.record(updated, userId, before);
    return updated;
  }

  async clearRalphCancel(
    taskId: string,
    actorUserId: string | null = null,
  ): Promise<Task | null> {
    const before = this.history ? await this.getById(taskId) : null;
    await this.db
      .update(tasks)
      .set({ ralphCancelRequestedAt: null, ralphCancelRequestedBy: null })
      .where(activeTasks(eq(tasks.id, taskId)));
    const updated = await this.getById(taskId);
    if (updated && before) await this.history?.record(updated, actorUserId, before);
    return updated;
  }

  async countDoneByWorkspaceForAssignee(
    userId: string,
  ): Promise<Array<{ workspaceId: string; count: number }>> {
    const rows = await this.db
      .select({ workspaceId: projects.workspaceId, n: sql<number>`COUNT(*)` })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(activeTasks(eq(tasks.assigneeUserId, userId), eq(tasks.status, 'done')))
      .groupBy(projects.workspaceId);
    return rows.map((r) => ({ workspaceId: r.workspaceId, count: Number(r.n) }));
  }

  async bulkChangeStatus(
    projectIds: readonly string[],
    from: TaskStatus,
    to: TaskStatus,
  ): Promise<number> {
    if (projectIds.length === 0) return 0;
    // Позиции не пересчитываем: внутри целевой колонки порядок задаётся position, и
    // приехавшие задачи встают среди существующих по своим старым значениям. Это может
    // перемешать их с черновиками, но не ломает ни доску, ни drag — а переставить руками
    // дешевле, чем держать здесь ещё одну транзакцию перенумерации.
    const result = await this.db
      .update(tasks)
      .set({
        status: to,
        ...(to !== 'in_progress' && to !== 'awaiting_clarification'
          ? { ralphCancelRequestedAt: null, ralphCancelRequestedBy: null }
          : {}),
      })
      .where(activeTasks(inArray(tasks.projectId, [...projectIds]), eq(tasks.status, from)));
    const affected = (result as unknown as { affectedRows?: number }[])[0]?.affectedRows;
    return typeof affected === 'number' ? affected : 0;
  }

  async rebalanceColumn(
    projectId: string,
    status: TaskStatus,
    taskId: string,
  ): Promise<number | null> {
    const STEP = 1024;
    let resultPos: number | null = null;
    await this.db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(activeTasks(eq(tasks.projectId, projectId), eq(tasks.status, status)))
        .orderBy(asc(tasks.position), asc(tasks.id));
      let pos = STEP;
      for (const r of rows) {
        await tx.update(tasks).set({ position: pos }).where(eq(tasks.id, r.id));
        if (r.id === taskId) resultPos = pos;
        pos += STEP;
      }
    });
    return resultPos;
  }

  async moveToProject(
    taskId: string,
    targetProjectId: string,
    assigneeUserId: string,
    actorUserId: string | null = null,
    originWorkspaceId: string | null = null,
  ): Promise<Task | null> {
    const before = this.history ? await this.getById(taskId) : null;
    // Снимок status_before_done относился к колонкам старого проекта — чистим при переносе.
    // Вместе с задачей АТОМАРНО перевешиваем task-scoped строки с денормализованным
    // project_id (версии, лента прогресса, live-сессии, «Недавнее»): иначе (а) чтение
    // live/версий в новом проекте 404-ит (гейты сверяют session.projectId с URL), (б)
    // участники СТАРОГО проекта продолжают читать историю уехавшей задачи, (в) удаление
    // опустевшего старого проекта (deleteCascade чистит эти таблицы по project_id)
    // молча стирает историю живой задачи.
    await this.db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ projectId: targetProjectId, assigneeUserId, statusBeforeDone: null, originWorkspaceId })
        .where(activeTasks(eq(tasks.id, taskId)));
      await tx
        .update(taskVersions)
        .set({ projectId: targetProjectId })
        .where(eq(taskVersions.taskId, taskId));
      await tx
        .update(taskProgressEvents)
        .set({ projectId: targetProjectId })
        .where(eq(taskProgressEvents.taskId, taskId));
      await tx
        .update(liveSessions)
        .set({ projectId: targetProjectId })
        .where(eq(liveSessions.taskId, taskId));
      await tx
        .update(recentTaskViews)
        .set({ projectId: targetProjectId })
        .where(eq(recentTaskViews.taskId, taskId));
      // Зависимости действуют только в пределах одного проекта — при переносе задачи очищаем рёбра.
      await tx
        .delete(taskDependencies)
        .where(or(eq(taskDependencies.taskId, taskId), eq(taskDependencies.dependsOnTaskId, taskId)));
    });
    const updated = await this.getById(taskId);
    if (updated && before) await this.history?.record(updated, actorUserId, before);
    return updated;
  }
}

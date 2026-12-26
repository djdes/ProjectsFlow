import { and, desc, eq, gt, inArray, isNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { notifications, projectWorkspaceAccess, projects, tasks, workspaceMembers, type NotificationRow } from '../db/schema.js';
import {
  ACTIONABLE_NOTIFICATION_TYPES,
  MINE_NOTIFICATION_TYPES,
  PERSONAL_NOTIFICATION_TYPES,
  TASK_RELATION_NOTIFICATION_TYPES,
  type Notification,
  type NotificationPayload,
} from '../../domain/notifications/Notification.js';
import type {
  CreateNotificationInput,
  NotificationRepository,
} from '../../application/notifications/NotificationRepository.js';

// Invite links travel by email only; rows stored before that still carry the token.
function withoutInviteToken(payload: NotificationPayload): NotificationPayload {
  if (payload.type !== 'workspace_invite' && payload.type !== 'project_invite') return payload;
  const { token: _token, ...rest } = payload as typeof payload & { readonly token?: string };
  return rest;
}

function toNotification(row: NotificationRow): Notification {
  // MariaDB хранит JSON как LONGTEXT → mysql2 возвращает строку, а не объект.
  // drizzle-orm не парсит (нет mapFromDriverValue для json-колонки). Парсим вручную.
  const payload: NotificationPayload =
    typeof row.payload === 'string'
      ? (JSON.parse(row.payload) as NotificationPayload)
      : (row.payload as NotificationPayload);
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    userId: row.userId,
    payload: withoutInviteToken(payload),
    readAt: row.readAt ?? null,
    createdAt: row.createdAt,
  };
}

// Уведомления активного пространства плюс личные — зеркало isVisibleInWorkspace (домен).
function visibleIn(workspaceId: string | undefined): SQL | undefined {
  if (!workspaceId) return undefined;
  return or(
    eq(notifications.workspaceId, workspaceId),
    inArray(notifications.type, [...PERSONAL_NOTIFICATION_TYPES]),
  );
}

const ACTIONABLE = [...ACTIONABLE_NOTIFICATION_TYPES];

// «Для меня»: личные виды всегда, уведомления о задаче — если человек её исполнитель или
// автор (по текущему состоянию задачи; payload хранит только её id).
function mineFor(userId: string): SQL | undefined {
  return or(
    inArray(notifications.type, [...MINE_NOTIFICATION_TYPES]),
    and(
      inArray(notifications.type, [...TASK_RELATION_NOTIFICATION_TYPES]),
      sql`EXISTS (SELECT 1 FROM ${tasks} t
        WHERE t.id = JSON_UNQUOTE(JSON_EXTRACT(${notifications.payload}, '$.taskId'))
          AND (t.assignee_user_id = ${userId} OR t.created_by = ${userId}))`,
    ),
  );
}

export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Database) {}

  private async recipientWorkspace(
    projectId: string,
    homeWorkspaceId: string,
    userId: string,
    originWorkspaceId: string | null,
  ): Promise<string> {
    const linked = await this.db
      .select({ workspaceId: projectWorkspaceAccess.workspaceId })
      .from(projectWorkspaceAccess)
      .where(eq(projectWorkspaceAccess.projectId, projectId));
    if (linked.every((row) => row.workspaceId === homeWorkspaceId)) return homeWorkspaceId;
    const candidates = [...new Set([homeWorkspaceId, ...linked.map((row) => row.workspaceId)])];
    const memberships = await this.db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, userId), inArray(workspaceMembers.workspaceId, candidates)));
    const mine = memberships.map((row) => row.workspaceId);
    if (originWorkspaceId && mine.includes(originWorkspaceId)) return originWorkspaceId;
    if (mine.includes(homeWorkspaceId)) return homeWorkspaceId;
    return mine[0] ?? homeWorkspaceId;
  }

  async create(input: CreateNotificationInput): Promise<Notification> {
    const payload = input.payload;
    let workspaceId: string | null = 'workspaceId' in payload ? payload.workspaceId : null;
    let projectId: string | null = null;
    let originWorkspaceId: string | null = null;
    if ('projectId' in payload) {
      const rows = await this.db.select({ id: projects.workspaceId }).from(projects)
        .where(eq(projects.id, payload.projectId)).limit(1);
      workspaceId = rows[0]?.id ?? null;
      projectId = payload.projectId;
    } else if ('taskId' in payload) {
      const rows = await this.db.select({ id: projects.workspaceId, projectId: projects.id }).from(tasks)
        .innerJoin(projects, eq(projects.id, tasks.projectId))
        .where(eq(tasks.id, payload.taskId)).limit(1);
      workspaceId = rows[0]?.id ?? null;
      projectId = rows[0]?.projectId ?? null;
    }
    if ('taskId' in payload) {
      const rows = await this.db.select({ origin: tasks.originWorkspaceId }).from(tasks)
        .where(eq(tasks.id, payload.taskId)).limit(1);
      originWorkspaceId = rows[0]?.origin ?? null;
    }
    // Общий проект (db/182): гость (не участник основного пространства) видит уведомление в
    // своём пространстве проекта — предпочтительно в пространстве, где создана задача.
    if (workspaceId && projectId) {
      workspaceId = await this.recipientWorkspace(projectId, workspaceId, input.userId, originWorkspaceId);
    }
    await this.db.insert(notifications).values({
      id: input.id,
      workspaceId,
      userId: input.userId,
      type: input.payload.type,
      payload: input.payload,
    });
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, input.id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new Error('Failed to read back notification after insert');
    return toNotification(row);
  }

  async listByUser(
    userId: string,
    opts: {
      limit: number;
      unreadOnly: boolean;
      before?: Date;
      workspaceId?: string;
      actionableOnly?: boolean;
      mineOnly?: boolean;
    },
  ): Promise<Notification[]> {
    const conds = [eq(notifications.userId, userId)];
    const scope = visibleIn(opts.workspaceId);
    if (scope) conds.push(scope);
    if (opts.actionableOnly) conds.push(inArray(notifications.type, ACTIONABLE));
    if (opts.mineOnly) conds.push(mineFor(userId)!);
    if (opts.unreadOnly) conds.push(isNull(notifications.readAt));
    if (opts.before) conds.push(lt(notifications.createdAt, opts.before));
    const rows = await this.db
      .select()
      .from(notifications)
      .where(and(...conds))
      .orderBy(desc(notifications.createdAt))
      .limit(opts.limit);
    return rows.map(toNotification);
  }

  async countUnread(userId: string, workspaceId?: string, opts?: { since?: Date; mineOnly?: boolean }): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), visibleIn(workspaceId),
        opts?.since ? or(gt(notifications.createdAt, opts.since), inArray(notifications.type, ACTIONABLE)) : undefined,
        opts?.mineOnly ? mineFor(userId) : undefined));
    return Number(rows[0]?.count ?? 0);
  }

  async countUnreadMineByWorkspace(userId: string): Promise<ReadonlyMap<string, number>> {
    const rows = await this.db
      .select({ workspaceId: notifications.workspaceId, count: sql<number>`COUNT(*)` })
      .from(notifications)
      .innerJoin(
        workspaceMembers,
        and(eq(workspaceMembers.workspaceId, notifications.workspaceId), eq(workspaceMembers.userId, userId)),
      )
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt),
        notInArray(notifications.type, [...PERSONAL_NOTIFICATION_TYPES]), mineFor(userId)))
      .groupBy(notifications.workspaceId);
    const counts = new Map<string, number>();
    for (const r of rows) if (r.workspaceId) counts.set(r.workspaceId, Number(r.count));
    return counts;
  }

  async countActionableUnread(userId: string, workspaceId?: string): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          visibleIn(workspaceId),
          isNull(notifications.readAt),
          inArray(notifications.type, ACTIONABLE),
        ),
      );
    return Number(rows[0]?.count ?? 0);
  }

  async markRead(id: string, userId: string, readAt: Date, workspaceId?: string): Promise<boolean> {
    const result = await this.db
      .update(notifications)
      .set({ readAt })
      .where(
        and(eq(notifications.id, id), eq(notifications.userId, userId), isNull(notifications.readAt),
          visibleIn(workspaceId)),
      );
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async markAllRead(userId: string, readAt: Date, workspaceId?: string): Promise<number> {
    const result = await this.db
      .update(notifications)
      .set({ readAt })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), visibleIn(workspaceId),
        notInArray(notifications.type, ACTIONABLE)));
    return (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
  }
}

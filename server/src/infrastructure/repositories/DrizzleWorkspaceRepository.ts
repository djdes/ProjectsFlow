import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  activityEvents,
  projects,
  users,
  workspaces,
  workspaceMembers,
  type WorkspaceRow, workspaceMemberRemovals } from '../db/schema.js';
import { isWorkspaceCommitSyncMode, type Workspace } from '../../domain/workspace/Workspace.js';
import type {
  WorkspaceMember,
  WorkspaceRole,
} from '../../domain/workspace/WorkspaceMember.js';
import type {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  WorkspaceListItem,
  WorkspaceRepository,
} from '../../application/workspace/WorkspaceRepository.js';
import { memoKey, type RequestMemo } from '../request/RequestMemo.js';

function toWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? null,
    kind: row.kind,
    requireTaskApproval: Boolean(row.requireTaskApproval),
    workerEnabled: Boolean(row.workerEnabled),
    // VARCHAR в БД: неизвестное значение (ручной UPDATE, откат релиза) читаем как
    // историческое поведение 'propose', а не протаскиваем мусор в домен.
    commitSyncMode: isWorkspaceCommitSyncMode(row.commitSyncMode) ? row.commitSyncMode : 'propose',
    ownerUserId: row.ownerUserId,
    createdAt: row.createdAt,
  };
}

// MySQL ER_DUP_ENTRY = 1062 — addMember идемпотентен, дубликат глотаем.
function isDuplicateKey(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: string }).code;
  const errno = (err as { errno?: number }).errno;
  return code === 'ER_DUP_ENTRY' || errno === 1062;
}

export class DrizzleWorkspaceRepository implements WorkspaceRepository {
  constructor(
    private readonly db: Database,
    private readonly memo?: Pick<RequestMemo, 'memoize' | 'seed'>,
  ) {}

  private remember<T>(key: string, load: () => Promise<T>): Promise<T> {
    return this.memo ? this.memo.memoize(key, load) : load();
  }

  async listForUser(userId: string): Promise<WorkspaceListItem[]> {
    // Показываем: свой дефолт-хаб + командные (свои и куда позвали). СКРЫВАЕМ чужие дефолт-хабы
    // (kind='default' && owner<>me) — иначе у фрилансера светилось бы «пространство заказчика».
    // Свой дефолт идёт первым (kind='default' < 'team' в сортировке), затем командные по дате.
    const rows = await this.db
      .select({
        workspace: workspaces,
        role: workspaceMembers.role,
        // Точный счётчик: проекты, где юзер — участник (как в ListProjects, без inbox).
        // Дефолт-хаб агрегирует ВСЕ его проекты (любое пространство); команда — только
        // проекты этого пространства. Иначе счётчик врал (считал по workspace_id всех).
        projectCount: sql<number>`(
          SELECT COUNT(*) FROM workspace_members wm_projects
          JOIN projects p ON p.workspace_id = wm_projects.workspace_id
          WHERE wm_projects.user_id = ${userId}
            AND p.is_inbox = FALSE
            AND (wm_projects.role IN ('owner', 'lead') OR NOT EXISTS (
              SELECT 1 FROM workspace_project_exclusions x
              WHERE x.workspace_id = p.workspace_id AND x.project_id = p.id AND x.user_id = ${userId}
            ))
            AND p.workspace_id = ${workspaces.id}
        )`,
        // Сколько всего участников в пространстве.
        memberCount: sql<number>`(SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = ${workspaces.id})`,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(
        and(
          eq(workspaceMembers.userId, userId),
        ),
      )
      .orderBy(asc(workspaces.kind), asc(workspaces.createdAt));
    return rows.map((r) => ({
      ...toWorkspace(r.workspace),
      role: r.role,
      projectCount: Number(r.projectCount),
      memberCount: Number(r.memberCount),
    }));
  }

  async findDefaultForOwner(ownerUserId: string): Promise<string | null> {
    const rows = await this.db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(and(eq(workspaces.ownerUserId, ownerUserId), eq(workspaces.kind, 'default')))
      .limit(1);
    return rows[0]?.id ?? null;
  }

  async getById(id: string): Promise<Workspace | null> {
    return this.remember(memoKey('workspace.getById', id), async () => {
      const rows = await this.db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
      const row = rows[0];
      return row ? toWorkspace(row) : null;
    });
  }

  async createWithOwnerMembership(input: CreateWorkspaceInput): Promise<Workspace> {
    await this.db.transaction(async (tx) => {
      await tx.insert(workspaces).values({
        id: input.id,
        name: input.name,
        icon: input.icon,
        kind: input.kind ?? 'team',
        ownerUserId: input.ownerUserId,
      });
      await tx.insert(workspaceMembers).values({
        workspaceId: input.id,
        userId: input.ownerUserId,
        role: 'owner',
      });
    });
    const rows = await this.db.select().from(workspaces).where(eq(workspaces.id, input.id)).limit(1);
    if (!rows[0]) throw new Error('Failed to read back workspace after insert');
    return toWorkspace(rows[0]);
  }

  async update(id: string, patch: UpdateWorkspaceInput): Promise<Workspace | null> {
    const set: Partial<WorkspaceRow> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.icon !== undefined) set.icon = patch.icon;
    if (patch.requireTaskApproval !== undefined) {
      set.requireTaskApproval = patch.requireTaskApproval;
    }
    if (patch.workerEnabled !== undefined) {
      set.workerEnabled = patch.workerEnabled;
    }
    if (patch.commitSyncMode !== undefined) {
      set.commitSyncMode = patch.commitSyncMode;
    }
    if (Object.keys(set).length > 0) {
      await this.db.update(workspaces).set(set).where(eq(workspaces.id, id));
    }
    return this.getById(id);
  }

  async delete(id: string): Promise<void> {
    // workspace_members чистится ON DELETE CASCADE; users.current_workspace_id → NULL.
    await this.db.delete(workspaces).where(eq(workspaces.id, id));
  }

  async countForUser(userId: string): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId));
    return Number(rows[0]?.count ?? 0);
  }

  async projectCount(workspaceId: string): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(projects)
      .where(eq(projects.workspaceId, workspaceId));
    return Number(rows[0]?.count ?? 0);
  }

  async getMembership(workspaceId: string, userId: string): Promise<WorkspaceMember | null> {
    return this.remember(memoKey('workspace.getMembership', workspaceId, userId), async () => {
      const rows = await this.db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
        .limit(1);
      const row = rows[0];
      return row ? { workspaceId: row.workspaceId, userId: row.userId, role: row.role } : null;
    });
  }

  async getMemberWorkspace(
    workspaceId: string,
    userId: string,
  ): Promise<{ readonly member: WorkspaceMember; readonly workspace: Workspace } | null> {
    const rows = await this.db
      .select({ member: workspaceMembers, workspace: workspaces })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      this.memo?.seed(memoKey('workspace.getMembership', workspaceId, userId), null);
      return null;
    }
    const member: WorkspaceMember = {
      workspaceId: row.member.workspaceId,
      userId: row.member.userId,
      role: row.member.role,
    };
    const workspace = toWorkspace(row.workspace);
    this.memo?.seed(memoKey('workspace.getMembership', workspaceId, userId), member);
    this.memo?.seed(memoKey('workspace.getById', workspaceId), workspace);
    return { member, workspace };
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const rows = await this.db
      .select({ member: workspaceMembers, user: users })
      .from(workspaceMembers)
      .innerJoin(users, eq(users.id, workspaceMembers.userId))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(workspaceMembers.createdAt));
    return rows.map((r) => ({
      workspaceId: r.member.workspaceId,
      userId: r.member.userId,
      role: r.member.role,
      displayName: r.user.displayName,
      email: r.user.email,
      avatarUrl: r.user.avatarUrl ?? null,
    }));
  }

  async countOwners(workspaceId: string): Promise<number> {
    const rows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'owner')));
    return Number(rows[0]?.count ?? 0);
  }

  async addMember(workspaceId: string, userId: string, role: WorkspaceRole): Promise<void> {
    try {
      await this.db.insert(workspaceMembers).values({ workspaceId, userId, role });
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      // уже участник — идемпотентно пропускаем
    }
    // Вернули в пространство осознанно — отметка «удалён» больше не действует (db/181).
    await this.db
      .delete(workspaceMemberRemovals)
      .where(and(eq(workspaceMemberRemovals.workspaceId, workspaceId), eq(workspaceMemberRemovals.userId, userId)));
  }

  // Удалял ли руководитель этого человека из пространства (db/181): такой участник не
  // возвращается сам через рабочую Telegram-группу.
  async wasRemoved(workspaceId: string, userId: string): Promise<boolean> {
    const rows = await this.db
      .select({ userId: workspaceMemberRemovals.userId })
      .from(workspaceMemberRemovals)
      .where(and(eq(workspaceMemberRemovals.workspaceId, workspaceId), eq(workspaceMemberRemovals.userId, userId)))
      .limit(1);
    return rows.length > 0;
  }

  async setMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): Promise<void> {
    await this.db
      .update(workspaceMembers)
      .set({ role })
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
  }

  async removeMember(workspaceId: string, userId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)));
      await tx
        .insert(workspaceMemberRemovals)
        .values({ workspaceId, userId })
        .onDuplicateKeyUpdate({ set: { removedAt: sql`CURRENT_TIMESTAMP` } });
    });
  }

  async setCurrentWorkspace(userId: string, workspaceId: string): Promise<void> {
    await this.db.update(users).set({ currentWorkspaceId: workspaceId }).where(eq(users.id, userId));
  }

  async getCurrentWorkspaceId(userId: string): Promise<string | null> {
    return this.remember(memoKey('workspace.currentId', userId), async () => {
      const rows = await this.db
        .select({ current: users.currentWorkspaceId })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return rows[0]?.current ?? null;
    });
  }

  async findAnotherForUser(userId: string, excludeId: string): Promise<string | null> {
    const rows = await this.db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, userId), ne(workspaceMembers.workspaceId, excludeId)))
      .limit(1);
    return rows[0]?.workspaceId ?? null;
  }

  async findSoleTeamWorkspaceForUser(userId: string): Promise<string | null> {
    // Тянем до 2 строк — если их 2+, значит не «ровно одно», не угадываем (null).
    const rows = await this.db
      .select({ workspaceId: workspaces.id })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaces.kind, 'team')))
      .limit(2);
    return rows.length === 1 ? (rows[0]?.workspaceId ?? null) : null;
  }

  async absorbDefaultHubInto(userId: string, targetWorkspaceId: string): Promise<boolean> {
    // Гейты — до открытия транзакции (зеркало ручного мёржа ядра-5, уже проверенного на проде).
    const hubId = await this.findDefaultForOwner(userId);
    if (!hubId) return false;
    const target = await this.getById(targetWorkspaceId);
    if (!target || target.kind !== 'team') return false;
    // Safety: НЕ-inbox проекты в хабе — юзер успел что-то создать соло. Не сливаем молча,
    // иначе его приватные проекты стали бы видны всей команде.
    const nonInboxRows = await this.db
      .select({ count: sql<number>`COUNT(*)` })
      .from(projects)
      .where(and(eq(projects.workspaceId, hubId), eq(projects.isInbox, false)));
    if (Number(nonInboxRows[0]?.count ?? 0) > 0) return false;

    await this.db.transaction(async (tx) => {
      // Перенос «Входящих»: имя переписываем на collision-safe (uq(workspace_id,name)) —
      // юзеру оно не видно, лейбл «Входящие» захардкожен в UI.
      await tx
        .update(projects)
        .set({
          workspaceId: targetWorkspaceId,
          name: sql`CONCAT('inbox:', ${projects.ownerId})`,
        })
        .where(and(eq(projects.workspaceId, hubId), eq(projects.isInbox, true)));
      // Сохраняем историю ленты активности — переносим ДО удаления хаба (иначе CASCADE её сотрёт).
      await tx
        .update(activityEvents)
        .set({ workspaceId: targetWorkspaceId })
        .where(eq(activityEvents.workspaceId, hubId));
      // Если хаб был активным пространством юзера — переставляем current на target ДО удаления
      // хаба. FK users.current_workspace_id = ON DELETE SET NULL: если удалить первым, current
      // обнулится (а не переедет на target) и юзер попадёт в случайное пространство. Читаем
      // внутри транзакции, чтобы не разъехаться с конкурентным вызовом.
      const currentRows = await tx
        .select({ current: users.currentWorkspaceId })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (currentRows[0]?.current === hubId) {
        await tx.update(users).set({ currentWorkspaceId: targetWorkspaceId }).where(eq(users.id, userId));
      }
      // Удаляем хаб ПОСЛЕДНИМ: projects/activity перенесены, current переставлен.
      // cascade чистит workspace_members/chat/chat_reads/invites хаба.
      await tx.delete(workspaces).where(eq(workspaces.id, hubId));
    });
    return true;
  }
}

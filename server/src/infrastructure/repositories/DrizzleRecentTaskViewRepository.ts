import { and, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { projects, recentTaskViews, tasks } from '../db/schema.js';
import type { RecentTaskView } from '../../domain/task/RecentTaskView.js';
import type { TaskStatus } from '../../domain/task/Task.js';
import type { RecentTaskViewRepository } from '../../application/task/RecentTaskViewRepository.js';
// Access-check — через единое пространство (workspace_members, is_inbox→owner), НЕ
// project_members (#блокер5, отчёт fix-blockers-report.md) — переиспользуем
// ProjectMemberRepository (эталон DrizzleProjectMemberRepository).
import type { ProjectMemberRepository } from '../../application/project/ProjectMemberRepository.js';
import { activeTasks } from './taskSoftDelete.js';

// Описание задачи отдельного title-поля не имеет — берём первые N символов.
const EXCERPT_MAX = 80;

function toExcerpt(description: string | null): string {
  const text = (description ?? '').trim();
  if (text.length <= EXCERPT_MAX) return text;
  return `${text.slice(0, EXCERPT_MAX).trimEnd()}…`;
}

export class DrizzleRecentTaskViewRepository implements RecentTaskViewRepository {
  constructor(
    private readonly db: Database,
    private readonly projectMembers: ProjectMemberRepository,
  ) {}

  async recordView(userId: string, taskId: string): Promise<void> {
    // Access-чек: задача существует И юзер — участник её проекта через единое пространство
    // (findForProject: workspace_members + is_inbox→owner). Иначе тихо выходим (не создаём
    // запись для недоступной/чужой задачи). #блокер5: раньше гейтилось project_members —
    // ws-участник без ленивой строки тихо терял запись просмотра.
    const taskRows = await this.db
      .select({
        projectId: tasks.projectId,
        createdBy: tasks.createdBy,
        assigneeUserId: tasks.assigneeUserId,
        originWorkspaceId: tasks.originWorkspaceId,
      })
      .from(tasks)
      .where(activeTasks(eq(tasks.id, taskId)))
      .limit(1);
    const row = taskRows[0];
    const projectId = row?.projectId;
    if (!row || !projectId) return;

    const membership = await this.projectMembers.findForProject(projectId, userId);
    if (!membership) return;
    // Общий проект (db/182): скрытую правилами задачу в «Недавние» не записываем.
    const visible = this.projectMembers.canSeeTask
      ? await this.projectMembers.canSeeTask(userId, {
          projectId,
          createdBy: row.createdBy ?? null,
          assignee: { userId: row.assigneeUserId },
          originWorkspaceId: row.originWorkspaceId ?? null,
        })
      : true;
    if (!visible) return;

    // Апсерт: одна строка на (user, task), повторное открытие бампит viewed_at.
    // CURRENT_TIMESTAMP (не VALUES(...)) — MariaDB-совместимо, без alias-синтаксиса.
    await this.db
      .insert(recentTaskViews)
      .values({ userId, taskId, projectId })
      .onDuplicateKeyUpdate({ set: { viewedAt: sql`CURRENT_TIMESTAMP` } });
  }

  async listUnreadAssignedTaskIds(userId: string, since: Date, workspaceId: string): Promise<string[]> {
    // LEFT JOIN + IS NULL: «моя задача, для которой строки просмотра нет». Индексы
    // idx_tasks_assignee_deleted и PK (user_id, task_id) закрывают оба условия.
    const rows = await this.db
      .select({ id: tasks.id })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(
        recentTaskViews,
        and(eq(recentTaskViews.taskId, tasks.id), eq(recentTaskViews.userId, userId)),
      )
      .where(
        activeTasks(
          eq(tasks.assigneeUserId, userId),
          eq(projects.workspaceId, workspaceId),
          gte(tasks.createdAt, since),
          ne(tasks.status, 'done'),
          isNull(recentTaskViews.taskId),
        ),
      );
    return rows.map((r) => r.id);
  }

  async listRecent(
    userId: string,
    limit: number,
    workspaceId?: string,
  ): Promise<RecentTaskView[]> {
    // Гейт доступа — через единое пространство (workspace_members, is_inbox→owner), НЕ
    // project_members (#блокер5: «Недавно просмотренные» были мертвы для ws-участника без
    // ленивой строки). workspaceId задан ⇒ срез по активному team-пространству.
    const accessibleIds = workspaceId
      ? this.projectMembers.listAccessibleProjectIdsInWorkspace
        ? await this.projectMembers.listAccessibleProjectIdsInWorkspace(userId, workspaceId)
        : (await this.projectMembers.listProjectsForUserInWorkspace(userId, workspaceId)).map((p) => p.id)
      : this.projectMembers.listAccessibleProjectIds
        ? await this.projectMembers.listAccessibleProjectIds(userId)
        : (await this.projectMembers.listProjectsForUser(userId)).map((p) => p.id);
    if (accessibleIds.length === 0) return [];

    const rows = await this.db
      .select({
        taskId: recentTaskViews.taskId,
        projectId: projects.id,
        projectName: projects.name,
        projectIcon: projects.icon,
        projectIsInbox: projects.isInbox,
        description: tasks.description,
        status: tasks.status,
        viewedAt: recentTaskViews.viewedAt,
      })
      .from(recentTaskViews)
      .innerJoin(tasks, eq(tasks.id, recentTaskViews.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(
        activeTasks(eq(recentTaskViews.userId, userId), inArray(projects.id, accessibleIds)),
      )
      .orderBy(desc(recentTaskViews.viewedAt))
      .limit(limit);

    return rows.map((r) => ({
      taskId: r.taskId,
      projectId: r.projectId,
      projectName: r.projectName,
      projectIcon: r.projectIcon ?? null,
      projectIsInbox: r.projectIsInbox,
      taskExcerpt: toExcerpt(r.description),
      status: r.status as TaskStatus,
      viewedAt: r.viewedAt,
    }));
  }
}

import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  kbDocuments,
  projectEmployeeAssignments,
  projectExpenses,
  projectGitTokenAccessLog,
  projectGitTokenDelegations,
  projectIncomes,
  projectInvites,
  projectJoinRequests,
  projectMembers,
  projectWorkspaceAccess,
  projects,
  secrets,
  taskAttachments,
  taskComments,
  taskCommits,
  tasks,
  // B3: project-scoped таблицы, ранее НЕ входившие в deleteCascade → сироты при удалении.
  taskDelegations,
  taskVersions,
  taskProgressEvents,
  liveSessions,
  siteArtifacts,
  activityEvents,
  projectViews,
  recentTaskViews,
  projectServers,
  serverSnapshots,
  serverAlerts,
  serverAlertRules,
  incidentTaskLinks,
  projectIncidentPolicies,
  commitSyncJobs,
  aiPromptJobs,
  monitoringAnalysisJobs,
  projectAutomation,
  projectAutomationCriteria,
  projectDigestSettings,
  syncWorkspaces,
  telegramTaskDrafts,
  telegramTaskMessages,
  emailActionTokens,
  appDashboardSettings,
  type ProjectRow,
} from '../db/schema.js';
import {
  DEFAULT_PUBLIC_APPEARANCE,
  type Project,
  type ProjectStatus,
  type PublicAppearance,
} from '../../domain/project/Project.js';
import { ProjectNameAlreadyExistsError } from '../../domain/project/errors.js';
import type {
  CreateProjectInput,
  ProjectRepository,
  UpdateProjectInput,
} from '../../application/project/ProjectRepository.js';
import type { KanbanBoardSettings } from '../../domain/kanban/KanbanSettings.js';
import { parseJsonCol } from './jsonCol.js';

function toProject(row: ProjectRow): Project {
  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    icon: row.icon ?? null,
    status: row.status as ProjectStatus,
    gitRepoUrl: row.gitRepoUrl ?? null,
    kbRepoFullName: row.kbRepoFullName ?? null,
    workspaceId: row.workspaceId,
    isInbox: row.isInbox,
    kbKind: row.kbKind,
    financeVisibility: row.financeVisibility,
    dispatcherUserId: row.dispatcherUserId ?? null,
    multiTaskWorker: row.multiTaskWorker,
    description: row.description ?? null,
    aliases: parseAliases(row.aliases),
    shortDescription: row.shortDescription ?? null,
    groupFullRunDefault: row.groupFullRunDefault ?? false,
    coverUrl: row.coverUrl ?? null,
    coverPosition: row.coverPosition,
    publicSlug: row.publicSlug ?? null,
    isPublic: row.isPublic,
    publicIndexing: row.publicIndexing,
    publicAppearance: {
      ...DEFAULT_PUBLIC_APPEARANCE,
      ...parseJsonCol<Partial<PublicAppearance>>(row.publicAppearance, {}),
    },
    appRepoFullName: row.appRepoFullName ?? null,
    siteSlug: row.siteSlug ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// MySQL ER_DUP_ENTRY = 1062
function isDuplicateKey(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: string }).code;
  const errno = (err as { errno?: number }).errno;
  return code === 'ER_DUP_ENTRY' || errno === 1062;
}

export class DrizzleProjectRepository implements ProjectRepository {
  constructor(private readonly db: Database) {}

  async getById(id: string): Promise<Project | null> {
    const rows = await this.db.select().from(projects).where(eq(projects.id, id)).limit(1);
    const row = rows[0];
    return row ? toProject(row) : null;
  }

  async findInboxByOwner(ownerId: string, workspaceId: string): Promise<Project | null> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(and(eq(projects.ownerId, ownerId), eq(projects.workspaceId, workspaceId), eq(projects.isInbox, true)))
      .limit(1);
    const row = rows[0];
    return row ? toProject(row) : null;
  }

  async listProjectNamesInWorkspace(workspaceId: string): Promise<string[]> {
    const rows = await this.db
      .select({ name: projects.name })
      .from(projects)
      .where(eq(projects.workspaceId, workspaceId));
    return rows.map((r) => r.name);
  }

  async listInboxesByOwners(ownerIds: readonly string[], workspaceId: string): Promise<Project[]> {
    if (ownerIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(projects)
      .where(and(inArray(projects.ownerId, [...ownerIds]), eq(projects.workspaceId, workspaceId), eq(projects.isInbox, true)));
    return rows.map(toProject);
  }

  async create(input: CreateProjectInput): Promise<Project> {
    try {
      await this.db.insert(projects).values({
        id: input.id,
        workspaceId: input.workspaceId,
        ownerId: input.ownerId,
        name: input.name,
        status: 'active',
        gitRepoUrl: null,
        isInbox: input.isInbox ?? false,
        siteSlug: input.siteSlug ?? null,
      });
    } catch (err) {
      if (isDuplicateKey(err)) throw new ProjectNameAlreadyExistsError(input.name);
      throw err;
    }
    const rows = await this.db.select().from(projects).where(eq(projects.id, input.id)).limit(1);
    const row = rows[0];
    if (!row) throw new Error('Failed to read back project after insert');
    return toProject(row);
  }

  async createWithOwnerMembership(input: CreateProjectInput): Promise<Project> {
    // Одна транзакция: project + owner-membership. Без TX был баг — если
    // member.add падал после repo.create, проект оставался orphan'ом (никакой
    // requireProjectAccess не пропустил бы даже создателя).
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(projects).values({
          id: input.id,
          workspaceId: input.workspaceId,
          ownerId: input.ownerId,
          name: input.name,
          status: 'active',
          gitRepoUrl: null,
          isInbox: input.isInbox ?? false,
          siteSlug: input.siteSlug ?? null,
        });
        await tx.insert(projectMembers).values({
          projectId: input.id,
          userId: input.ownerId,
          role: 'owner',
        });
      });
    } catch (err) {
      if (isDuplicateKey(err)) throw new ProjectNameAlreadyExistsError(input.name);
      throw err;
    }
    const rows = await this.db.select().from(projects).where(eq(projects.id, input.id)).limit(1);
    const row = rows[0];
    if (!row) throw new Error('Failed to read back project after insert');
    return toProject(row);
  }

  async update(id: string, patch: UpdateProjectInput): Promise<Project | null> {
    // Собираем set-объект только из реально переданных полей.
    // undefined = поле не указано клиентом (не трогаем), null = очистить.
    const set: Partial<Pick<ProjectRow, 'name' | 'icon' | 'gitRepoUrl' | 'kbRepoFullName' | 'kbKind' | 'financeVisibility' | 'dispatcherUserId' | 'multiTaskWorker' | 'status' | 'description' | 'coverUrl' | 'coverPosition' | 'appRepoFullName' | 'publicAppearance' | 'aliases' | 'shortDescription' | 'groupFullRunDefault'>> = {};
    if (patch.name !== undefined) set.name = patch.name;
    if (patch.icon !== undefined) set.icon = patch.icon;
    if (patch.gitRepoUrl !== undefined) set.gitRepoUrl = patch.gitRepoUrl;
    if (patch.kbRepoFullName !== undefined) set.kbRepoFullName = patch.kbRepoFullName;
    if (patch.kbKind !== undefined) set.kbKind = patch.kbKind;
    if (patch.financeVisibility !== undefined) set.financeVisibility = patch.financeVisibility;
    if (patch.dispatcherUserId !== undefined) set.dispatcherUserId = patch.dispatcherUserId;
    if (patch.multiTaskWorker !== undefined) set.multiTaskWorker = patch.multiTaskWorker;
    if (patch.status !== undefined) set.status = patch.status;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.coverUrl !== undefined) set.coverUrl = patch.coverUrl;
    if (patch.coverPosition !== undefined) set.coverPosition = patch.coverPosition;
    if (patch.appRepoFullName !== undefined) set.appRepoFullName = patch.appRepoFullName;
    if (patch.publicAppearance !== undefined) set.publicAppearance = patch.publicAppearance;
    if (patch.aliases !== undefined) set.aliases = patch.aliases.length > 0 ? [...patch.aliases] : null;
    if (patch.shortDescription !== undefined) set.shortDescription = patch.shortDescription;
    if (patch.groupFullRunDefault !== undefined) set.groupFullRunDefault = patch.groupFullRunDefault;

    if (Object.keys(set).length > 0) {
      try {
        await this.db.update(projects).set(set).where(eq(projects.id, id));
      } catch (err) {
        if (isDuplicateKey(err)) throw new ProjectNameAlreadyExistsError(patch.name ?? '');
        throw err;
      }
    }

    return this.getById(id);
  }

  async getBySlug(slug: string): Promise<Project | null> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(eq(projects.publicSlug, slug))
      .limit(1);
    const row = rows[0];
    return row ? toProject(row) : null;
  }

  async listPublished(): Promise<Project[]> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(eq(projects.isPublic, true));
    return rows.map(toProject);
  }

  async findBySiteSlug(slug: string): Promise<Project | null> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(eq(projects.siteSlug, slug))
      .limit(1);
    const row = rows[0];
    return row ? toProject(row) : null;
  }

  async publish(id: string, slug: string): Promise<'ok' | 'slug_taken'> {
    try {
      await this.db
        .update(projects)
        .set({
          publicSlug: slug,
          isPublic: true,
          // published_at ставим только при первой публикации; COALESCE сохраняет старую дату.
          publishedAt: sql`COALESCE(${projects.publishedAt}, NOW())`,
        })
        .where(eq(projects.id, id));
    } catch (err) {
      // UNIQUE(public_slug) конфликт с другим проектом → пусть use-case перегенерирует slug.
      if (isDuplicateKey(err)) return 'slug_taken';
      throw err;
    }
    return 'ok';
  }

  async unpublish(id: string): Promise<void> {
    await this.db.update(projects).set({ isPublic: false }).where(eq(projects.id, id));
  }

  async setPublicIndexing(id: string, on: boolean): Promise<void> {
    await this.db.update(projects).set({ publicIndexing: on }).where(eq(projects.id, id));
  }

  async setWorkspace(projectId: string, workspaceId: string): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ workspaceId: projects.workspaceId })
          .from(projects)
          .where(eq(projects.id, projectId))
          .for('update');
        if (!row) return;
        await tx.update(projects).set({ workspaceId }).where(eq(projects.id, projectId));
        // Общий проект (db/182): ни старое, ни новое основное пространство больше не
        // подключения — участники старого теряют доступ (перенос меняет аудиторию), а строка
        // нового не должна переопределять правило основного. Задачи обоих пространств
        // становятся задачами основного; updated_at задач не трогаем.
        const homes = [...new Set([row.workspaceId, workspaceId])];
        await tx
          .delete(projectWorkspaceAccess)
          .where(and(eq(projectWorkspaceAccess.projectId, projectId), inArray(projectWorkspaceAccess.workspaceId, homes)));
        await tx
          .update(tasks)
          .set({ originWorkspaceId: null, updatedAt: sql`${tasks.updatedAt}` })
          .where(and(eq(tasks.projectId, projectId), inArray(tasks.originWorkspaceId, homes)));
      });
    } catch (err) {
      // Конфликт имени в целевом пространстве (uq_projects_workspace_name).
      if (isDuplicateKey(err)) throw new ProjectNameAlreadyExistsError('');
      throw err;
    }
  }

  async isInWorkspace(projectId: string, workspaceId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, projectId),
          or(
            eq(projects.workspaceId, workspaceId),
            sql`${projects.id} IN (SELECT a.project_id FROM project_workspace_access a WHERE a.workspace_id = ${workspaceId})`,
          ),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async getWorkspaceId(projectId: string): Promise<string | null> {
    const rows = await this.db
      .select({ workspaceId: projects.workspaceId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    return rows[0]?.workspaceId ?? null;
  }

  async listByWorkspace(workspaceId: string): Promise<Array<{ id: string; name: string; icon: string | null }>> {
    const rows = await this.db
      .select({ id: projects.id, name: projects.name, icon: projects.icon })
      .from(projects)
      .where(and(eq(projects.workspaceId, workspaceId), eq(projects.isInbox, false)))
      .orderBy(projects.createdAt);
    return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon ?? null }));
  }

  async listLinkedToWorkspace(workspaceId: string): Promise<Array<{ id: string; name: string; icon: string | null }>> {
    const rows = await this.db
      .select({ id: projects.id, name: projects.name, icon: projects.icon })
      .from(projects)
      .where(
        and(
          eq(projects.isInbox, false),
          sql`${projects.workspaceId} <> ${workspaceId}`,
          sql`${projects.id} IN (SELECT a.project_id FROM project_workspace_access a WHERE a.workspace_id = ${workspaceId})`,
        ),
      )
      .orderBy(projects.createdAt);
    return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon ?? null }));
  }

  async listAllByWorkspace(
    workspaceId: string,
  ): Promise<Array<{ id: string; name: string; icon: string | null }>> {
    const rows = await this.db
      .select({
        id: projects.id,
        name: projects.name,
        icon: projects.icon,
        isInbox: projects.isInbox,
      })
      .from(projects)
      .where(eq(projects.workspaceId, workspaceId))
      .orderBy(projects.createdAt);
    return rows.map((r) => ({
      id: r.id,
      name: r.isInbox ? 'Входящие' : r.name,
      icon: r.icon ?? null,
    }));
  }

  async listWithGitRepo(): Promise<Project[]> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(isNotNull(projects.gitRepoUrl));
    return rows.map(toProject);
  }

  async listDispatchedByUser(userId: string): Promise<Project[]> {
    const rows = await this.db
      .select()
      .from(projects)
      .where(eq(projects.dispatcherUserId, userId));
    return rows.map(toProject);
  }

  async clearDispatcherForUser(userId: string): Promise<number> {
    const result = await this.db
      .update(projects)
      .set({ dispatcherUserId: null })
      .where(eq(projects.dispatcherUserId, userId));
    return (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
  }

  async getKanbanSettings(projectId: string): Promise<KanbanBoardSettings | null> {
    const rows = await this.db
      .select({ settings: projects.kanbanSettings })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    return parseJsonCol<KanbanBoardSettings | null>(rows[0]?.settings, null);
  }

  async setKanbanSettings(projectId: string, settings: KanbanBoardSettings): Promise<void> {
    // Полная замена JSON-блоба — клиент присылает уже смерженную карту.
    await this.db
      .update(projects)
      .set({ kanbanSettings: settings })
      .where(eq(projects.id, projectId));
  }

  async deleteCascade(projectId: string): Promise<void> {
    // Одна транзакция: или всё, или ничего. FK ON DELETE CASCADE на схеме нет
    // (см. db/*.sql) — вручную чистим в порядке children → parent.
    await this.db.transaction((tx) => deleteProjectRows(tx, projectId));
  }
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

// Removes a project with all child rows inside the caller transaction. Shared with the admin
// account deletion, which drops personal projects in the same transaction as the account.
export async function deleteProjectRows(tx: Transaction, projectId: string): Promise<void> {
  // Список task-ID этого проекта — нужен для удаления task_attachments/
  // task_comments/task_commits, у которых FK по task_id, а не по project_id.
  // БЕЗ фильтра deleted_at (db/134) намеренно: физический снос проекта должен
  // забрать и задачи из корзины, иначе они останутся сиротами без проекта.
  const taskIds = (
    await tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.projectId, projectId))
  ).map((r) => r.id);

  if (taskIds.length > 0) {
    await tx.delete(taskAttachments).where(inArray(taskAttachments.taskId, taskIds));
    await tx.delete(taskComments).where(inArray(taskComments.taskId, taskIds));
    await tx.delete(taskCommits).where(inArray(taskCommits.taskId, taskIds));
    // B3: task-scoped без projectId — чистим по taskId, иначе сироты.
    await tx.delete(taskDelegations).where(inArray(taskDelegations.taskId, taskIds));
  }

  // Удаляем сами task'и после очистки их child-таблиц.
  await tx.delete(tasks).where(eq(tasks.projectId, projectId));

  // Прочие project-scoped таблицы. FK нет — порядок между ними не важен.
  await tx.delete(kbDocuments).where(eq(kbDocuments.projectId, projectId));
  await tx.delete(secrets).where(eq(secrets.projectId, projectId));
  await tx.delete(projectEmployeeAssignments).where(eq(projectEmployeeAssignments.projectId, projectId));
  await tx.delete(projectExpenses).where(eq(projectExpenses.projectId, projectId));
  await tx.delete(projectIncomes).where(eq(projectIncomes.projectId, projectId));
  await tx.delete(projectInvites).where(eq(projectInvites.projectId, projectId));
  await tx.delete(projectJoinRequests).where(eq(projectJoinRequests.projectId, projectId));
  await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));
  // Git-token delegation + audit-log (см. db/029).
  await tx
    .delete(projectGitTokenAccessLog)
    .where(eq(projectGitTokenAccessLog.projectId, projectId));
  await tx
    .delete(projectGitTokenDelegations)
    .where(eq(projectGitTokenDelegations.projectId, projectId));

  // B3: раньше эти project-scoped таблицы НЕ чистились → сироты (задачи-версии,
  // live-сессии, события ленты, метрики серверов, job-очереди, автоматизация,
  // site-артефакты и т.д.). aiUsageLedger НАМЕРЕННО не трогаем — биллинг-история.
  await tx.delete(taskVersions).where(eq(taskVersions.projectId, projectId));
  await tx.delete(taskProgressEvents).where(eq(taskProgressEvents.projectId, projectId));
  await tx.delete(liveSessions).where(eq(liveSessions.projectId, projectId));
  await tx.delete(siteArtifacts).where(eq(siteArtifacts.projectId, projectId));
  await tx.delete(activityEvents).where(eq(activityEvents.projectId, projectId));
  await tx.delete(projectViews).where(eq(projectViews.projectId, projectId));
  await tx.delete(recentTaskViews).where(eq(recentTaskViews.projectId, projectId));
  await tx.delete(serverSnapshots).where(eq(serverSnapshots.projectId, projectId));
  await tx.delete(serverAlerts).where(eq(serverAlerts.projectId, projectId));
  await tx.delete(serverAlertRules).where(eq(serverAlertRules.projectId, projectId));
  await tx.delete(incidentTaskLinks).where(eq(incidentTaskLinks.projectId, projectId));
  await tx.delete(projectIncidentPolicies).where(eq(projectIncidentPolicies.projectId, projectId));
  await tx.delete(projectServers).where(eq(projectServers.projectId, projectId));
  await tx.delete(commitSyncJobs).where(eq(commitSyncJobs.projectId, projectId));
  await tx.delete(aiPromptJobs).where(eq(aiPromptJobs.projectId, projectId));
  await tx.delete(monitoringAnalysisJobs).where(eq(monitoringAnalysisJobs.projectId, projectId));
  await tx.delete(projectAutomationCriteria).where(eq(projectAutomationCriteria.projectId, projectId));
  await tx.delete(projectAutomation).where(eq(projectAutomation.projectId, projectId));
  await tx.delete(projectDigestSettings).where(eq(projectDigestSettings.projectId, projectId));
  await tx.delete(syncWorkspaces).where(eq(syncWorkspaces.projectId, projectId));
  await tx.delete(telegramTaskDrafts).where(eq(telegramTaskDrafts.projectId, projectId));
  await tx.delete(telegramTaskMessages).where(eq(telegramTaskMessages.projectId, projectId));
  await tx.delete(emailActionTokens).where(eq(emailActionTokens.projectId, projectId));
  await tx.delete(appDashboardSettings).where(eq(appDashboardSettings.projectId, projectId));

  // Финальный — сам проект.
  await tx.delete(projects).where(eq(projects.id, projectId));
}

// JSON-колонка aliases (db/192): MySQL-драйвер может отдать строку — разбираем бережно.
function parseAliases(raw: unknown): string[] {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value.filter((a): a is string => typeof a === 'string') : [];
}

import { and, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { projects, taskComments, tasks } from '../db/schema.js';
import type { TaskStatus } from '../../domain/task/Task.js';
import type {
  TaskSearchQuery,
  TaskSearchRepository,
  TaskSearchResult,
  TaskSearchVariantsQuery,
} from '../../application/task/TaskSearchRepository.js';
// Скоуп «только мои проекты» — через единое пространство (workspace_members, is_inbox→owner),
// НЕ project_members (#блокер4) — переиспользуем ProjectMemberRepository (эталон
// DrizzleProjectMemberRepository).
import type { ProjectMemberRepository } from '../../application/project/ProjectMemberRepository.js';
import { activeTasks } from './taskSoftDelete.js';

const EXCERPT_MAX = 160;
// Сколько символов тела комментария показываем вокруг найденного вхождения. Комментарий
// бывает длинным, и совпадение легко оказывается за 160-м символом — тогда подсветка в UI
// не видна вовсе. Поэтому отрывок центрируем по совпадению, а не режем с начала.
const COMMENT_SNIPPET_MAX = 160;

// Экранируем спец-символы LIKE (% _ \), чтобы пользовательский ввод не превратился
// в wildcard. Backslash — дефолтный escape-char MySQL/MariaDB.
function escapeLike(s: string): string {
  return s.replace(/[\%_]/g, (ch) => `\${ch}`);
}

function toExcerpt(description: string | null): string {
  const text = (description ?? '').trim();
  return text.length > EXCERPT_MAX ? `${text.slice(0, EXCERPT_MAX)}…` : text;
}

// Отрывок вокруг первого вхождения query (регистронезависимо, ru-locale — как в клиентском
// <Highlight/>). Не нашли вхождение (например, совпадение съел LIKE-escape) — режем с начала.
function toSnippet(body: string | null, queries: readonly string[]): string {
  const text = (body ?? '').trim();
  if (text.length <= COMMENT_SNIPPET_MAX) return text;
  const lower = text.toLocaleLowerCase('ru');
  let at = -1;
  for (const q of queries) {
    const idx = lower.indexOf(q.trim().toLocaleLowerCase('ru'));
    if (idx >= 0) {
      at = idx;
      break;
    }
  }
  if (at < 0) return `${text.slice(0, COMMENT_SNIPPET_MAX)}…`;
  // Немного контекста слева, остаток окна — справа от совпадения.
  const from = Math.max(0, at - Math.floor(COMMENT_SNIPPET_MAX / 3));
  const to = Math.min(text.length, from + COMMENT_SNIPPET_MAX);
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
}

export class DrizzleTaskSearchRepository implements TaskSearchRepository {
  constructor(
    private readonly db: Database,
    private readonly projectMembers: ProjectMemberRepository,
  ) {}

  async search(q: TaskSearchQuery): Promise<TaskSearchResult[]> {
    return this.searchVariants({
      userId: q.userId,
      queries: [q.query],
      includeAllProjects: q.includeAllProjects,
      workspaceId: q.workspaceId,
      limit: q.limit,
    });
  }

  async searchVariants(q: TaskSearchVariantsQuery): Promise<TaskSearchResult[]> {
    const queries = q.queries.filter((s) => s.length > 0);
    if (queries.length === 0) return [];
    const patterns = queries.map((variant) => `%${escapeLike(variant)}%`);

    // Скоуп «только мои проекты» — через единое пространство (workspace_members,
    // is_inbox→owner), НЕ project_members (#блокер4: ws-участник без ленивой
    // project_members-строки получал 0 результатов). Без workspaceId — ВСЕ пространства
    // юзера, как и раньше (TaskSearchQuery не несёт workspaceId).
    let scopeCond: SQL | undefined;
    if (q.includeAllProjects) {
      // Explicit workspace restrictions also apply to platform-admin search.
      scopeCond = sql`NOT EXISTS (
        SELECT 1 FROM workspace_project_exclusions x
        JOIN workspace_members wm ON wm.workspace_id = x.workspace_id AND wm.user_id = x.user_id
        WHERE x.project_id = ${tasks.projectId} AND x.workspace_id = ${projects.workspaceId}
          AND x.user_id = ${q.userId} AND wm.role NOT IN ('owner', 'lead') AND ${projects.isInbox} = FALSE
      )`;
    } else {
      const accessibleIds = q.workspaceId
        ? this.projectMembers.listAccessibleProjectIdsInWorkspace
          ? await this.projectMembers.listAccessibleProjectIdsInWorkspace(q.userId, q.workspaceId)
          : (await this.projectMembers.listProjectsForUserInWorkspace(q.userId, q.workspaceId)).map((p) => p.id)
        : this.projectMembers.listAccessibleProjectIds
          ? await this.projectMembers.listAccessibleProjectIds(q.userId)
          : (await this.projectMembers.listProjectsForUser(q.userId)).map((p) => p.id);
      if (accessibleIds.length === 0) return [];
      scopeCond = inArray(tasks.projectId, accessibleIds);
    }

    // Описание и комментарии ищем двумя запросами, объединяя все варианты раскладки через OR
    // (вместо умножения числа запросов на число вариантов раскладки). Совпадение в описании
    // и совпадение по прямому запросу приоритетнее — дедуп ниже сохраняет первый хит.
    const [byDescription, byComment] = await Promise.all([
      this.searchDescriptions(patterns, scopeCond, q.limit),
      this.searchComments(patterns, scopeCond, q.limit, queries),
    ]);

    const seen = new Set<string>();
    const merged: TaskSearchResult[] = [];
    for (const r of [...byDescription, ...byComment]) {
      if (seen.has(r.taskId)) continue;
      seen.add(r.taskId);
      merged.push(r);
      if (merged.length === q.limit) break;
    }
    return merged;
  }

  private async searchDescriptions(
    patterns: readonly string[],
    scopeCond: SQL | undefined,
    limit: number,
  ): Promise<TaskSearchResult[]> {
    const matchCond =
      patterns.length === 1
        ? like(tasks.description, patterns[0]!)
        : or(...patterns.map((p) => like(tasks.description, p)))!;
    const orderBy =
      patterns.length > 1
        ? [sql`CASE WHEN ${like(tasks.description, patterns[0]!)} THEN 0 ELSE 1 END`, desc(tasks.updatedAt)]
        : [desc(tasks.updatedAt)];
    const rows = await this.db
      .select({
        taskId: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        status: tasks.status,
        description: tasks.description,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(activeTasks(matchCond, scopeCond))
      .orderBy(...orderBy)
      .limit(limit);

    return rows.map((r) => ({
      taskId: r.taskId,
      projectId: r.projectId,
      projectName: r.projectName,
      status: r.status as TaskStatus,
      excerpt: toExcerpt(r.description),
      createdAt: r.createdAt,
      match: 'description' as const,
    }));
  }

  // Поиск по телу комментариев. Одна задача может дать несколько совпавших комментариев —
  // оставляем самый свежий (строки уже отсортированы по created_at DESC), чтобы результат
  // был одной строкой «задача + место находки», а не N одинаковыми строками.
  private async searchComments(
    patterns: readonly string[],
    scopeCond: SQL | undefined,
    limit: number,
    rawQueries: readonly string[],
  ): Promise<TaskSearchResult[]> {
    const matchCond =
      patterns.length === 1
        ? like(taskComments.body, patterns[0]!)
        : or(...patterns.map((p) => like(taskComments.body, p)))!;
    const orderBy =
      patterns.length > 1
        ? [sql`CASE WHEN ${like(taskComments.body, patterns[0]!)} THEN 0 ELSE 1 END`, desc(taskComments.createdAt)]
        : [desc(taskComments.createdAt)];
    const rows = await this.db
      .select({
        taskId: tasks.id,
        projectId: tasks.projectId,
        projectName: projects.name,
        status: tasks.status,
        description: tasks.description,
        createdAt: tasks.createdAt,
        commentId: taskComments.id,
        commentBody: taskComments.body,
      })
      .from(taskComments)
      .innerJoin(tasks, eq(tasks.id, taskComments.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(activeTasks(scopeCond), matchCond))
      .orderBy(...orderBy)
      // Берём с запасом: несколько совпавших комментариев одной задачи схлопнутся в одну
      // строку, иначе после дедупа задач вышло бы меньше limit.
      .limit(limit * 3);

    const seen = new Set<string>();
    const out: TaskSearchResult[] = [];
    for (const r of rows) {
      if (seen.has(r.taskId)) continue;
      seen.add(r.taskId);
      out.push({
        taskId: r.taskId,
        projectId: r.projectId,
        projectName: r.projectName,
        status: r.status as TaskStatus,
        excerpt: toExcerpt(r.description),
        createdAt: r.createdAt,
        match: 'comment' as const,
        commentId: r.commentId,
        commentExcerpt: toSnippet(r.commentBody, rawQueries),
      });
      if (out.length === limit) break;
    }
    return out;
  }
}

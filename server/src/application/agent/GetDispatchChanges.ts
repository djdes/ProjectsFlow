import { createHash } from 'node:crypto';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectMembership } from '../../domain/project/ProjectMembership.js';
import type { VisibleTaskLike } from '../project/TaskVisibility.js';
import { requireProjectAccess, type ProjectAccessDeps } from '../project/projectAccess.js';

type Revision = { readonly revision: string; readonly updatedAt: string | null };
export type TaskStamp = VisibleTaskLike & {
  readonly id: string;
  readonly status: string;
  readonly hasDescription: boolean;
  readonly updatedAt: Date;
  readonly fingerprint: string;
};
export type CommentStamp = {
  readonly taskId: string;
  readonly id: string;
  readonly updatedAt: Date;
  readonly fingerprint: string;
};
export type KbStamp = {
  readonly path: string;
  readonly sha: string;
  // A git tree supplies blob versions, not the commit time of every path.
  readonly updatedAt: string | null;
};
export type TaskIndex = Revision & {
  readonly count: number;
  readonly planCount: number;
  readonly comments: readonly (Revision & { readonly taskId: string; readonly count: number })[];
};
export type KbIndex = Revision & {
  readonly kind: 'local' | 'github';
  readonly files: readonly KbStamp[];
};

export type DispatchChangeReader = {
  tasks(projectIds: string[]): Promise<TaskStamp[]>;
  comments(taskIds: string[]): Promise<CommentStamp[]>;
  localKb(projectIds: string[]): Promise<{ projectId: string; file: KbStamp }[]>;
};

type Deps = ProjectAccessDeps & {
  readonly reader: DispatchChangeReader;
  readonly github: {
    read(project: Project, userId: string, signal: AbortSignal): Promise<{
      updatedAt: string | null; files: readonly KbStamp[];
    } | null>;
  };
};

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const latest = (dates: readonly (string | null)[]) =>
  dates.reduce<string | null>((max, date) => date && (!max || date > max) ? date : max, null);
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function group<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const list = groups.get(id) ?? [];
    list.push(row);
    groups.set(id, list);
  }
  return groups;
}

// Hash the complete membership, not MAX(updated_at). Deleting an older row or
// editing two rows in the same database second must invalidate the cache too.
function taskIndex(
  projectId: string, membership: ProjectMembership, cards: TaskStamp[], notes: Map<string, CommentStamp[]>,
): TaskIndex {
  cards.sort((a, b) => order(a.id, b.id));
  const comments = cards.filter(t => t.status !== 'done').map(t => {
    const rows = (notes.get(t.id) ?? []).sort((a, b) => order(a.id, b.id));
    return {
      taskId: t.id,
      count: rows.length,
      revision: hash(rows.map(row => [row.id, row.updatedAt, row.fingerprint])),
      updatedAt: latest(rows.map(row => row.updatedAt.toISOString())),
    };
  });
  return {
    // ListTasks includes canEdit and canCancelWork. A role change must invalidate
    // the cached projection even when no card changed.
    revision: hash([projectId, membership.userId, membership.role, !!membership.guest,
      cards.map(t => [t.id, t.updatedAt, t.fingerprint]), comments]),
    updatedAt: latest([...cards.map(t => t.updatedAt.toISOString()), ...comments.map(c => c.updatedAt)]),
    count: cards.length,
    planCount: cards.filter(t => t.hasDescription && ['todo', 'backlog', 'awaiting_clarification'].includes(t.status)).length,
    comments,
  };
}

function kbIndex(kind: KbIndex['kind'], files: readonly KbStamp[], commitTime?: string | null): KbIndex {
  const sorted = [...files].sort((a, b) => order(a.path, b.path));
  return {
    kind, files: sorted, revision: hash([kind, sorted]),
    updatedAt: commitTime ?? latest(sorted.map(f => f.updatedAt)),
  };
}

export class GetDispatchChanges {
  constructor(private readonly deps: Deps) {}

  async tasks(userId: string, projects: readonly Project[]): Promise<Map<string, TaskIndex>> {
    const members = this.deps.members;
    // Match ListTasks, including a legitimately assigned dispatcher outside
    // the workspace. A project list is not the permission check for a board.
    if (!members.filterVisibleTasks) return new Map();
    const candidates = projects.filter(p => p.dispatcherUserId === userId);
    const granted = new Map<string, ProjectMembership>();
    let next = 0;
    const run = async () => {
      while (next < candidates.length) {
        const id = candidates[next++]!.id;
        try {
          const { project, membership } = await requireProjectAccess(this.deps, id, userId, 'read_project');
          if (project.dispatcherUserId === userId) granted.set(id, membership);
        } catch { /* Missing permission or unavailable project. Omit the index. */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, run));
    const ids = candidates.map(p => p.id).filter(id => granted.has(id));
    if (!ids.length) return new Map();
    const visible = await members.filterVisibleTasks(userId, await this.deps.reader.tasks(ids));
    const watched = visible.filter(t => t.status !== 'done').map(t => t.id);
    const comments = group(watched.length ? await this.deps.reader.comments(watched) : [], r => r.taskId);
    const byProject = group(visible, r => r.projectId);
    return new Map(ids.map(id => [id, taskIndex(id, granted.get(id)!, byProject.get(id) ?? [], comments)]));
  }

  async kb(userId: string, projects: readonly Project[]): Promise<Map<string, KbIndex>> {
    const result = new Map<string, KbIndex>();
    const local: string[] = [];
    const candidates = projects.filter(p => p.dispatcherUserId === userId && p.kbKind !== 'none');
    const signal = AbortSignal.timeout(10_000);
    // Bound provider concurrency. An offline or unauthorised KB is unknown, never empty.
    let next = 0;
    const run = async () => {
      while (next < candidates.length) {
        const id = candidates[next++]!.id;
        try {
          const { project } = await requireProjectAccess(this.deps, id, userId, 'read_project_data');
          if (project.dispatcherUserId !== userId) continue;
          if (project.kbKind === 'local') local.push(id);
          if (project.kbKind === 'github' && !signal.aborted) {
            const index = await this.deps.github.read(project, userId, signal);
            if (index) result.set(id, kbIndex('github', index.files, index.updatedAt));
          }
        } catch { /* No version means the client must not reuse protected data. */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, run));
    if (local.length) {
      const byProject = group(await this.deps.reader.localKb(local), r => r.projectId);
      for (const id of local) {
        result.set(id, kbIndex('local', (byProject.get(id) ?? []).map(r => r.file)));
      }
    }
    return result;
  }
}

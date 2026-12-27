import type { TaskStatus } from './Task.js';

export type TaskDependencyEdge = {
  readonly taskId: string;
  readonly dependsOnTaskId: string;
  readonly createdBy: string | null;
  readonly createdAt: Date;
};

export type TaskDependencyRef = Pick<TaskDependencyEdge, 'taskId' | 'dependsOnTaskId'>;

export type TaskDependencySummary = {
  readonly id: string;
  readonly description: string | null;
  readonly status: TaskStatus;
};

export type BlockedState = {
  readonly isBlocked: boolean;
  readonly totalCount: number;
  readonly unresolvedCount: number;
  readonly completedCount: number;
};

/**
 * Pure DAG cycle detector.
 * Edge semantics: `taskId` depends on (`blocked_by`) `dependsOnTaskId`.
 * Adding `(taskId -> dependsOnTaskId)` creates a cycle iff `taskId === dependsOnTaskId`
 * or `taskId` is already reachable from `dependsOnTaskId` following existing dependency edges.
 */
export function wouldCreateDependencyCycle(
  edges: ReadonlyArray<TaskDependencyRef>,
  taskId: string,
  dependsOnTaskId: string,
): boolean {
  if (taskId === dependsOnTaskId) return true;

  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.taskId);
    if (list) list.push(edge.dependsOnTaskId);
    else adjacency.set(edge.taskId, [edge.dependsOnTaskId]);
  }

  const visited = new Set<string>([dependsOnTaskId]);
  const queue: string[] = [dependsOnTaskId];

  for (let i = 0; i < queue.length; i += 1) {
    const current = queue[i]!;
    const upstream = adjacency.get(current);
    if (!upstream) continue;
    for (const next of upstream) {
      if (next === taskId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  return false;
}

/**
 * Computes whether a task is currently blocked by its upstream dependencies.
 * A task is blocked when at least one upstream dependency is not in `'done'`.
 */
export function computeBlockedState(
  dependencies: ReadonlyArray<{ readonly status: TaskStatus }>,
): BlockedState {
  const totalCount = dependencies.length;
  let completedCount = 0;
  for (const dep of dependencies) {
    if (dep.status === 'done') completedCount += 1;
  }
  const unresolvedCount = totalCount - completedCount;
  return {
    isBlocked: unresolvedCount > 0,
    totalCount,
    unresolvedCount,
    completedCount,
  };
}

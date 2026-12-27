import type { TaskStatus } from './Task';

export type TaskDependencySummary = {
  readonly id: string;
  readonly description: string | null;
  readonly status: TaskStatus;
};

export type TaskBlockedState = {
  readonly isBlocked: boolean;
  readonly totalCount: number;
  readonly unresolvedCount: number;
  readonly completedCount: number;
};

export type TaskDependencies = {
  readonly taskId: string;
  readonly autoStartOnUnblock: boolean;
  readonly blocked: TaskBlockedState;
  readonly dependencies: readonly TaskDependencySummary[];
  readonly dependents: readonly TaskDependencySummary[];
};

export type ProjectDependencyEdge = {
  readonly taskId: string;
  readonly dependsOnTaskId: string;
};

export type ProjectDependencies = {
  readonly edges: readonly ProjectDependencyEdge[];
  readonly blockedByTaskId: Readonly<Record<string, TaskBlockedState>>;
};

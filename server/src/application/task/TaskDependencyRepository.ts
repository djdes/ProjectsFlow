import type { TaskDependencyEdge } from '../../domain/task/TaskDependency.js';

export type AddTaskDependencyInput = {
  readonly taskId: string;
  readonly dependsOnTaskId: string;
  readonly createdBy: string | null;
};

export interface TaskDependencyRepository {
  /** All dependency edges between live tasks belonging to `projectId`. */
  listByProject(projectId: string): Promise<TaskDependencyEdge[]>;
  /** Upstream blockers (`dependsOnTaskId`) that `taskId` waits on (live tasks only). */
  listDependencies(taskId: string): Promise<TaskDependencyEdge[]>;
  /** Downstream dependents (`taskId`) blocked by `dependsOnTaskId` (live tasks only). */
  listDependents(dependsOnTaskId: string): Promise<TaskDependencyEdge[]>;
  /** Idempotently inserts an edge. Returns true if a new edge was created. */
  add(input: AddTaskDependencyInput): Promise<boolean>;
  /** Removes a single edge. Returns true if it existed. */
  remove(taskId: string, dependsOnTaskId: string): Promise<boolean>;
  /** Removes all edges involving `taskId` in either direction. */
  deleteByTask(taskId: string): Promise<void>;
}

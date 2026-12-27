import type { LiveSession } from '../../domain/live/LiveSession.js';
import type { ProjectWorkerBudget } from '../../domain/worker-budget/WorkerBudget.js';

export type SaveProjectWorkerBudgetRecord = Omit<ProjectWorkerBudget, 'updatedAt'>;

export type TaskWorkerUsage = {
  readonly totalCostUsd: number;
  readonly attemptsCount: number;
};

export interface WorkerBudgetRepository {
  getByProject(projectId: string): Promise<ProjectWorkerBudget | null>;
  upsert(record: SaveProjectWorkerBudgetRecord): Promise<ProjectWorkerBudget>;
  getTaskUsage(taskId: string): Promise<TaskWorkerUsage>;
  getProjectSpendSince(projectId: string, since: Date): Promise<number>;
  listProjectSessionsSince(projectId: string, since: Date): Promise<LiveSession[]>;
}

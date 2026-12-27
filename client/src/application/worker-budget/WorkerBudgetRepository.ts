import type {
  ProjectWorkerAnalytics,
  ProjectWorkerBudget,
  SaveWorkerBudgetPayload,
  WorkerAnalyticsWindow,
} from '@/domain/worker-budget/WorkerBudget';

export interface WorkerBudgetRepository {
  getBudget(projectId: string): Promise<ProjectWorkerBudget>;
  saveBudget(
    projectId: string,
    payload: SaveWorkerBudgetPayload,
  ): Promise<ProjectWorkerBudget>;
  getAnalytics(
    projectId: string,
    days?: WorkerAnalyticsWindow,
  ): Promise<ProjectWorkerAnalytics>;
}

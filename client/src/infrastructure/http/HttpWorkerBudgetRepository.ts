import type { WorkerBudgetRepository } from '@/application/worker-budget/WorkerBudgetRepository';
import type {
  ProjectWorkerAnalytics,
  ProjectWorkerBudget,
  SaveWorkerBudgetPayload,
  WorkerAnalyticsWindow,
} from '@/domain/worker-budget/WorkerBudget';
import { httpClient, type HttpClient } from './httpClient';

type WorkerBudgetDto = Omit<ProjectWorkerBudget, 'updatedAt'> & {
  updatedAt: string | null;
};

function budgetFromDto(dto: WorkerBudgetDto): ProjectWorkerBudget {
  return {
    ...dto,
    updatedAt: dto.updatedAt ? new Date(dto.updatedAt) : null,
  };
}

export class HttpWorkerBudgetRepository implements WorkerBudgetRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getBudget(projectId: string): Promise<ProjectWorkerBudget> {
    const { budget } = await this.client.get<{ budget: WorkerBudgetDto }>(
      `/projects/${projectId}/worker-budget`,
    );
    return budgetFromDto(budget);
  }

  async saveBudget(
    projectId: string,
    payload: SaveWorkerBudgetPayload,
  ): Promise<ProjectWorkerBudget> {
    const { budget } = await this.client.put<{ budget: WorkerBudgetDto }>(
      `/projects/${projectId}/worker-budget`,
      payload,
    );
    return budgetFromDto(budget);
  }

  async getAnalytics(
    projectId: string,
    days: WorkerAnalyticsWindow = 30,
  ): Promise<ProjectWorkerAnalytics> {
    const { analytics } = await this.client.get<{ analytics: ProjectWorkerAnalytics }>(
      `/projects/${projectId}/worker-analytics?days=${days}`,
    );
    return analytics;
  }
}

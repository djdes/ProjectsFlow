import type {
  CreateWorkflowInput,
  UpdateWorkflowInput,
  WorkflowRepository,
  WorkflowRule,
} from '@/application/automation/WorkflowRepository';
import { httpClient, type HttpClient } from './httpClient';

// Реализация порта WorkflowRepository поверх /api/projects/:id/workflows (срез 8).
// Серверные DTO 1:1 совпадают с доменными типами — трансформация не нужна.
export class HttpWorkflowRepository implements WorkflowRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async list(projectId: string): Promise<readonly WorkflowRule[]> {
    const res = await this.client.get<{ workflows: readonly WorkflowRule[] }>(
      `/projects/${encodeURIComponent(projectId)}/workflows`,
    );
    return res.workflows;
  }

  async create(projectId: string, input: CreateWorkflowInput): Promise<WorkflowRule> {
    const res = await this.client.post<{ workflow: WorkflowRule }>(
      `/projects/${encodeURIComponent(projectId)}/workflows`,
      input,
    );
    return res.workflow;
  }

  async update(
    projectId: string,
    id: string,
    patch: UpdateWorkflowInput,
  ): Promise<WorkflowRule> {
    const res = await this.client.patch<{ workflow: WorkflowRule }>(
      `/projects/${encodeURIComponent(projectId)}/workflows/${encodeURIComponent(id)}`,
      patch,
    );
    return res.workflow;
  }

  async remove(projectId: string, id: string): Promise<void> {
    await this.client.delete<void>(
      `/projects/${encodeURIComponent(projectId)}/workflows/${encodeURIComponent(id)}`,
    );
  }
}

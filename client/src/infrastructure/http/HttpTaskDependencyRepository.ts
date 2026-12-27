import type { ProjectDependencies, TaskDependencies } from '@/domain/task/TaskDependency';
import type { TaskDependencyRepository } from '@/application/task/TaskDependencyRepository';
import { httpClient, type HttpClient } from './httpClient';

export class HttpTaskDependencyRepository implements TaskDependencyRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getForProject(projectId: string): Promise<ProjectDependencies> {
    return this.client.get<ProjectDependencies>(`/projects/${projectId}/dependencies`);
  }

  async getForTask(projectId: string, taskId: string): Promise<TaskDependencies> {
    return this.client.get<TaskDependencies>(
      `/projects/${projectId}/tasks/${taskId}/dependencies`,
    );
  }

  async add(
    projectId: string,
    taskId: string,
    dependsOnTaskId: string,
  ): Promise<TaskDependencies> {
    return this.client.post<TaskDependencies>(
      `/projects/${projectId}/tasks/${taskId}/dependencies`,
      { dependsOnTaskId },
    );
  }

  async remove(
    projectId: string,
    taskId: string,
    dependsOnTaskId: string,
  ): Promise<TaskDependencies> {
    return this.client.delete<TaskDependencies>(
      `/projects/${projectId}/tasks/${taskId}/dependencies/${dependsOnTaskId}`,
    );
  }

  async setAutoStart(
    projectId: string,
    taskId: string,
    enabled: boolean,
  ): Promise<{ readonly autoStartOnUnblock: boolean }> {
    return this.client.patch<{ readonly autoStartOnUnblock: boolean }>(
      `/projects/${projectId}/tasks/${taskId}/dependencies/auto-start`,
      { enabled },
    );
  }
}

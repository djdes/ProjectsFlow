import { httpClient } from './httpClient';
import { fromDto, type TaskDto } from './HttpTaskRepository';
import type { TaskMergeRepository, TaskRef } from '@/application/task/TaskMergeRepository';
import type { Task } from '@/domain/task/Task';

export class HttpTaskMergeRepository implements TaskMergeRepository {
  constructor(private readonly client: typeof httpClient = httpClient) {}

  async prepare(projectId: string, taskId: string, source: TaskRef): Promise<{ jobId: string }> {
    return this.client.post<{ jobId: string }>(`/projects/${projectId}/tasks/${taskId}/merge/prepare`, {
      sourceProjectId: source.projectId,
      sourceTaskId: source.taskId,
    });
  }

  async commit(projectId: string, taskId: string, source: TaskRef, jobId: string): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(`/projects/${projectId}/tasks/${taskId}/merge/commit`, {
      sourceProjectId: source.projectId,
      sourceTaskId: source.taskId,
      jobId,
    });
    return fromDto(task);
  }
}

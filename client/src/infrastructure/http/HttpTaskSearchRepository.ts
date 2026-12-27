import type { TaskStatus } from '@/domain/task/Task';
import type { TaskSearchMatchKind, TaskSearchResult } from '@/domain/task/TaskSearchResult';
import type { TaskSearchRepository } from '@/application/task/TaskSearchRepository';
import { httpClient, type HttpClient } from './httpClient';

type TaskSearchResultDto = {
  taskId: string;
  projectId: string;
  projectName: string;
  status: TaskStatus;
  excerpt: string;
  createdAt: string;
  match?: TaskSearchMatchKind;
  commentId?: string;
  commentExcerpt?: string;
};

export class HttpTaskSearchRepository implements TaskSearchRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async search(query: string): Promise<TaskSearchResult[]> {
    const { results } = await this.client.get<{ results: TaskSearchResultDto[] }>(
      `/search/tasks?q=${encodeURIComponent(query)}`,
    );
    return results;
  }
}

import type {
  AutomationRepository,
  RunCommitSyncResult,
  SaveAutomationInput,
} from '@/application/automation/AutomationRepository';
import type { AutomationConfig } from '@/domain/automation/AutomationConfig';
import { httpClient, type HttpClient } from './httpClient';
import { HttpError } from '@/lib/HttpError';

// Серверный DTO 1:1 совпадает с AutomationConfig — трансформация не нужна.
export class HttpAutomationRepository implements AutomationRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async get(projectId: string): Promise<AutomationConfig> {
    return this.client.get<AutomationConfig>(
      `/projects/${encodeURIComponent(projectId)}/automation`,
    );
  }

  async save(projectId: string, input: SaveAutomationInput): Promise<AutomationConfig> {
    return this.client.put<AutomationConfig>(
      `/projects/${encodeURIComponent(projectId)}/automation`,
      input,
    );
  }

  async runCommitSyncNow(projectId: string): Promise<RunCommitSyncResult> {
    try {
      return await this.client.post<RunCommitSyncResult>(
        `/projects/${encodeURIComponent(projectId)}/commit-sync/run`,
        {},
      );
    } catch (error) {
      // 409 «уже идёт» и 422 «недоступно» — не сбои клиента, а осмысленные состояния кнопки:
      // сервер кладёт причину в тело, отдаём её как обычный результат.
      if (error instanceof HttpError && (error.status === 409 || error.status === 422)) {
        const status = (error.body as { status?: string }).status;
        if (status === 'already_running' || status === 'unavailable') return { status };
      }
      throw error;
    }
  }
}

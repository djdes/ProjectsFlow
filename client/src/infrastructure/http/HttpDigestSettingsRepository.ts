import type {
  DigestGroupHistory,
  DigestSettings,
  DigestSettingsRepository,
  SaveDigestSettingsInput,
} from '@/application/digest/DigestSettingsRepository';
import { httpClient, type HttpClient } from './httpClient';

export class HttpDigestSettingsRepository implements DigestSettingsRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async get(projectId: string): Promise<DigestSettings> {
    const { settings } = await this.client.get<{ settings: DigestSettings }>(
      `/projects/${projectId}/digest-settings`,
    );
    return settings;
  }

  async save(projectId: string, input: SaveDigestSettingsInput): Promise<DigestSettings> {
    const { settings } = await this.client.put<{ settings: DigestSettings }>(
      `/projects/${projectId}/digest-settings`,
      input,
    );
    return settings;
  }

  async sendNow(projectId: string): Promise<{ taskCount: number }> {
    return this.client.post<{ taskCount: number }>(
      `/projects/${projectId}/digest-settings/send-now`,
      {},
    );
  }

  async listGroups(projectId: string): Promise<DigestGroupHistory[]> {
    const { groups } = await this.client.get<{ groups: DigestGroupHistory[] }>(
      `/projects/${projectId}/telegram-group-history`,
    );
    return groups;
  }

  async resolveGroupTitle(projectId: string, chatId: number): Promise<{ title: string | null }> {
    return this.client.post<{ title: string | null }>(
      `/projects/${projectId}/telegram-group/resolve`,
      { chatId },
    );
  }
}


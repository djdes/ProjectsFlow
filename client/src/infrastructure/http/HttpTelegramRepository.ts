import { httpClient, type HttpClient } from './httpClient';
import type {
  TelegramLoginPayload,
  TelegramPrefs,
  TelegramRepository,
  TelegramStatus,
  TelegramPairing,
} from '@/application/telegram/TelegramRepository';

export class HttpTelegramRepository implements TelegramRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async startConnection(): Promise<TelegramPairing> {
    return this.client.post<TelegramPairing>('/me/telegram/connect/start', {});
  }
  async getStatus(): Promise<TelegramStatus> {
    return this.client.get<TelegramStatus>('/me/telegram');
  }

  async connect(payload: TelegramLoginPayload): Promise<TelegramStatus> {
    const res = await this.client.post<TelegramStatus & { ok: boolean }>(
      '/me/telegram/connect',
      payload,
    );
    return res;
  }

  async disconnect(): Promise<void> {
    await this.client.delete<void>('/me/telegram');
  }

  async updatePrefs(prefs: Partial<TelegramPrefs>): Promise<TelegramStatus> {
    return this.client.patch<TelegramStatus>('/me/telegram/prefs', prefs);
  }
}

import type { LlmAdminRepository, LlmSettingsPatch } from '@/application/llm/LlmAdminRepository';
import type {
  LlmAdminStatus,
  LlmLoginPollResult,
  LlmPendingLogin,
  LlmSettings,
  LlmTestResult,
} from '@/domain/llm/LlmConnection';
import { httpClient, type HttpClient } from './httpClient';

export class HttpLlmAdminRepository implements LlmAdminRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  getStatus(): Promise<LlmAdminStatus> {
    return this.client.get<LlmAdminStatus>('/admin/llm');
  }

  async startLogin(): Promise<LlmPendingLogin> {
    const { pendingLogin } = await this.client.post<{ pendingLogin: LlmPendingLogin }>('/admin/llm/login', {});
    return pendingLogin;
  }

  pollLogin(): Promise<LlmLoginPollResult> {
    return this.client.post<LlmLoginPollResult>('/admin/llm/login/poll', {});
  }

  async cancelLogin(): Promise<void> {
    await this.client.delete<unknown>('/admin/llm/login');
  }

  async disconnect(): Promise<void> {
    await this.client.delete<unknown>('/admin/llm');
  }

  async updateSettings(patch: LlmSettingsPatch): Promise<LlmSettings> {
    const { settings } = await this.client.put<{ settings: LlmSettings }>('/admin/llm/settings', patch);
    return settings;
  }

  test(): Promise<LlmTestResult> {
    return this.client.post<LlmTestResult>('/admin/llm/test', {});
  }
}

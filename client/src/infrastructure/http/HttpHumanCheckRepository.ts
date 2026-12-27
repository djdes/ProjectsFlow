import type { HumanCheckRepository, SendCodeResult, VerifyCodeResult } from '@/application/security/HumanCheckRepository';
import type { HumanCheck } from '@/domain/security/HumanCheck';
import { HttpError, httpClient, type HttpClient } from './httpClient';

type SendDto = { readonly required: boolean; readonly channel?: HumanCheck['channel']; readonly hint?: string };

export class HttpHumanCheckRepository implements HumanCheckRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async sendCode(): Promise<SendCodeResult> {
    try {
      const dto = await this.client.post<SendDto>('/security/check/send', {});
      return { kind: 'sent', check: dto.required && dto.channel && dto.hint ? { channel: dto.channel, hint: dto.hint } : null };
    } catch (error) {
      if (error instanceof HttpError && error.status === 429) return { kind: 'already_sent' };
      throw error;
    }
  }

  async verifyCode(code: string): Promise<VerifyCodeResult> {
    try {
      await this.client.post<{ ok: true }>('/security/check/verify', { code });
      return { ok: true };
    } catch (error) {
      if (error instanceof HttpError && (error.status === 400 || error.status === 429)) {
        return { ok: false, message: error.body.message ?? 'Неверный код.' };
      }
      throw error;
    }
  }
}

import type {
  AgentDeviceRepository,
  DeviceCodeInfo,
} from '@/application/agent/AgentDeviceRepository';
import { httpClient, type HttpClient } from './httpClient';

type InfoDto = {
  userCode: string;
  status: 'pending' | 'approved' | 'consumed' | 'denied' | 'expired';
  expiresAt: string;
  tokenName: string | null;
};

export class HttpAgentDeviceRepository implements AgentDeviceRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getInfo(userCode: string): Promise<DeviceCodeInfo> {
    const dto = await this.client.get<InfoDto>(
      `/agent/device/info?userCode=${encodeURIComponent(userCode)}`,
    );
    return {
      userCode: dto.userCode,
      status: dto.status,
      expiresAt: new Date(dto.expiresAt),
      tokenName: dto.tokenName,
    };
  }

  async approve(userCode: string, tokenName: string): Promise<void> {
    await this.client.post<void>('/agent/device/approve', { userCode, tokenName });
  }
}

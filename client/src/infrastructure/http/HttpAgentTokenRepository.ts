import type { AgentToken } from '@/domain/agent/AgentToken';
import type {
  AgentTokenRepository,
  CreateAgentTokenResult,
} from '@/application/agent/AgentTokenRepository';
import { httpClient, type HttpClient } from './httpClient';

type TokenDto = Omit<AgentToken, 'createdAt' | 'lastUsedAt' | 'revokedAt'> & {
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

function fromDto(dto: TokenDto): AgentToken {
  return {
    ...dto,
    createdAt: new Date(dto.createdAt),
    lastUsedAt: dto.lastUsedAt ? new Date(dto.lastUsedAt) : null,
    revokedAt: dto.revokedAt ? new Date(dto.revokedAt) : null,
  };
}

export class HttpAgentTokenRepository implements AgentTokenRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async list(): Promise<AgentToken[]> {
    const { tokens } = await this.client.get<{ tokens: TokenDto[] }>('/agent/tokens');
    return tokens.map(fromDto);
  }
  async create(name: string): Promise<CreateAgentTokenResult> {
    const { token, plaintext } = await this.client.post<{ token: TokenDto; plaintext: string }>(
      '/agent/tokens',
      { name },
    );
    return { token: fromDto(token), plaintext };
  }
  async revoke(id: string): Promise<void> {
    await this.client.delete<void>(`/agent/tokens/${id}`);
  }
}

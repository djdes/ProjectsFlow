import type {
  IncidentPolicy,
  IncidentPolicyInput,
  IncidentTaskLink,
} from '@/domain/incidents/IncidentPolicy';
import type { IncidentPolicyRepository } from '@/application/incidents/IncidentPolicyRepository';
import { httpClient, type HttpClient } from './httpClient';

type RawPolicy = Omit<IncidentPolicy, 'updatedAt'> & {
  updatedAt: string | null;
};

type RawLink = Omit<IncidentTaskLink, 'lastSeenAt' | 'createdAt'> & {
  lastSeenAt: string;
  createdAt: string;
};

function mapPolicy(raw: RawPolicy): IncidentPolicy {
  return {
    ...raw,
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt) : null,
  };
}

function mapLink(raw: RawLink): IncidentTaskLink {
  return {
    ...raw,
    lastSeenAt: new Date(raw.lastSeenAt),
    createdAt: new Date(raw.createdAt),
  };
}

export class HttpIncidentPolicyRepository implements IncidentPolicyRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getPolicy(projectId: string): Promise<IncidentPolicy> {
    const { policy } = await this.client.get<{ policy: RawPolicy }>(
      `/projects/${projectId}/incident-policy`,
    );
    return mapPolicy(policy);
  }

  async savePolicy(projectId: string, input: IncidentPolicyInput): Promise<IncidentPolicy> {
    const { policy } = await this.client.put<{ policy: RawPolicy }>(
      `/projects/${projectId}/incident-policy`,
      input,
    );
    return mapPolicy(policy);
  }

  async listLinks(projectId: string, limit = 50): Promise<IncidentTaskLink[]> {
    const { links } = await this.client.get<{ links: RawLink[] }>(
      `/projects/${projectId}/incident-links?limit=${limit}`,
    );
    return links.map(mapLink);
  }
}

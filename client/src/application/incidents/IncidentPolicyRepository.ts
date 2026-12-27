import type {
  IncidentPolicy,
  IncidentPolicyInput,
  IncidentTaskLink,
} from '@/domain/incidents/IncidentPolicy';

export interface IncidentPolicyRepository {
  getPolicy(projectId: string): Promise<IncidentPolicy>;
  savePolicy(projectId: string, input: IncidentPolicyInput): Promise<IncidentPolicy>;
  listLinks(projectId: string, limit?: number): Promise<IncidentTaskLink[]>;
}

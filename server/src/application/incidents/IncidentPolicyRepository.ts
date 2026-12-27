import type { AlertSeverity } from '../../domain/monitoring/Alert.js';
import type {
  IncidentPolicy,
  IncidentSourceKind,
  IncidentTaskLink,
} from '../../domain/incidents/IncidentPolicy.js';

export type SaveIncidentPolicyInput = {
  readonly projectId: string;
  readonly enabled: boolean;
  readonly autoAssignWorker: boolean;
  readonly errorSpikeThreshold: number;
  readonly errorSpikeWindowMinutes: number;
  readonly minAlertSeverity: AlertSeverity;
};

export type UpsertIncidentLinkInput = {
  readonly id: string;
  readonly projectId: string;
  readonly sourceKind: IncidentSourceKind;
  readonly fingerprint: string;
  readonly taskId: string;
  readonly occurrenceCount: number;
  readonly lastSeenAt: Date;
  readonly createdAt: Date;
};

export interface IncidentPolicyRepository {
  getPolicy(projectId: string): Promise<IncidentPolicy | null>;
  savePolicy(input: SaveIncidentPolicyInput): Promise<IncidentPolicy>;
  listEnabledPolicies(): Promise<IncidentPolicy[]>;
  findLink(
    projectId: string,
    sourceKind: IncidentSourceKind,
    fingerprint: string,
  ): Promise<IncidentTaskLink | null>;
  upsertLink(input: UpsertIncidentLinkInput): Promise<IncidentTaskLink>;
  incrementLinkOccurrence(linkId: string, lastSeenAt: Date): Promise<IncidentTaskLink | null>;
  listLinksByProject(projectId: string, limit?: number): Promise<IncidentTaskLink[]>;
  listLinksByProjects(projectIds: readonly string[]): Promise<IncidentTaskLink[]>;
}

import type { AlertSeverity } from '../monitoring/Alert';

export type IncidentSourceKind = 'monitoring_alert' | 'app_error';

export type IncidentPolicy = {
  readonly projectId: string;
  readonly enabled: boolean;
  readonly autoAssignWorker: boolean;
  readonly errorSpikeThreshold: number;
  readonly errorSpikeWindowMinutes: number;
  readonly minAlertSeverity: AlertSeverity;
  readonly updatedAt: Date | null;
};

export type IncidentPolicyInput = {
  readonly enabled: boolean;
  readonly autoAssignWorker: boolean;
  readonly errorSpikeThreshold: number;
  readonly errorSpikeWindowMinutes: number;
  readonly minAlertSeverity: AlertSeverity;
};

export type IncidentTaskLink = {
  readonly id: string;
  readonly projectId: string;
  readonly sourceKind: IncidentSourceKind;
  readonly fingerprint: string;
  readonly taskId: string;
  readonly occurrenceCount: number;
  readonly lastSeenAt: Date;
  readonly createdAt: Date;
  readonly taskStatus: string | null;
  readonly taskTitle: string | null;
};

export function monitoringAlertFingerprint(input: {
  readonly serverId: string;
  readonly ruleKind: string;
  readonly dedupKey: string;
}): string {
  return `alert:${input.serverId}:${input.ruleKind}:${input.dedupKey.trim()}`;
}

import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  incidentTaskLinks,
  projectIncidentPolicies,
  type IncidentTaskLinkRow,
  type ProjectIncidentPolicyRow,
} from '../db/schema.js';
import type { AlertSeverity } from '../../domain/monitoring/Alert.js';
import {
  isAlertSeverity,
  type IncidentPolicy,
  type IncidentSourceKind,
  type IncidentTaskLink,
} from '../../domain/incidents/IncidentPolicy.js';
import type {
  IncidentPolicyRepository,
  SaveIncidentPolicyInput,
  UpsertIncidentLinkInput,
} from '../../application/incidents/IncidentPolicyRepository.js';

function toPolicy(row: ProjectIncidentPolicyRow): IncidentPolicy {
  return {
    projectId: row.projectId,
    enabled: Boolean(row.enabled),
    autoAssignWorker: Boolean(row.autoAssignWorker),
    errorSpikeThreshold: Number(row.errorSpikeThreshold),
    errorSpikeWindowMinutes: Number(row.errorSpikeWindowMinutes),
    minAlertSeverity: isAlertSeverity(row.minAlertSeverity) ? row.minAlertSeverity : 'critical',
    updatedAt: row.updatedAt ? new Date(row.updatedAt) : null,
  };
}

function toLink(row: IncidentTaskLinkRow): IncidentTaskLink {
  return {
    id: row.id,
    projectId: row.projectId,
    sourceKind: row.sourceKind === 'app_error' ? 'app_error' : 'monitoring_alert',
    fingerprint: row.fingerprint,
    taskId: row.taskId,
    occurrenceCount: Number(row.occurrenceCount),
    lastSeenAt: new Date(row.lastSeenAt),
    createdAt: new Date(row.createdAt),
  };
}

export class DrizzleIncidentPolicyRepository implements IncidentPolicyRepository {
  constructor(private readonly db: Database) {}

  async getPolicy(projectId: string): Promise<IncidentPolicy | null> {
    const [row] = await this.db
      .select()
      .from(projectIncidentPolicies)
      .where(eq(projectIncidentPolicies.projectId, projectId))
      .limit(1);
    return row ? toPolicy(row) : null;
  }

  async savePolicy(input: SaveIncidentPolicyInput): Promise<IncidentPolicy> {
    const severity: AlertSeverity = isAlertSeverity(input.minAlertSeverity)
      ? input.minAlertSeverity
      : 'critical';
    await this.db
      .insert(projectIncidentPolicies)
      .values({
        projectId: input.projectId,
        enabled: input.enabled,
        autoAssignWorker: input.autoAssignWorker,
        errorSpikeThreshold: input.errorSpikeThreshold,
        errorSpikeWindowMinutes: input.errorSpikeWindowMinutes,
        minAlertSeverity: severity,
      })
      .onDuplicateKeyUpdate({
        set: {
          enabled: input.enabled,
          autoAssignWorker: input.autoAssignWorker,
          errorSpikeThreshold: input.errorSpikeThreshold,
          errorSpikeWindowMinutes: input.errorSpikeWindowMinutes,
          minAlertSeverity: severity,
        },
      });
    const saved = await this.getPolicy(input.projectId);
    if (!saved) {
      return {
        projectId: input.projectId,
        enabled: input.enabled,
        autoAssignWorker: input.autoAssignWorker,
        errorSpikeThreshold: input.errorSpikeThreshold,
        errorSpikeWindowMinutes: input.errorSpikeWindowMinutes,
        minAlertSeverity: severity,
        updatedAt: new Date(),
      };
    }
    return saved;
  }

  async listEnabledPolicies(): Promise<IncidentPolicy[]> {
    const rows = await this.db
      .select()
      .from(projectIncidentPolicies)
      .where(eq(projectIncidentPolicies.enabled, true));
    return rows.map(toPolicy);
  }

  async findLink(
    projectId: string,
    sourceKind: IncidentSourceKind,
    fingerprint: string,
  ): Promise<IncidentTaskLink | null> {
    const [row] = await this.db
      .select()
      .from(incidentTaskLinks)
      .where(
        and(
          eq(incidentTaskLinks.projectId, projectId),
          eq(incidentTaskLinks.sourceKind, sourceKind),
          eq(incidentTaskLinks.fingerprint, fingerprint),
        ),
      )
      .limit(1);
    return row ? toLink(row) : null;
  }

  async upsertLink(input: UpsertIncidentLinkInput): Promise<IncidentTaskLink> {
    await this.db
      .insert(incidentTaskLinks)
      .values({
        id: input.id,
        projectId: input.projectId,
        sourceKind: input.sourceKind,
        fingerprint: input.fingerprint,
        taskId: input.taskId,
        occurrenceCount: input.occurrenceCount,
        lastSeenAt: input.lastSeenAt,
        createdAt: input.createdAt,
      })
      .onDuplicateKeyUpdate({
        set: {
          taskId: input.taskId,
          occurrenceCount: input.occurrenceCount,
          lastSeenAt: input.lastSeenAt,
          createdAt: input.createdAt,
        },
      });
    const stored = await this.findLink(input.projectId, input.sourceKind, input.fingerprint);
    return stored ?? input;
  }

  async incrementLinkOccurrence(linkId: string, lastSeenAt: Date): Promise<IncidentTaskLink | null> {
    await this.db
      .update(incidentTaskLinks)
      .set({
        occurrenceCount: sql`${incidentTaskLinks.occurrenceCount} + 1`,
        lastSeenAt,
      })
      .where(eq(incidentTaskLinks.id, linkId));
    const [row] = await this.db
      .select()
      .from(incidentTaskLinks)
      .where(eq(incidentTaskLinks.id, linkId))
      .limit(1);
    return row ? toLink(row) : null;
  }

  async listLinksByProject(projectId: string, limit = 50): Promise<IncidentTaskLink[]> {
    const rows = await this.db
      .select()
      .from(incidentTaskLinks)
      .where(eq(incidentTaskLinks.projectId, projectId))
      .orderBy(desc(incidentTaskLinks.lastSeenAt))
      .limit(limit);
    return rows.map(toLink);
  }

  async listLinksByProjects(projectIds: readonly string[]): Promise<IncidentTaskLink[]> {
    if (projectIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(incidentTaskLinks)
      .where(inArray(incidentTaskLinks.projectId, [...projectIds]))
      .orderBy(desc(incidentTaskLinks.lastSeenAt));
    return rows.map(toLink);
  }
}

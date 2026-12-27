import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  liveSessions,
  projectWorkerBudgets,
  type LiveSessionRow,
  type ProjectWorkerBudgetRow,
} from '../db/schema.js';
import type {
  SaveProjectWorkerBudgetRecord,
  TaskWorkerUsage,
  WorkerBudgetRepository,
} from '../../application/worker-budget/WorkerBudgetRepository.js';
import type { LiveSession } from '../../domain/live/LiveSession.js';
import type {
  ModelRoutingConfig,
  ModelRouteRule,
  ProjectWorkerBudget,
  WorkerBudgetAutoStopAction,
} from '../../domain/worker-budget/WorkerBudget.js';

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseAutoStopAction(raw: string): WorkerBudgetAutoStopAction {
  return raw === 'block_only' ? 'block_only' : 'awaiting_clarification';
}

function parseRouteRule(raw: unknown): ModelRouteRule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const tier = rec['tier'];
  const runMode = rec['runMode'];
  if ((tier !== 'fast' && tier !== 'default') || (runMode !== 'quick' && runMode !== 'full')) {
    return undefined;
  }
  return { tier, runMode };
}

function parseModelRouting(raw: string | null): ModelRoutingConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const bug = parseRouteRule(parsed['bug']);
    const feature = parseRouteRule(parsed['feature']);
    const q = parsed['quickMaxChars'];
    const quickMaxChars =
      typeof q === 'number' && Number.isInteger(q) && q > 0 ? q : undefined;
    const result: ModelRoutingConfig = {
      ...(bug ? { bug } : {}),
      ...(feature ? { feature } : {}),
      ...(quickMaxChars !== undefined ? { quickMaxChars } : {}),
    };
    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
}

function toDomainBudget(row: ProjectWorkerBudgetRow): ProjectWorkerBudget {
  return {
    projectId: row.projectId,
    maxCostPerTaskUsd: numOrNull(row.maxCostPerTaskUsd),
    maxAttemptsPerTask: numOrNull(row.maxAttemptsPerTask),
    dailyBudgetUsd: numOrNull(row.dailyBudgetUsd),
    autoStopAction: parseAutoStopAction(row.autoStopAction),
    modelRouting: parseModelRouting(row.modelRoutingJson),
    updatedAt: row.updatedAt ?? null,
  };
}

function toLiveSession(r: LiveSessionRow): LiveSession {
  return {
    id: r.id,
    projectId: r.projectId,
    taskId: r.taskId,
    agentName: r.agentName ?? null,
    attempt: Number(r.attempt),
    status: r.status,
    model: r.model ?? null,
    billedUserId: r.billedUserId ?? null,
    headBefore: r.headBefore ?? null,
    headAfter: r.headAfter ?? null,
    costUsd: numOrNull(r.costUsd),
    tokensIn: numOrNull(r.tokensIn),
    tokensOut: numOrNull(r.tokensOut),
    baseSeq: Number(r.baseSeq),
    lastSeq: Number(r.lastSeq),
    eventCount: Number(r.eventCount),
    startedAt: r.startedAt,
    endedAt: r.endedAt ?? null,
  };
}

export class DrizzleWorkerBudgetRepository implements WorkerBudgetRepository {
  constructor(private readonly db: Database) {}

  async getByProject(projectId: string): Promise<ProjectWorkerBudget | null> {
    const rows = await this.db
      .select()
      .from(projectWorkerBudgets)
      .where(eq(projectWorkerBudgets.projectId, projectId))
      .limit(1);
    const row = rows[0];
    return row ? toDomainBudget(row) : null;
  }

  async upsert(record: SaveProjectWorkerBudgetRecord): Promise<ProjectWorkerBudget> {
    const values = {
      maxCostPerTaskUsd:
        record.maxCostPerTaskUsd === null ? null : record.maxCostPerTaskUsd.toFixed(4),
      maxAttemptsPerTask: record.maxAttemptsPerTask,
      dailyBudgetUsd:
        record.dailyBudgetUsd === null ? null : record.dailyBudgetUsd.toFixed(4),
      autoStopAction: record.autoStopAction,
      modelRoutingJson: record.modelRouting ? JSON.stringify(record.modelRouting) : null,
    };

    await this.db
      .insert(projectWorkerBudgets)
      .values({
        projectId: record.projectId,
        ...values,
      })
      .onDuplicateKeyUpdate({
        set: values,
      });

    const fresh = await this.getByProject(record.projectId);
    if (!fresh) {
      throw new Error('Failed to read back project_worker_budgets after upsert');
    }
    return fresh;
  }

  async getTaskUsage(taskId: string): Promise<TaskWorkerUsage> {
    const rows = await this.db
      .select({
        totalCost: sql<string>`COALESCE(SUM(${liveSessions.costUsd}), 0)`,
        attemptsCount: sql<number>`COUNT(*)`,
      })
      .from(liveSessions)
      .where(eq(liveSessions.taskId, taskId));
    const row = rows[0];
    return {
      totalCostUsd: Number(row?.totalCost ?? 0),
      attemptsCount: Number(row?.attemptsCount ?? 0),
    };
  }

  async getProjectSpendSince(projectId: string, since: Date): Promise<number> {
    const rows = await this.db
      .select({
        totalCost: sql<string>`COALESCE(SUM(${liveSessions.costUsd}), 0)`,
      })
      .from(liveSessions)
      .where(and(eq(liveSessions.projectId, projectId), gte(liveSessions.startedAt, since)));
    return Number(rows[0]?.totalCost ?? 0);
  }

  async listProjectSessionsSince(projectId: string, since: Date): Promise<LiveSession[]> {
    const rows = await this.db
      .select()
      .from(liveSessions)
      .where(and(eq(liveSessions.projectId, projectId), gte(liveSessions.startedAt, since)))
      .orderBy(desc(liveSessions.startedAt));
    return rows.map(toLiveSession);
  }
}

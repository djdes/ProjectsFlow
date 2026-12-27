import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { liveSessions, taskTimeEntries, type TaskTimeEntryRow } from '../db/schema.js';
import type { TimeEntry } from '../../domain/time-tracking/TimeEntry.js';
import type {
  CreateTimeEntryInput,
  LiveSessionCostReader,
  TaskAiCostAggregate,
  TimeEntryRepository,
} from '../../application/time-tracking/TimeEntryRepository.js';

function affected(result: unknown): number {
  return (result as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
}

function toNumber(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toTimeEntry(row: TaskTimeEntryRow): TimeEntry {
  return {
    id: row.id,
    projectId: row.projectId,
    taskId: row.taskId,
    userId: row.userId,
    startedAt: row.startedAt,
    endedAt: row.endedAt ?? null,
    durationSec: Number(row.durationSec),
    note: row.note ?? null,
    hourlyRateKopecks:
      row.hourlyRateKopecks === null || row.hourlyRateKopecks === undefined
        ? null
        : Number(row.hourlyRateKopecks),
    syncedFinanceEntryId: row.syncedFinanceEntryId ?? null,
    createdAt: row.createdAt,
  };
}

export class DrizzleTimeEntryRepository implements TimeEntryRepository, LiveSessionCostReader {
  constructor(private readonly db: Database) {}

  async getById(id: string): Promise<TimeEntry | null> {
    const rows = await this.db
      .select()
      .from(taskTimeEntries)
      .where(eq(taskTimeEntries.id, id))
      .limit(1);
    return rows[0] ? toTimeEntry(rows[0]) : null;
  }

  async findRunningByUser(userId: string): Promise<TimeEntry[]> {
    const rows = await this.db
      .select()
      .from(taskTimeEntries)
      .where(and(eq(taskTimeEntries.userId, userId), isNull(taskTimeEntries.endedAt)))
      .orderBy(desc(taskTimeEntries.startedAt));
    return rows.map(toTimeEntry);
  }

  async listByTask(taskId: string): Promise<TimeEntry[]> {
    const rows = await this.db
      .select()
      .from(taskTimeEntries)
      .where(eq(taskTimeEntries.taskId, taskId))
      .orderBy(desc(taskTimeEntries.startedAt));
    return rows.map(toTimeEntry);
  }

  async listByProject(projectId: string): Promise<TimeEntry[]> {
    const rows = await this.db
      .select()
      .from(taskTimeEntries)
      .where(eq(taskTimeEntries.projectId, projectId))
      .orderBy(desc(taskTimeEntries.startedAt));
    return rows.map(toTimeEntry);
  }

  async create(input: CreateTimeEntryInput): Promise<TimeEntry> {
    await this.db.insert(taskTimeEntries).values({
      id: input.id,
      projectId: input.projectId,
      taskId: input.taskId,
      userId: input.userId,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      durationSec: input.durationSec,
      note: input.note,
      hourlyRateKopecks: input.hourlyRateKopecks,
    });
    const fresh = await this.getById(input.id);
    if (!fresh) throw new Error('Failed to read back time entry after insert');
    return fresh;
  }

  async stopEntry(id: string, endedAt: Date, durationSec: number): Promise<TimeEntry | null> {
    await this.db
      .update(taskTimeEntries)
      .set({ endedAt, durationSec })
      .where(and(eq(taskTimeEntries.id, id), isNull(taskTimeEntries.endedAt)));
    return this.getById(id);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db.delete(taskTimeEntries).where(eq(taskTimeEntries.id, id));
    return affected(result) > 0;
  }

  async markSyncedToFinance(entryIds: readonly string[], financeEntryId: string): Promise<number> {
    if (entryIds.length === 0) return 0;
    const result = await this.db
      .update(taskTimeEntries)
      .set({ syncedFinanceEntryId: financeEntryId })
      .where(
        and(
          inArray(taskTimeEntries.id, [...entryIds]),
          isNotNull(taskTimeEntries.endedAt),
          isNull(taskTimeEntries.syncedFinanceEntryId),
        ),
      );
    return affected(result);
  }

  async sumCostForTask(taskId: string): Promise<{ readonly costUsd: number; readonly sessionCount: number }> {
    const rows = await this.db
      .select({
        costUsd: sql<string>`COALESCE(SUM(${liveSessions.costUsd}), 0)`,
        sessionCount: sql<number>`COUNT(*)`,
      })
      .from(liveSessions)
      .where(eq(liveSessions.taskId, taskId));
    return {
      costUsd: toNumber(rows[0]?.costUsd),
      sessionCount: toNumber(rows[0]?.sessionCount),
    };
  }

  async sumCostByTaskForProject(projectId: string): Promise<TaskAiCostAggregate[]> {
    const rows = await this.db
      .select({
        taskId: liveSessions.taskId,
        costUsd: sql<string>`COALESCE(SUM(${liveSessions.costUsd}), 0)`,
        sessionCount: sql<number>`COUNT(*)`,
      })
      .from(liveSessions)
      .where(eq(liveSessions.projectId, projectId))
      .groupBy(liveSessions.taskId);
    return rows.map((row) => ({
      taskId: row.taskId,
      costUsd: toNumber(row.costUsd),
      sessionCount: toNumber(row.sessionCount),
    }));
  }
}

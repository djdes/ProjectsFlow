import { and, asc, eq, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import { replyOperations, backgroundOperations, maxPriorityWaitSec } from '../../domain/ai-prompt/dispatchPolicy.js';
import type { Database } from '../db/index.js';
import type {
  AiPromptJob,
  AiPromptJobMode,
  AiPromptJobStatus,
} from '../../domain/ai-prompt/AiPromptJob.js';
import type {
  AiPromptJobCountByProject,
  AiPromptJobRepository,
  NewAiPromptJobInput,
  PendingAiPromptJob,
} from '../../application/ai-prompt/AiPromptJobRepository.js';
import { AiPromptJobNotInRunningStateError } from '../../domain/ai-prompt/errors.js';
import { idGenerator } from '../id/idGenerator.js';
import { aiPromptJobs, projects, type AiPromptJobRow } from '../db/schema.js';

export class DrizzleAiPromptJobRepository implements AiPromptJobRepository {
  constructor(private readonly db: Database) {}

  async create(input: NewAiPromptJobInput): Promise<AiPromptJob> {
    const id = idGenerator();
    await this.db.insert(aiPromptJobs).values({
      id,
      createdBy: input.createdBy,
      projectId: input.projectId,
      dispatcherUserId: input.dispatcherUserId,
      status: 'queued',
      mode: input.mode,
      sourceId: input.sourceId ?? null,
      operation: input.operation ?? null,
      inputText: input.inputText,
      kbContext: input.kbContext,
    });
    const row = await this.findRowById(id);
    if (!row) throw new Error(`ai_prompt_jobs row ${id} disappeared after insert`);
    return rowToJob(row);
  }

  async findById(id: string): Promise<AiPromptJob | null> {
    const row = await this.findRowById(id);
    return row ? rowToJob(row) : null;
  }

  async listPendingForDispatcher(
    userId: string,
    limit: number,
    opts?: { readonly excludeModes?: readonly AiPromptJobMode[]; readonly fair?: boolean },
  ): Promise<PendingAiPromptJob[]> {
    const excluded = opts?.excludeModes ?? [];
    // LEFT JOIN projects, потому что project_id может быть NULL (Inbox-задачи).
    const rows = await this.db
      .select({
        jobId: aiPromptJobs.id,
        ...(opts?.fair ? {
          oldestMs: sql<number>`GREATEST(0, TIMESTAMPDIFF(MICROSECOND, MIN(${aiPromptJobs.createdAt}) OVER (), CURRENT_TIMESTAMP(3)) DIV 1000)`.mapWith(Number),
          queuedCount: sql<number>`COUNT(*) OVER ()`.mapWith(Number),
        } : {}),
        projectId: aiPromptJobs.projectId,
        projectName: projects.name,
        sourceId: aiPromptJobs.sourceId,
        operation: aiPromptJobs.operation,
        mode: aiPromptJobs.mode,
        createdAt: aiPromptJobs.createdAt,
      })
      .from(aiPromptJobs)
      .leftJoin(projects, eq(projects.id, aiPromptJobs.projectId))
      .where(
        and(
          eq(aiPromptJobs.dispatcherUserId, userId),
          eq(aiPromptJobs.status, 'queued'),
          excluded.length > 0 ? notInArray(aiPromptJobs.mode, [...excluded]) : undefined,
        ),
      )
      // Aging above every class bounds starvation, including a one-slot pool.
      // Only a trusted, server-mapped operation can change scheduling priority.
      .orderBy(...(opts?.fair ? [
        sql`CASE
          WHEN TIMESTAMPDIFF(SECOND, ${aiPromptJobs.createdAt}, CURRENT_TIMESTAMP) >= ${maxPriorityWaitSec} THEN 0
          WHEN ${inArray(aiPromptJobs.operation, [...replyOperations])} THEN 1
          WHEN ${inArray(aiPromptJobs.operation, [...backgroundOperations])} THEN 3
          ELSE 2 END`,
        asc(aiPromptJobs.createdAt), asc(aiPromptJobs.id),
      ] : [asc(aiPromptJobs.createdAt)]))
      .limit(limit);

    return rows.map((r) => ({
      id: r.jobId,
      ...(opts?.fair ? { oldestMs: r.oldestMs, queuedCount: r.queuedCount } : {}),
      projectId: r.projectId ?? null,
      projectName: r.projectName ?? null,
      sourceId: r.sourceId,
      operation: r.operation,
      mode: r.mode,
      createdAt: r.createdAt,
    }));
  }

  async listQueued(input: {
    readonly modes: readonly AiPromptJobMode[];
    readonly limit: number;
  }): Promise<AiPromptJob[]> {
    if (input.modes.length === 0 || input.limit <= 0) return [];
    // Omit heavy MEDIUMTEXT blobs (inputText, kbContext, improvedText, error) during queue
    // polling — claimById() reads the full row only for jobs that are actually claimed.
    const rows = await this.db
      .select({
        id: aiPromptJobs.id,
        createdBy: aiPromptJobs.createdBy,
        projectId: aiPromptJobs.projectId,
        dispatcherUserId: aiPromptJobs.dispatcherUserId,
        status: aiPromptJobs.status,
        mode: aiPromptJobs.mode,
        claimedAt: aiPromptJobs.claimedAt,
        finishedAt: aiPromptJobs.finishedAt,
        createdAt: aiPromptJobs.createdAt,
        updatedAt: aiPromptJobs.updatedAt,
      })
      .from(aiPromptJobs)
      .where(and(eq(aiPromptJobs.status, 'queued'), inArray(aiPromptJobs.mode, [...input.modes])))
      .orderBy(asc(aiPromptJobs.createdAt))
      .limit(input.limit);
    return rows.map((row) => ({
      id: row.id,
      createdBy: row.createdBy,
      projectId: row.projectId ?? null,
      dispatcherUserId: row.dispatcherUserId,
      status: row.status,
      mode: row.mode,
      inputText: '',
      kbContext: null,
      improvedText: null,
      error: null,
      claimedAt: row.claimedAt ?? null,
      finishedAt: row.finishedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async countPendingByProjectForDispatcher(userId: string): Promise<AiPromptJobCountByProject> {
    // GROUP BY project_id с NULL'ами — MariaDB трактует NULL как отдельную группу.
    const rows = await this.db
      .select({
        projectId: aiPromptJobs.projectId,
        count: sql<number>`COUNT(*)`,
      })
      .from(aiPromptJobs)
      .where(
        and(eq(aiPromptJobs.dispatcherUserId, userId), eq(aiPromptJobs.status, 'queued')),
      )
      .groupBy(aiPromptJobs.projectId);

    return rows.map((r) => ({
      projectId: r.projectId ?? null,
      count: Number(r.count),
    }));
  }

  async claimById(jobId: string, runId?: string): Promise<AiPromptJob | null> {
    const result = await this.db
      .update(aiPromptJobs)
      .set({ status: 'running', runId: runId ?? null, claimedAt: sql`CURRENT_TIMESTAMP` })
      .where(and(eq(aiPromptJobs.id, jobId), eq(aiPromptJobs.status, 'queued')));
    // Drizzle MySQL2 возвращает [ResultSetHeader, FieldPacket[]] для UPDATE —
    // tuple, не объект. См. DrizzleTaskRepository.delete на правильный паттерн.
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    if (affected === 0) return null;
    return this.findById(jobId);
  }

  async complete(input: {
    expectedRunId?: string | null;
    id: string;
    status: Extract<AiPromptJobStatus, 'succeeded' | 'failed' | 'cancelled'>;
    improvedText: string | null;
    error: string | null;
    costUsd?: number | null;
    tokensIn?: number | null;
    tokensOut?: number | null;
  }): Promise<void> {
    // Cleanup or another completion can win after the application read. Only one write may win.
    const expected = input.expectedRunId;
    const result = await this.db
      .update(aiPromptJobs)
      .set({
        status: input.status,
        improvedText: input.improvedText,
        error: input.error,
        // DECIMAL принимает строку; null остаётся null.
        costUsd: input.costUsd == null ? null : String(input.costUsd),
        tokensIn: input.tokensIn ?? null,
        tokensOut: input.tokensOut ?? null,
        finishedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(
        eq(aiPromptJobs.id, input.id),
        expected !== undefined ? eq(aiPromptJobs.status, 'running') : undefined,
        expected === undefined
          ? undefined
          : expected === null ? isNull(aiPromptJobs.runId) : eq(aiPromptJobs.runId, expected),
      ));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    if (expected !== undefined && affected === 0) {
      const current = await this.findById(input.id);
      throw new AiPromptJobNotInRunningStateError(input.id, current?.status ?? 'missing');
    }
  }

  async cancelStale(input: {
    olderThan: Date;
    reason: string;
    statuses: ReadonlyArray<Extract<AiPromptJobStatus, 'queued' | 'running'>>;
    modes: ReadonlyArray<AiPromptJobMode>;
  }): Promise<number> {
    if (input.modes.length === 0) return 0;
    const result = await this.db
      .update(aiPromptJobs)
      .set({
        status: 'cancelled',
        error: input.reason,
        finishedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          inArray(aiPromptJobs.status, [...input.statuses] as AiPromptJobStatus[]),
          inArray(aiPromptJobs.mode, [...input.modes] as AiPromptJobMode[]),
          lt(aiPromptJobs.createdAt, input.olderThan),
        ),
      );
    return (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
  }

  async deleteTerminal(input: { olderThan: Date }): Promise<number> {
    const result = await this.db
      .delete(aiPromptJobs)
      .where(
        and(
          inArray(aiPromptJobs.status, ['succeeded', 'failed', 'cancelled'] as AiPromptJobStatus[]),
          lt(aiPromptJobs.createdAt, input.olderThan),
        ),
      );
    return (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
  }

  private async findRowById(id: string): Promise<AiPromptJobRow | undefined> {
    const [row] = await this.db
      .select()
      .from(aiPromptJobs)
      .where(eq(aiPromptJobs.id, id))
      .limit(1);
    return row;
  }
}

function rowToJob(row: AiPromptJobRow): AiPromptJob {
  return {
    id: row.id,
    createdBy: row.createdBy,
    projectId: row.projectId ?? null,
    dispatcherUserId: row.dispatcherUserId,
    status: row.status,
    mode: row.mode,
    sourceId: row.sourceId,
    operation: row.operation,
    runId: row.runId,
    inputText: row.inputText,
    kbContext: row.kbContext ?? null,
    improvedText: row.improvedText ?? null,
    error: row.error ?? null,
    claimedAt: row.claimedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}


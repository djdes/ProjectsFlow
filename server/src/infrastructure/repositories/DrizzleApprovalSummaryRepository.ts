import { eq } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { approvalSummaries } from '../db/schema.js';
import type { ApprovalSummaryRepository } from '../../application/approval-summary/ApprovalSummaryRepository.js';
import {
  normalizeApprovalChecklist,
  normalizeApprovalScreenshots,
  type ApprovalPrInfo,
  type StoredApprovalSummary,
} from '../../domain/approval-summary/ApprovalSummary.js';

export class DrizzleApprovalSummaryRepository implements ApprovalSummaryRepository {
  constructor(private readonly db: Database) {}

  async find(taskId: string): Promise<StoredApprovalSummary | null> {
    const rows = await this.db
      .select()
      .from(approvalSummaries)
      .where(eq(approvalSummaries.taskId, taskId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const pr: ApprovalPrInfo | null =
      row.prNumber != null && row.prUrl
        ? {
            number: Number(row.prNumber),
            url: row.prUrl,
            branch: row.prBranch ?? null,
            state: null,
            mergeable: null,
          }
        : null;
    return {
      taskId: row.taskId,
      inputHash: row.inputHash,
      summary: row.summary,
      checklist: normalizeApprovalChecklist(parseJsonSafe(row.checklistJson)),
      screenshots: normalizeApprovalScreenshots(parseJsonSafe(row.screenshotsJson)),
      pr,
      generatedAt: row.generatedAt,
    };
  }

  async save(summary: StoredApprovalSummary): Promise<void> {
    const checklistJson = summary.checklist.length > 0 ? JSON.stringify(summary.checklist) : null;
    const screenshotsJson = summary.screenshots.length > 0 ? JSON.stringify(summary.screenshots) : null;
    const prNumber = summary.pr?.number ?? null;
    const prUrl = summary.pr?.url ?? null;
    const prBranch = summary.pr?.branch ?? null;
    await this.db
      .insert(approvalSummaries)
      .values({
        taskId: summary.taskId,
        inputHash: summary.inputHash,
        summary: summary.summary,
        checklistJson,
        screenshotsJson,
        prNumber,
        prUrl,
        prBranch,
        generatedAt: summary.generatedAt,
      })
      .onDuplicateKeyUpdate({
        set: {
          inputHash: summary.inputHash,
          summary: summary.summary,
          checklistJson,
          screenshotsJson,
          prNumber,
          prUrl,
          prBranch,
          generatedAt: summary.generatedAt,
        },
      });
  }
}

function parseJsonSafe(raw: string | null | undefined): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

import type { ApprovalPrInfo, ApprovalSummary } from '@/domain/approval/ApprovalSummary';
import type { Task } from '@/domain/task/Task';
import type { TaskComment } from '@/domain/task/TaskComment';

export type MergePrMethod = 'squash' | 'merge' | 'rebase';

export type AcceptAndMergeTaskPrResult = {
  readonly task: Task;
  readonly comment: TaskComment;
  readonly pr: ApprovalPrInfo;
  readonly mergeSha: string | null;
};

export interface ApprovalSummaryRepository {
  /** GET /projects/:projectId/tasks/:taskId/approval-summary — сводка, чек-лист, скриншоты, PR. */
  get(projectId: string, taskId: string): Promise<ApprovalSummary>;
  /** POST /projects/:projectId/tasks/:taskId/approval/accept-and-merge — смержить PR и принять задачу. */
  acceptAndMerge(
    projectId: string,
    taskId: string,
    options?: { readonly prNumber?: number; readonly mergeMethod?: MergePrMethod },
  ): Promise<AcceptAndMergeTaskPrResult>;
}

import type {
  AcceptAndMergeTaskPrResult,
  ApprovalSummaryRepository,
  MergePrMethod,
} from './ApprovalSummaryRepository';
import type { LoadApprovalSummary } from './LoadApprovalSummary';

export type AcceptAndMergeTaskPrInput = {
  readonly projectId: string;
  readonly taskId: string;
  readonly prNumber?: number;
  readonly mergeMethod?: MergePrMethod;
};

export class AcceptAndMergeTaskPr {
  constructor(
    private readonly repo: ApprovalSummaryRepository,
    private readonly summaryCache?: Pick<LoadApprovalSummary, 'invalidate'>,
  ) {}

  async execute(input: AcceptAndMergeTaskPrInput): Promise<AcceptAndMergeTaskPrResult> {
    const result = await this.repo.acceptAndMerge(input.projectId, input.taskId, {
      ...(input.prNumber !== undefined ? { prNumber: input.prNumber } : {}),
      ...(input.mergeMethod !== undefined ? { mergeMethod: input.mergeMethod } : {}),
    });
    this.summaryCache?.invalidate(input.projectId, input.taskId);
    return result;
  }
}

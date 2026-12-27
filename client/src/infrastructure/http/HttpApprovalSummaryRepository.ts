import type {
  AcceptAndMergeTaskPrResult,
  ApprovalSummaryRepository,
  MergePrMethod,
} from '@/application/approval/ApprovalSummaryRepository';
import type {
  ApprovalChecklistItem,
  ApprovalChecklistStatus,
  ApprovalPrInfo,
  ApprovalPrState,
  ApprovalScreenshotPair,
  ApprovalScreenshotViewport,
  ApprovalSummary,
} from '@/domain/approval/ApprovalSummary';
import { httpClient } from './httpClient';
import { commentFromDto, fromDto, type CommentDto, type TaskDto } from './HttpTaskRepository';

type ChecklistItemDto = {
  requirement?: unknown;
  status?: unknown;
  evidence?: unknown;
};

type ScreenshotPairDto = {
  viewport?: unknown;
  label?: unknown;
  beforeUrl?: unknown;
  afterUrl?: unknown;
};

type PrInfoDto = {
  number?: unknown;
  url?: unknown;
  branch?: unknown;
  state?: unknown;
  mergeable?: unknown;
};

type ApprovalSummaryDto = {
  summary: string | null;
  generatedAt: string | null;
  checklist?: ChecklistItemDto[];
  screenshots?: ScreenshotPairDto[];
  pr?: PrInfoDto | null;
};

type AcceptAndMergeResponseDto = {
  task: TaskDto;
  comment: CommentDto;
  pr: PrInfoDto;
  mergeSha: string | null;
};

function mapChecklist(raw: ChecklistItemDto[] | undefined): ApprovalChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ApprovalChecklistItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const requirement = typeof item.requirement === 'string' ? item.requirement.trim() : '';
    if (!requirement) continue;
    const status: ApprovalChecklistStatus =
      item.status === 'met' || item.status === 'partial' || item.status === 'missing'
        ? item.status
        : 'partial';
    const evidence = typeof item.evidence === 'string' ? item.evidence.trim() : '';
    out.push({ requirement, status, evidence });
  }
  return out;
}

function mapScreenshots(raw: ScreenshotPairDto[] | undefined): ApprovalScreenshotPair[] {
  if (!Array.isArray(raw)) return [];
  const out: ApprovalScreenshotPair[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const viewport: ApprovalScreenshotViewport = item.viewport === 'mobile' ? 'mobile' : 'desktop';
    const label =
      typeof item.label === 'string' && item.label.trim()
        ? item.label.trim()
        : viewport === 'mobile'
          ? 'Мобильный'
          : 'Десктоп';
    const beforeUrl = typeof item.beforeUrl === 'string' && item.beforeUrl.trim() ? item.beforeUrl.trim() : null;
    const afterUrl = typeof item.afterUrl === 'string' && item.afterUrl.trim() ? item.afterUrl.trim() : null;
    if (!beforeUrl && !afterUrl) continue;
    out.push({ viewport, label, beforeUrl, afterUrl });
  }
  return out;
}

function mapPr(raw: PrInfoDto | null | undefined): ApprovalPrInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const num = typeof raw.number === 'number' ? raw.number : Number(raw.number);
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!Number.isSafeInteger(num) || num <= 0 || !url) return null;
  const state: ApprovalPrState | null =
    raw.state === 'open' || raw.state === 'closed' || raw.state === 'merged' ? raw.state : null;
  return {
    number: num,
    url,
    branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch.trim() : null,
    state,
    mergeable: typeof raw.mergeable === 'boolean' ? raw.mergeable : null,
  };
}

export class HttpApprovalSummaryRepository implements ApprovalSummaryRepository {
  constructor(private readonly client: Pick<typeof httpClient, 'get' | 'post'> = httpClient) {}

  async get(projectId: string, taskId: string): Promise<ApprovalSummary> {
    const dto = await this.client.get<ApprovalSummaryDto>(
      `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/approval-summary`,
    );
    const summary = typeof dto?.summary === 'string' && dto.summary.trim() ? dto.summary : null;
    return {
      summary,
      generatedAt: summary && dto.generatedAt ? new Date(dto.generatedAt) : null,
      checklist: mapChecklist(dto?.checklist),
      screenshots: mapScreenshots(dto?.screenshots),
      pr: mapPr(dto?.pr),
    };
  }

  async acceptAndMerge(
    projectId: string,
    taskId: string,
    options?: { readonly prNumber?: number; readonly mergeMethod?: MergePrMethod },
  ): Promise<AcceptAndMergeTaskPrResult> {
    const dto = await this.client.post<AcceptAndMergeResponseDto>(
      `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/approval/accept-and-merge`,
      options ?? {},
    );
    const pr = mapPr(dto.pr);
    if (!pr) throw new Error('Некорректный ответ сервера о Pull Request');
    return {
      task: fromDto(dto.task),
      comment: commentFromDto(dto.comment),
      pr,
      mergeSha: typeof dto.mergeSha === 'string' ? dto.mergeSha : null,
    };
  }
}

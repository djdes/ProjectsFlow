// ИИ-сводка «что сделано», чек-лист требований против диффа, скриншоты «до/после» и связанный PR
// по задаче на утверждении (db/186, db/201).

export type ApprovalChecklistStatus = 'met' | 'partial' | 'missing';

export type ApprovalChecklistItem = {
  readonly requirement: string;
  readonly status: ApprovalChecklistStatus;
  readonly evidence: string;
};

export type ApprovalScreenshotViewport = 'desktop' | 'mobile';

export type ApprovalScreenshotPair = {
  readonly viewport: ApprovalScreenshotViewport;
  readonly label: string;
  readonly beforeUrl: string | null;
  readonly afterUrl: string | null;
};

export type ApprovalPrState = 'open' | 'closed' | 'merged';

export type ApprovalPrInfo = {
  readonly number: number;
  readonly url: string;
  readonly branch: string | null;
  readonly state: ApprovalPrState | null;
  readonly mergeable: boolean | null;
};

export type ApprovalSummary = {
  readonly summary: string | null;
  readonly generatedAt: Date | null;
  readonly checklist: readonly ApprovalChecklistItem[];
  readonly screenshots: readonly ApprovalScreenshotPair[];
  readonly pr: ApprovalPrInfo | null;
};

export const EMPTY_APPROVAL_SUMMARY: ApprovalSummary = {
  summary: null,
  generatedAt: null,
  checklist: [],
  screenshots: [],
  pr: null,
};

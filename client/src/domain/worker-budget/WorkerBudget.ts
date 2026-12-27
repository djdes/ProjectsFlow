export type WorkerBudgetAutoStopAction = 'awaiting_clarification' | 'block_only';

export type WorkerModelTier = 'fast' | 'default';

export type WorkerRunMode = 'quick' | 'full';

export type ModelRouteRule = {
  readonly tier: WorkerModelTier;
  readonly runMode: WorkerRunMode;
};

export type ModelRoutingConfig = {
  readonly bug?: ModelRouteRule;
  readonly feature?: ModelRouteRule;
  readonly quickMaxChars?: number;
};

export type ProjectWorkerBudget = {
  readonly projectId: string;
  readonly maxCostPerTaskUsd: number | null;
  readonly maxAttemptsPerTask: number | null;
  readonly dailyBudgetUsd: number | null;
  readonly autoStopAction: WorkerBudgetAutoStopAction;
  readonly modelRouting: ModelRoutingConfig | null;
  readonly updatedAt: Date | null;
};

export type SaveWorkerBudgetPayload = {
  readonly maxCostPerTaskUsd: number | null;
  readonly maxAttemptsPerTask: number | null;
  readonly dailyBudgetUsd: number | null;
  readonly autoStopAction: WorkerBudgetAutoStopAction;
  readonly modelRouting: ModelRoutingConfig | null;
};

export type DailySpendPoint = {
  readonly date: string;
  readonly spendUsd: number;
  readonly sessionsCount: number;
};

export type WorkerAnalyticsWindow = 7 | 30 | 90;

export type ProjectWorkerAnalytics = {
  readonly days: number;
  readonly firstPassAcceptanceRatePct: number;
  readonly reworkRatePct: number;
  readonly avgCostPerTaskUsd: number;
  readonly avgDurationSecPerTask: number;
  readonly totalSpendUsd: number;
  readonly totalSessionsCount: number;
  readonly totalAiTasksCount: number;
  readonly aiCompletedCount: number;
  readonly humanCompletedCount: number;
  readonly dailySpendTrend: readonly DailySpendPoint[];
};

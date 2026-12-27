import type { LlmModelTier } from '../llm/LlmSettings.js';
import type { RunMode, TaskStatus, TaskType } from '../task/Task.js';
import type { LiveSessionStatus } from '../live/LiveSession.js';

export type WorkerBudgetAutoStopAction = 'awaiting_clarification' | 'block_only';

export type ModelRouteRule = {
  readonly tier: LlmModelTier;
  readonly runMode: RunMode;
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

export function defaultProjectWorkerBudget(projectId: string): ProjectWorkerBudget {
  return {
    projectId,
    maxCostPerTaskUsd: null,
    maxAttemptsPerTask: null,
    dailyBudgetUsd: null,
    autoStopAction: 'awaiting_clarification',
    modelRouting: null,
    updatedAt: null,
  };
}

export type TaskBudgetBlockReason =
  | 'task_cost_limit'
  | 'task_attempts_limit'
  | 'daily_budget_limit';

export type TaskBudgetUsageSnapshot = {
  readonly taskCostUsd: number;
  readonly taskAttempts: number;
  readonly projectTodayCostUsd: number;
};

export type TaskBudgetGuardResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: TaskBudgetBlockReason;
      readonly message: string;
    };

export type RecommendedModelRoute = {
  readonly tier: LlmModelTier;
  readonly runMode: RunMode;
  readonly source: 'task_type' | 'quick_max_chars' | 'default';
};

export type ModelRoutingTaskInput = {
  readonly taskType?: TaskType | null;
  readonly description?: string | null;
  readonly runMode?: RunMode | null;
};

export type WorkerAnalyticsSessionInput = {
  readonly taskId: string;
  readonly status: LiveSessionStatus;
  readonly costUsd: number | null;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly attempt?: number;
};

export type WorkerAnalyticsTaskInput = {
  readonly id: string;
  readonly status: TaskStatus;
  readonly updatedAt?: Date;
};

export type DailySpendPoint = {
  readonly date: string;
  readonly spendUsd: number;
  readonly sessionsCount: number;
};

export type WorkerAnalyticsMetrics = {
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

export class WorkerBudgetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkerBudgetValidationError';
  }
}

export class WorkerBudgetExceededError extends Error {
  constructor(
    public readonly reason: TaskBudgetBlockReason,
    message: string,
  ) {
    super(message);
    this.name = 'WorkerBudgetExceededError';
  }
}

function formatUsd(value: number): string {
  return value.toFixed(2);
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Pure policy evaluator checking per-task cost, per-task attempts, and daily project spend.
 */
export function evaluateTaskBudgetGuard(
  policy: Pick<
    ProjectWorkerBudget,
    'maxCostPerTaskUsd' | 'maxAttemptsPerTask' | 'dailyBudgetUsd'
  > | null,
  usage: TaskBudgetUsageSnapshot,
): TaskBudgetGuardResult {
  if (!policy) return { allowed: true };

  if (
    policy.maxCostPerTaskUsd !== null &&
    usage.taskCostUsd >= policy.maxCostPerTaskUsd
  ) {
    return {
      allowed: false,
      reason: 'task_cost_limit',
      message: `Превышен лимит стоимости на задачу: потрачено $${formatUsd(usage.taskCostUsd)} из $${formatUsd(policy.maxCostPerTaskUsd)}.`,
    };
  }

  if (
    policy.maxAttemptsPerTask !== null &&
    usage.taskAttempts >= policy.maxAttemptsPerTask
  ) {
    return {
      allowed: false,
      reason: 'task_attempts_limit',
      message: `Достигнут лимит попыток воркера на задачу: ${usage.taskAttempts} из ${policy.maxAttemptsPerTask}.`,
    };
  }

  if (
    policy.dailyBudgetUsd !== null &&
    usage.projectTodayCostUsd >= policy.dailyBudgetUsd
  ) {
    return {
      allowed: false,
      reason: 'daily_budget_limit',
      message: `Исчерпан дневной бюджет проекта на воркер: потрачено $${formatUsd(usage.projectTodayCostUsd)} из $${formatUsd(policy.dailyBudgetUsd)}.`,
    };
  }

  return { allowed: true };
}

/**
 * Resolves recommended model tier and worker run mode based on project routing rules and task attributes.
 */
export function resolveRecommendedModelRoute(
  policy: Pick<ProjectWorkerBudget, 'modelRouting'> | null | undefined,
  task: ModelRoutingTaskInput,
): RecommendedModelRoute {
  const routing = policy?.modelRouting ?? null;

  if (task.taskType === 'bug' && routing?.bug) {
    return {
      tier: routing.bug.tier,
      runMode: routing.bug.runMode,
      source: 'task_type',
    };
  }

  if (task.taskType === 'feature' && routing?.feature) {
    return {
      tier: routing.feature.tier,
      runMode: routing.feature.runMode,
      source: 'task_type',
    };
  }

  if (routing?.quickMaxChars !== undefined && routing.quickMaxChars > 0) {
    const descLen = (task.description ?? '').trim().length;
    if (descLen > 0 && descLen <= routing.quickMaxChars) {
      return {
        tier: 'fast',
        runMode: 'quick',
        source: 'quick_max_chars',
      };
    }
    return {
      tier: 'default',
      runMode: 'full',
      source: 'quick_max_chars',
    };
  }

  return {
    tier: 'default',
    runMode: task.runMode ?? 'quick',
    source: 'default',
  };
}

/**
 * Computes worker efficiency and spend analytics from project live sessions and tasks.
 */
export function computeWorkerAnalytics(
  sessions: readonly WorkerAnalyticsSessionInput[],
  tasks: readonly WorkerAnalyticsTaskInput[],
): WorkerAnalyticsMetrics {
  const sessionsByTask = new Map<string, WorkerAnalyticsSessionInput[]>();
  const dailyMap = new Map<string, { spendUsd: number; sessionsCount: number }>();

  let totalSpendUsd = 0;

  for (const session of sessions) {
    const list = sessionsByTask.get(session.taskId);
    if (list) list.push(session);
    else sessionsByTask.set(session.taskId, [session]);

    const cost = session.costUsd !== null && Number.isFinite(session.costUsd) ? session.costUsd : 0;
    totalSpendUsd += cost;

    const dateKey = session.startedAt.toISOString().slice(0, 10);
    const day = dailyMap.get(dateKey);
    if (day) {
      day.spendUsd += cost;
      day.sessionsCount += 1;
    } else {
      dailyMap.set(dateKey, { spendUsd: cost, sessionsCount: 1 });
    }
  }

  const taskById = new Map<string, WorkerAnalyticsTaskInput>();
  for (const t of tasks) {
    taskById.set(t.id, t);
  }

  let evaluatedTasksCount = 0;
  let firstPassAcceptedCount = 0;
  let reworkTasksCount = 0;
  let tasksWithDurationCount = 0;
  let totalTaskDurationSec = 0;

  for (const [taskId, taskSessions] of sessionsByTask) {
    const finished = taskSessions.filter((s) => s.status !== 'running');
    if (finished.length > 0) {
      evaluatedTasksCount += 1;
      const task = taskById.get(taskId);
      const taskAcceptedStatus =
        !task || task.status === 'done' || task.status === 'pending_approval';
      if (finished.length === 1 && finished[0]!.status === 'completed' && taskAcceptedStatus) {
        firstPassAcceptedCount += 1;
      }
      if (finished.length > 1) {
        reworkTasksCount += 1;
      }
    }

    let taskDurationSec = 0;
    let hasEndedSession = false;
    for (const s of taskSessions) {
      if (s.endedAt !== null) {
        hasEndedSession = true;
        const diffSec = (s.endedAt.getTime() - s.startedAt.getTime()) / 1000;
        if (diffSec > 0) taskDurationSec += diffSec;
      }
    }
    if (hasEndedSession) {
      tasksWithDurationCount += 1;
      totalTaskDurationSec += taskDurationSec;
    }
  }

  let aiCompletedCount = 0;
  let humanCompletedCount = 0;
  for (const task of tasks) {
    if (task.status !== 'done') continue;
    const taskSessions = sessionsByTask.get(task.id);
    const completedByAi =
      taskSessions !== undefined && taskSessions.some((s) => s.status === 'completed');
    if (completedByAi) {
      aiCompletedCount += 1;
    } else {
      humanCompletedCount += 1;
    }
  }

  const totalAiTasksCount = sessionsByTask.size;
  const firstPassAcceptanceRatePct =
    evaluatedTasksCount > 0 ? roundTo((firstPassAcceptedCount / evaluatedTasksCount) * 100, 1) : 0;
  const reworkRatePct =
    evaluatedTasksCount > 0 ? roundTo((reworkTasksCount / evaluatedTasksCount) * 100, 1) : 0;
  const avgCostPerTaskUsd =
    totalAiTasksCount > 0 ? roundTo(totalSpendUsd / totalAiTasksCount, 4) : 0;
  const avgDurationSecPerTask =
    tasksWithDurationCount > 0 ? roundTo(totalTaskDurationSec / tasksWithDurationCount, 1) : 0;

  const dailySpendTrend: DailySpendPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({
      date,
      spendUsd: roundTo(agg.spendUsd, 4),
      sessionsCount: agg.sessionsCount,
    }));

  return {
    firstPassAcceptanceRatePct,
    reworkRatePct,
    avgCostPerTaskUsd,
    avgDurationSecPerTask,
    totalSpendUsd: roundTo(totalSpendUsd, 4),
    totalSessionsCount: sessions.length,
    totalAiTasksCount,
    aiCompletedCount,
    humanCompletedCount,
    dailySpendTrend,
  };
}

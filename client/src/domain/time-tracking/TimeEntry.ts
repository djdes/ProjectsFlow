// Клиентская доменная модель учёта времени по задачам (0 deps на React/HTTP/DOM).

export type TimeEntry = {
  readonly id: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly userId: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly durationSec: number;
  readonly note: string | null;
  readonly hourlyRateKopecks: number | null;
  readonly syncedFinanceEntryId: string | null;
  readonly createdAt: Date;
};

export type TaskTimeEntryView = TimeEntry & {
  readonly userDisplayName: string;
  readonly effectiveDurationSec: number;
  readonly costKopecks: number;
};

export type TaskTimeSummary = {
  readonly projectId: string;
  readonly taskId: string;
  readonly entries: readonly TaskTimeEntryView[];
  readonly activeEntry: TaskTimeEntryView | null;
  readonly totalHumanSeconds: number;
  readonly totalHumanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly aiCostKopecks: number;
  readonly aiSessionCount: number;
  readonly totalCostKopecks: number;
  readonly usdToRubRate: number;
};

export type ProjectTaskCostBreakdown = {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly humanSeconds: number;
  readonly humanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly aiCostKopecks: number;
  readonly totalCostKopecks: number;
  readonly unsyncedSeconds: number;
  readonly unsyncedCostKopecks: number;
};

export type ProjectCostBreakdown = {
  readonly projectId: string;
  readonly totalHumanSeconds: number;
  readonly totalHumanCostKopecks: number;
  readonly totalAiCostUsd: number;
  readonly totalAiCostKopecks: number;
  readonly totalCostKopecks: number;
  readonly unsyncedSeconds: number;
  readonly unsyncedEntryCount: number;
  readonly unsyncedCostKopecks: number;
  readonly usdToRubRate: number;
  readonly tasks: readonly ProjectTaskCostBreakdown[];
};

export type SyncTimeToFinanceResult = {
  readonly syncedEntryCount: number;
  readonly syncedSeconds: number;
  readonly amountKopecks: number;
  readonly financeExpenseId: string | null;
};

/**
 * Формат бегущего таймера: MM:SS (или H:MM:SS, если прошёл час и больше).
 */
export function formatTimerClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function splitHoursMinutes(totalSeconds: number): { readonly hours: number; readonly minutes: number } {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const totalMinutes = Math.floor(safe / 60);
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
}

export function secondsToHoursDecimal(totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return 0;
  return Math.round((totalSeconds / 3600) * 100) / 100;
}

export function computeLiveLaborCostKopecks(
  durationSec: number,
  hourlyRateKopecks: number | null,
): number {
  if (!hourlyRateKopecks || hourlyRateKopecks <= 0 || durationSec <= 0) return 0;
  return Math.round((durationSec / 3600) * hourlyRateKopecks);
}

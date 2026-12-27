// Учёт времени по задачам: чистая доменная модель и расчёт себестоимости (люди + AI).
// Денежные суммы в рублях хранятся и считаются целыми копейками.

export const WORKING_HOURS_PER_MONTH = 160;
export const DEFAULT_USD_TO_RUB_RATE = 95;
export const MAX_NOTE_LENGTH = 300;
export const MAX_MANUAL_DURATION_SEC = 744 * 3600; // 31 сутки

export type TimeEntry = {
  readonly id: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly userId: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null; // null = активный запущенный таймер
  readonly durationSec: number;
  readonly note: string | null;
  readonly hourlyRateKopecks: number | null;
  readonly syncedFinanceEntryId: string | null;
  readonly createdAt: Date;
};

export type TaskTrueCost = {
  readonly humanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly aiCostKopecks: number;
  readonly totalCostKopecks: number;
  readonly usdToRubRate: number;
};

/**
 * Переводит месячный оклад сотрудника (в копейках) в часовую ставку (в копейках)
 * из расчёта стандартных 160 рабочих часов в месяц.
 */
export function monthlySalaryToHourlyRateKopecks(monthlySalaryKopecks: number): number {
  if (!Number.isFinite(monthlySalaryKopecks) || monthlySalaryKopecks <= 0) return 0;
  return Math.round(monthlySalaryKopecks / WORKING_HOURS_PER_MONTH);
}

/**
 * Вычисляет фактическую длительность записи в секундах.
 * Для активного таймера (`endedAt === null`) считает elapsed от `startedAt` до `now`.
 * Для завершённой записи возвращает сохранённое `durationSec` (или разницу `endedAt - startedAt`, если `durationSec === 0`).
 */
export function computeEntryDurationSec(
  entry: Pick<TimeEntry, 'startedAt' | 'endedAt' | 'durationSec'>,
  now: Date = new Date(),
): number {
  if (entry.endedAt === null) {
    const diffMs = now.getTime() - entry.startedAt.getTime();
    return diffMs > 0 ? Math.floor(diffMs / 1000) : 0;
  }
  if (Number.isFinite(entry.durationSec) && entry.durationSec > 0) {
    return Math.round(entry.durationSec);
  }
  const diffMs = entry.endedAt.getTime() - entry.startedAt.getTime();
  return diffMs > 0 ? Math.floor(diffMs / 1000) : 0;
}

/**
 * Стоимость затраченного времени сотрудника в копейках (целое).
 */
export function computeLaborCostKopecks(
  durationSec: number,
  hourlyRateKopecks: number | null | undefined,
): number {
  if (
    !Number.isFinite(durationSec) ||
    durationSec <= 0 ||
    hourlyRateKopecks === null ||
    hourlyRateKopecks === undefined ||
    !Number.isFinite(hourlyRateKopecks) ||
    hourlyRateKopecks <= 0
  ) {
    return 0;
  }
  return Math.round((durationSec / 3600) * hourlyRateKopecks);
}

/**
 * Полная себестоимость задачи: труд людей (в копейках) + расходы AI-воркеров (USD → копейки).
 */
export function computeTaskTrueCost(input: {
  readonly humanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly usdToRubRate?: number;
}): TaskTrueCost {
  const rate =
    input.usdToRubRate !== undefined &&
    Number.isFinite(input.usdToRubRate) &&
    input.usdToRubRate > 0
      ? input.usdToRubRate
      : DEFAULT_USD_TO_RUB_RATE;
  const humanCostKopecks =
    Number.isFinite(input.humanCostKopecks) && input.humanCostKopecks > 0
      ? Math.round(input.humanCostKopecks)
      : 0;
  const rawAiUsd =
    Number.isFinite(input.aiCostUsd) && input.aiCostUsd > 0 ? input.aiCostUsd : 0;
  const aiCostUsd = Math.round(rawAiUsd * 10000) / 10000;
  const aiCostKopecks = Math.round(rawAiUsd * rate * 100);
  return {
    humanCostKopecks,
    aiCostUsd,
    aiCostKopecks,
    totalCostKopecks: humanCostKopecks + aiCostKopecks,
    usdToRubRate: rate,
  };
}

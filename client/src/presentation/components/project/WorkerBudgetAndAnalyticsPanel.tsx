import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { BarChart3, Coins, Loader2, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import { plural } from '@/lib/i18n/runtime';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';
import type { Project } from '@/domain/project/Project';
import type {
  ModelRoutingConfig,
  ProjectWorkerAnalytics,
  ProjectWorkerBudget,
  WorkerAnalyticsWindow,
  WorkerBudgetAutoStopAction,
  WorkerModelTier,
  WorkerRunMode,
} from '@/domain/worker-budget/WorkerBudget';
import { OverviewSection } from '@/presentation/components/project/OverviewSection';

type Props = {
  readonly project: Project;
};

type RouteFormState = {
  readonly enabled: boolean;
  readonly tier: WorkerModelTier;
  readonly runMode: WorkerRunMode;
};

type BudgetFormState = {
  readonly maxCostPerTaskUsd: string;
  readonly maxAttemptsPerTask: string;
  readonly dailyBudgetUsd: string;
  readonly autoStopAction: WorkerBudgetAutoStopAction;
  readonly bugRoute: RouteFormState;
  readonly featureRoute: RouteFormState;
  readonly quickMaxChars: string;
};

const WINDOW_OPTIONS = [
  { value: '7', label: '7 дн.' },
  { value: '30', label: '30 дн.' },
  { value: '90', label: '90 дн.' },
] as const;

function budgetToForm(budget: ProjectWorkerBudget): BudgetFormState {
  const routing = budget.modelRouting;
  return {
    maxCostPerTaskUsd: budget.maxCostPerTaskUsd !== null ? String(budget.maxCostPerTaskUsd) : '',
    maxAttemptsPerTask: budget.maxAttemptsPerTask !== null ? String(budget.maxAttemptsPerTask) : '',
    dailyBudgetUsd: budget.dailyBudgetUsd !== null ? String(budget.dailyBudgetUsd) : '',
    autoStopAction: budget.autoStopAction,
    bugRoute: {
      enabled: Boolean(routing?.bug),
      tier: routing?.bug?.tier ?? 'fast',
      runMode: routing?.bug?.runMode ?? 'quick',
    },
    featureRoute: {
      enabled: Boolean(routing?.feature),
      tier: routing?.feature?.tier ?? 'default',
      runMode: routing?.feature?.runMode ?? 'full',
    },
    quickMaxChars:
      routing?.quickMaxChars !== undefined ? String(routing.quickMaxChars) : '',
  };
}

function parseOptionalNumber(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return 'invalid';
  return n;
}

function parseOptionalPositiveInt(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1) return 'invalid';
  return n;
}

function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return '—';
  if (seconds < 60) return `${Math.round(seconds)} с`;
  const mins = Math.floor(seconds / 60);
  const remSec = Math.round(seconds % 60);
  return remSec > 0 ? `${mins} мин ${remSec} с` : `${mins} мин`;
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

export function WorkerBudgetAndAnalyticsPanel({ project }: Props): React.ReactElement {
  const { workerBudgetRepository } = useContainer();
  const canEdit = hasOwnerRights(project.role);
  const idPrefix = useId();

  const [days, setDays] = useState<WorkerAnalyticsWindow>(30);
  const [budget, setBudget] = useState<ProjectWorkerBudget | null>(null);
  const [form, setForm] = useState<BudgetFormState | null>(null);
  const [analytics, setAnalytics] = useState<ProjectWorkerAnalytics | null>(null);
  const [loadingBudget, setLoadingBudget] = useState(true);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingBudget(true);
    setBudgetError(null);
    workerBudgetRepository.getBudget(project.id).then(
      (loaded) => {
        if (cancelled) return;
        setBudget(loaded);
        setForm(budgetToForm(loaded));
        setLoadingBudget(false);
      },
      (err: unknown) => {
        if (cancelled) return;
        setBudgetError((err as Error).message || 'Не удалось загрузить настройки бюджета');
        setLoadingBudget(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [project.id, workerBudgetRepository]);

  useEffect(() => {
    let cancelled = false;
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    workerBudgetRepository.getAnalytics(project.id, days).then(
      (loaded) => {
        if (cancelled) return;
        setAnalytics(loaded);
        setLoadingAnalytics(false);
      },
      (err: unknown) => {
        if (cancelled) return;
        setAnalyticsError((err as Error).message || 'Не удалось загрузить аналитику воркера');
        setLoadingAnalytics(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [project.id, days, workerBudgetRepository]);

  const handleSave = useCallback(
    async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
      e.preventDefault();
      if (!form || !canEdit) return;

      const maxCost = parseOptionalNumber(form.maxCostPerTaskUsd);
      if (maxCost === 'invalid') {
        toast.error('Укажите корректный лимит стоимости задачи в USD');
        return;
      }

      const maxAttempts = parseOptionalPositiveInt(form.maxAttemptsPerTask);
      if (maxAttempts === 'invalid' || (maxAttempts !== null && maxAttempts > 100)) {
        toast.error('Максимум попыток должен быть целым числом от 1 до 100');
        return;
      }

      const dailyBudget = parseOptionalNumber(form.dailyBudgetUsd);
      if (dailyBudget === 'invalid') {
        toast.error('Укажите корректный дневной бюджет проекта в USD');
        return;
      }

      const quickMaxChars = parseOptionalPositiveInt(form.quickMaxChars);
      if (
        quickMaxChars === 'invalid' ||
        (quickMaxChars !== null && (quickMaxChars < 10 || quickMaxChars > 50_000))
      ) {
        toast.error('Порог короткой задачи должен быть целым числом от 10 до 50000 символов');
        return;
      }

      const routing: ModelRoutingConfig = {
        ...(form.bugRoute.enabled
          ? { bug: { tier: form.bugRoute.tier, runMode: form.bugRoute.runMode } }
          : {}),
        ...(form.featureRoute.enabled
          ? { feature: { tier: form.featureRoute.tier, runMode: form.featureRoute.runMode } }
          : {}),
        ...(quickMaxChars !== null ? { quickMaxChars } : {}),
      };

      setSaving(true);
      try {
        const saved = await workerBudgetRepository.saveBudget(project.id, {
          maxCostPerTaskUsd: maxCost,
          maxAttemptsPerTask: maxAttempts,
          dailyBudgetUsd: dailyBudget,
          autoStopAction: form.autoStopAction,
          modelRouting: Object.keys(routing).length > 0 ? routing : null,
        });
        setBudget(saved);
        setForm(budgetToForm(saved));
        toast.success('Лимиты бюджета и маршрутизация воркера сохранены');
      } catch (err) {
        toast.error((err as Error).message || 'Не удалось сохранить настройки бюджета');
      } finally {
        setSaving(false);
      }
    },
    [canEdit, form, project.id, workerBudgetRepository],
  );

  const maxDailySpend = useMemo(() => {
    if (!analytics || analytics.dailySpendTrend.length === 0) return 0;
    return Math.max(...analytics.dailySpendTrend.map((d) => d.spendUsd), 0.01);
  }, [analytics]);

  const totalDone = (analytics?.aiCompletedCount ?? 0) + (analytics?.humanCompletedCount ?? 0);

  return (
    <OverviewSection
      icon={<ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />}
      title="Бюджеты воркера и аналитика эффективности"
      actions={
        <SegmentedControl
          size="sm"
          options={WINDOW_OPTIONS}
          value={String(days)}
          onChange={(v) => setDays(Number(v) as WorkerAnalyticsWindow)}
        />
      }
    >
      <p className="mbe-4 text-sm text-muted-foreground">
        Лимиты расходов и авто-стоп при превышении, маршрутизация моделей по типу задач и метрики
        качества автономных прогонов.
      </p>

      <div className="space-y-5">
        {/* Блок 1: Аналитика эффективности воркера */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <BarChart3 className="size-3.5" aria-hidden="true" />
            <span>Эффективность воркера за {days} {plural(days, 'день', 'дня', 'дней')}</span>
          </div>

          {loadingAnalytics && analytics === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              Загрузка аналитики…
            </div>
          ) : analyticsError ? (
            <p className="text-sm text-destructive">Ошибка: {analyticsError}</p>
          ) : analytics ? (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border border-border bg-card p-3">
                  <p className="text-2xs text-muted-foreground">Принято с первого раза</p>
                  <p className="mbs-1 text-lg font-semibold tabular-nums text-foreground">
                    {analytics.firstPassAcceptanceRatePct}%
                  </p>
                  <p className="mbs-0.5 text-2xs text-muted-foreground">
                    {analytics.totalAiTasksCount}{' '}
                    {plural(analytics.totalAiTasksCount, 'задача ИИ', 'задачи ИИ', 'задач ИИ')}
                  </p>
                </div>

                <div className="rounded-md border border-border bg-card p-3">
                  <p className="text-2xs text-muted-foreground">Доля доработок</p>
                  <p className="mbs-1 text-lg font-semibold tabular-nums text-foreground">
                    {analytics.reworkRatePct}%
                  </p>
                  <p className="mbs-0.5 text-2xs text-muted-foreground">
                    {analytics.totalSessionsCount}{' '}
                    {plural(analytics.totalSessionsCount, 'прогон', 'прогона', 'прогонов')}
                  </p>
                </div>

                <div className="rounded-md border border-border bg-card p-3">
                  <p className="text-2xs text-muted-foreground">Средняя стоимость задачи ИИ</p>
                  <p className="mbs-1 text-lg font-semibold tabular-nums text-foreground">
                    {formatUsd(analytics.avgCostPerTaskUsd)}
                  </p>
                  <p className="mbs-0.5 text-2xs text-muted-foreground">
                    Среднее время: {formatDuration(analytics.avgDurationSecPerTask)}
                  </p>
                </div>

                <div className="rounded-md border border-border bg-card p-3">
                  <p className="text-2xs text-muted-foreground">Закрыто: ИИ и команда</p>
                  <p className="mbs-1 text-lg font-semibold tabular-nums text-foreground">
                    {analytics.aiCompletedCount} / {analytics.humanCompletedCount}
                  </p>
                  <p className="mbs-0.5 text-2xs text-muted-foreground">
                    Всего закрыто: {totalDone}{' '}
                    {plural(totalDone, 'задача', 'задачи', 'задач')}
                  </p>
                </div>
              </div>

              {analytics.dailySpendTrend.length > 0 && (
                <div className="rounded-md border border-border bg-panel p-3">
                  <div className="mbe-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">Динамика расходов по дням</span>
                    <span className="tabular-nums text-muted-foreground">
                      Итого: {formatUsd(analytics.totalSpendUsd)}
                    </span>
                  </div>
                  <div className="flex h-20 items-end gap-1 overflow-x-auto pbs-2">
                    {analytics.dailySpendTrend.map((point) => {
                      const ratio = maxDailySpend > 0 ? point.spendUsd / maxDailySpend : 0;
                      const heightPct = Math.max(8, Math.round(ratio * 100));
                      return (
                        <div
                          key={point.date}
                          className="flex min-w-6 flex-1 flex-col items-center gap-1"
                          title={`${formatShortDate(point.date)}: ${formatUsd(point.spendUsd)} (${point.sessionsCount} ${plural(point.sessionsCount, 'прогон', 'прогона', 'прогонов')})`}
                        >
                          <div className="flex h-14 w-full items-end justify-center">
                            <div
                              className="w-full max-w-6 rounded-bs-sm bg-primary"
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="text-2xs tabular-nums text-muted-foreground">
                            {formatShortDate(point.date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Блок 2: Лимиты бюджета и маршрутизация моделей */}
        <div className="border-bs border-border pbs-4">
          <div className="mbe-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Coins className="size-3.5" aria-hidden="true" />
              <span>Лимиты и авто-стоп воркера</span>
            </div>
            {!canEdit && (
              <span className="rounded bg-muted px-2 py-0.5 text-2xs text-muted-foreground">
                Редактирование доступно владельцу и руководителю
              </span>
            )}
          </div>

          {loadingBudget && form === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              Загрузка лимитов…
            </div>
          ) : budgetError ? (
            <p className="text-sm text-destructive">Ошибка: {budgetError}</p>
          ) : form ? (
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor={`${idPrefix}-max-cost`} className="text-xs">
                    Лимит на задачу (USD)
                  </Label>
                  <Input
                    id={`${idPrefix}-max-cost`}
                    type="number"
                    min="0"
                    step="0.1"
                    placeholder="Без лимита"
                    value={form.maxCostPerTaskUsd}
                    disabled={!canEdit || saving}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, maxCostPerTaskUsd: e.target.value } : prev))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`${idPrefix}-max-attempts`} className="text-xs">
                    Максимум попыток на задачу
                  </Label>
                  <Input
                    id={`${idPrefix}-max-attempts`}
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    placeholder="Без лимита"
                    value={form.maxAttemptsPerTask}
                    disabled={!canEdit || saving}
                    onChange={(e) =>
                      setForm((prev) =>
                        prev ? { ...prev, maxAttemptsPerTask: e.target.value } : prev,
                      )
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`${idPrefix}-daily-budget`} className="text-xs">
                    Дневной бюджет проекта (USD)
                  </Label>
                  <Input
                    id={`${idPrefix}-daily-budget`}
                    type="number"
                    min="0"
                    step="0.5"
                    placeholder="Без лимита"
                    value={form.dailyBudgetUsd}
                    disabled={!canEdit || saving}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, dailyBudgetUsd: e.target.value } : prev))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`${idPrefix}-auto-stop`} className="text-xs">
                    Действие при превышении лимита
                  </Label>
                  <select
                    id={`${idPrefix}-auto-stop`}
                    value={form.autoStopAction}
                    disabled={!canEdit || saving}
                    onChange={(e) =>
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              autoStopAction: e.target.value as WorkerBudgetAutoStopAction,
                            }
                          : prev,
                      )
                    }
                    className="h-9 w-full min-w-0 rounded-md border border-border bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
                  >
                    <option value="awaiting_clarification">
                      Остановить и перевести в «На уточнении» с комментарием
                    </option>
                    <option value="block_only">
                      Только заблокировать запуск без смены статуса
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`${idPrefix}-quick-chars`} className="text-xs">
                    Порог короткой задачи (символов)
                  </Label>
                  <Input
                    id={`${idPrefix}-quick-chars`}
                    type="number"
                    min="10"
                    max="50000"
                    step="10"
                    placeholder="Например, 250"
                    value={form.quickMaxChars}
                    disabled={!canEdit || saving}
                    onChange={(e) =>
                      setForm((prev) => (prev ? { ...prev, quickMaxChars: e.target.value } : prev))
                    }
                  />
                </div>
              </div>

              {/* Маршрутизация моделей по типу задачи */}
              <div className="space-y-2.5 rounded-md border border-border bg-panel p-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>Маршрутизация моделей по типу задачи</span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Баг */}
                  <div className="space-y-2 rounded-md border border-border bg-card p-2.5">
                    <label
                      htmlFor={`${idPrefix}-bug-enabled`}
                      className="flex items-center gap-2 text-xs font-medium"
                    >
                      <input
                        id={`${idPrefix}-bug-enabled`}
                        type="checkbox"
                        checked={form.bugRoute.enabled}
                        disabled={!canEdit || saving}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  bugRoute: { ...prev.bugRoute, enabled: e.target.checked },
                                }
                              : prev,
                          )
                        }
                      />
                      <span>Правило для багов</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-bug-tier`} className="text-2xs text-muted-foreground">
                          Модель
                        </Label>
                        <select
                          id={`${idPrefix}-bug-tier`}
                          value={form.bugRoute.tier}
                          disabled={!canEdit || saving || !form.bugRoute.enabled}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    bugRoute: {
                                      ...prev.bugRoute,
                                      tier: e.target.value as WorkerModelTier,
                                    },
                                  }
                                : prev,
                            )
                          }
                          className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs text-foreground disabled:opacity-60"
                        >
                          <option value="fast">Быстрая</option>
                          <option value="default">Основная</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-bug-runmode`} className="text-2xs text-muted-foreground">
                          Прогон
                        </Label>
                        <select
                          id={`${idPrefix}-bug-runmode`}
                          value={form.bugRoute.runMode}
                          disabled={!canEdit || saving || !form.bugRoute.enabled}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    bugRoute: {
                                      ...prev.bugRoute,
                                      runMode: e.target.value as WorkerRunMode,
                                    },
                                  }
                                : prev,
                            )
                          }
                          className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs text-foreground disabled:opacity-60"
                        >
                          <option value="quick">Быстрый</option>
                          <option value="full">Полный</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Фича */}
                  <div className="space-y-2 rounded-md border border-border bg-card p-2.5">
                    <label
                      htmlFor={`${idPrefix}-feature-enabled`}
                      className="flex items-center gap-2 text-xs font-medium"
                    >
                      <input
                        id={`${idPrefix}-feature-enabled`}
                        type="checkbox"
                        checked={form.featureRoute.enabled}
                        disabled={!canEdit || saving}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  featureRoute: {
                                    ...prev.featureRoute,
                                    enabled: e.target.checked,
                                  },
                                }
                              : prev,
                          )
                        }
                      />
                      <span>Правило для фич</span>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-feature-tier`} className="text-2xs text-muted-foreground">
                          Модель
                        </Label>
                        <select
                          id={`${idPrefix}-feature-tier`}
                          value={form.featureRoute.tier}
                          disabled={!canEdit || saving || !form.featureRoute.enabled}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    featureRoute: {
                                      ...prev.featureRoute,
                                      tier: e.target.value as WorkerModelTier,
                                    },
                                  }
                                : prev,
                            )
                          }
                          className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs text-foreground disabled:opacity-60"
                        >
                          <option value="fast">Быстрая</option>
                          <option value="default">Основная</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`${idPrefix}-feature-runmode`} className="text-2xs text-muted-foreground">
                          Прогон
                        </Label>
                        <select
                          id={`${idPrefix}-feature-runmode`}
                          value={form.featureRoute.runMode}
                          disabled={!canEdit || saving || !form.featureRoute.enabled}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    featureRoute: {
                                      ...prev.featureRoute,
                                      runMode: e.target.value as WorkerRunMode,
                                    },
                                  }
                                : prev,
                            )
                          }
                          className="h-8 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs text-foreground disabled:opacity-60"
                        >
                          <option value="quick">Быстрый</option>
                          <option value="full">Полный</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-2xs text-muted-foreground">
                    {budget?.updatedAt
                      ? `Обновлено: ${budget.updatedAt.toLocaleString('ru-RU')}`
                      : 'Используются настройки по умолчанию (без ограничений)'}
                  </p>
                  <Button type="submit" size="sm" loading={saving}>
                    Сохранить лимиты
                  </Button>
                </div>
              )}
            </form>
          ) : null}
        </div>
      </div>
    </OverviewSection>
  );
}

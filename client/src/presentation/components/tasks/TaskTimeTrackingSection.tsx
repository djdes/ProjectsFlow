import * as React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Clock, Play, Plus, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import {
  computeLiveLaborCostKopecks,
  formatTimerClock,
  splitHoursMinutes,
  type TaskTimeSummary,
} from '@/domain/time-tracking/TimeEntry';
import { useContainer } from '@/infrastructure/di/container';
import { formatRub } from '@/lib/money';
import { plural } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';

const usdFmt = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatDurationShort(totalSeconds: number): string {
  const { hours, minutes } = splitHoursMinutes(totalSeconds);
  if (hours > 0 && minutes > 0) return `${hours} ч ${minutes} мин`;
  if (hours > 0) return `${hours} ч`;
  if (minutes > 0) return `${minutes} мин`;
  if (totalSeconds > 0) return `${Math.floor(totalSeconds)} с`;
  return '0 мин';
}

type Props = {
  readonly projectId: string;
  readonly taskId: string;
  readonly canDeleteAny?: boolean;
};

export function TaskTimeTrackingSection({
  projectId,
  taskId,
  canDeleteAny = false,
}: Props): React.ReactElement {
  const { timeTrackingRepository } = useContainer();
  const { user: currentUser } = useCurrentUser();

  const [summary, setSummary] = useState<TaskTimeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [manualOpen, setManualOpen] = useState(false);
  const [manualHours, setManualHours] = useState('');
  const [manualMinutes, setManualMinutes] = useState('30');
  const [manualNote, setManualNote] = useState('');
  const [showAllEntries, setShowAllEntries] = useState(false);

  const reload = useCallback(async () => {
    try {
      const next = await timeTrackingRepository.getTaskSummary(projectId, taskId);
      setSummary(next);
      setNowMs(Date.now());
    } catch {
      // Тихий fallback: не ломаем окно задачи при недоступности секции времени.
    } finally {
      setLoading(false);
    }
  }, [projectId, taskId, timeTrackingRepository]);

  useEffect(() => {
    setLoading(true);
    setSummary(null);
    setManualOpen(false);
    setShowAllEntries(false);
    void reload();
  }, [reload]);

  const activeEntry = summary?.activeEntry ?? null;
  const activeEntryId = activeEntry?.id ?? null;

  useEffect(() => {
    if (!activeEntryId) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeEntryId]);

  const handleStart = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await timeTrackingRepository.startTimer(projectId, taskId);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async (): Promise<void> => {
    if (!activeEntry || busy) return;
    setBusy(true);
    try {
      await timeTrackingRepository.stopTimer(activeEntry.id);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleManualSubmit = async (): Promise<void> => {
    const h = manualHours.trim() === '' ? 0 : Number(manualHours);
    const m = manualMinutes.trim() === '' ? 0 : Number(manualMinutes);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0) {
      toast.error('Укажите корректное время');
      return;
    }
    const durationSec = Math.round(h * 3600 + m * 60);
    if (durationSec <= 0) {
      toast.error('Время должно быть больше 0 минут');
      return;
    }
    setBusy(true);
    try {
      await timeTrackingRepository.logManualTime(projectId, taskId, {
        durationSec,
        note: manualNote.trim() || null,
      });
      setManualHours('');
      setManualMinutes('30');
      setManualNote('');
      setManualOpen(false);
      await reload();
      toast.success('Время записано');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entryId: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await timeTrackingRepository.deleteEntry(entryId);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const liveActiveSec = activeEntry
    ? Math.max(0, Math.floor((nowMs - activeEntry.startedAt.getTime()) / 1000))
    : 0;
  const extraSec = activeEntry
    ? Math.max(0, liveActiveSec - activeEntry.effectiveDurationSec)
    : 0;
  const liveTotalHumanSec = (summary?.totalHumanSeconds ?? 0) + extraSec;
  const extraCostKopecks = activeEntry
    ? computeLiveLaborCostKopecks(extraSec, activeEntry.hourlyRateKopecks)
    : 0;
  const liveHumanCostKopecks = (summary?.totalHumanCostKopecks ?? 0) + extraCostKopecks;
  const liveTotalCostKopecks = (summary?.totalCostKopecks ?? 0) + extraCostKopecks;
  const aiCostUsd = summary?.aiCostUsd ?? 0;

  const entries = summary?.entries ?? [];
  const visibleEntries = showAllEntries ? entries : entries.slice(0, 3);

  return (
    <section
      aria-label="Учёт времени"
      className="rounded-lg border border-border bg-card px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {activeEntry ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="h-8 gap-1.5 font-mono tabular-nums"
              disabled={busy}
              onClick={() => void handleStop()}
            >
              <Square className="size-3 fill-current" />
              <span>Стоп · {formatTimerClock(liveActiveSec)}</span>
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5"
              disabled={busy || loading}
              onClick={() => void handleStart()}
            >
              <Play className="size-3.5" />
              <span>Старт таймера</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
            disabled={busy || loading}
            onClick={() => setManualOpen((v) => !v)}
          >
            <Plus className="size-3.5" />
            <span>Вручную</span>
          </Button>
        </div>

        {/* Итоговая таблетка себестоимости задачи: люди + AI */}
        <div
          className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-2xs tabular-nums text-foreground"
          title="Себестоимость задачи: учтённое время сотрудников и расходы AI-воркера"
        >
          <Clock className="size-3 shrink-0 text-muted-foreground" />
          <span className="font-mono font-medium">{formatDurationShort(liveTotalHumanSec)}</span>
          <span aria-hidden className="text-muted-foreground">·</span>
          <span>
            Люди {formatRub(liveHumanCostKopecks)} + AI ${usdFmt.format(aiCostUsd)}
          </span>
          <span aria-hidden className="text-muted-foreground">=</span>
          <span className="font-mono font-semibold">{formatRub(liveTotalCostKopecks)}</span>
        </div>
      </div>

      {manualOpen && (
        <div className="mbs-2.5 grid grid-cols-2 items-end gap-2 border-bs border-border pbs-2.5 sm:flex sm:flex-wrap">
          <div className="space-y-1">
            <Label htmlFor={`tt-h-${taskId}`} className="text-2xs">
              Часы
            </Label>
            <Input
              id={`tt-h-${taskId}`}
              type="number"
              min={0}
              max={744}
              placeholder="0"
              className="h-8 sm:w-20"
              value={manualHours}
              onChange={(e) => setManualHours(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`tt-m-${taskId}`} className="text-2xs">
              Минуты
            </Label>
            <Input
              id={`tt-m-${taskId}`}
              type="number"
              min={0}
              max={59}
              placeholder="30"
              className="h-8 sm:w-20"
              value={manualMinutes}
              onChange={(e) => setManualMinutes(e.target.value)}
            />
          </div>
          <div className="col-span-2 min-w-0 flex-1 space-y-1 sm:col-span-1">
            <Label htmlFor={`tt-n-${taskId}`} className="text-2xs">
              Заметка
            </Label>
            <Input
              id={`tt-n-${taskId}`}
              placeholder="Что сделано…"
              maxLength={300}
              className="h-8"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="col-span-2 h-8 sm:col-span-1"
            disabled={busy}
            onClick={() => void handleManualSubmit()}
          >
            Записать
          </Button>
        </div>
      )}

      {entries.length > 0 && (
        <div className="mbs-2.5 border-bs border-border pbs-2">
          <div className="mbe-1 flex items-center justify-between gap-2 text-2xs text-muted-foreground">
            <span>
              {entries.length} {plural(entries.length, 'запись', 'записи', 'записей')}
            </span>
            {entries.length > 3 && (
              <button
                type="button"
                className="text-primary-ink hover:underline"
                onClick={() => setShowAllEntries((v) => !v)}
              >
                {showAllEntries ? 'Свернуть' : `Показать все (${entries.length})`}
              </button>
            )}
          </div>
          <ul className="divide-y divide-border">
            {visibleEntries.map((entry) => {
              const isRunning = entry.endedAt === null;
              const displaySec =
                isRunning && activeEntry?.id === entry.id
                  ? liveActiveSec
                  : entry.effectiveDurationSec;
              const displayCost =
                isRunning && activeEntry?.id === entry.id
                  ? computeLiveLaborCostKopecks(displaySec, entry.hourlyRateKopecks)
                  : entry.costKopecks;
              const canDelete =
                canDeleteAny || (currentUser !== null && entry.userId === currentUser.id);
              return (
                <li
                  key={entry.id}
                  className="flex items-center justify-between gap-2 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isRunning && (
                      <span
                        aria-hidden
                        className="size-1.5 shrink-0 rounded-full bg-destructive motion-safe:animate-pulse"
                      />
                    )}
                    <span className="shrink-0 font-mono tabular-nums font-medium">
                      {isRunning ? formatTimerClock(displaySec) : formatDurationShort(displaySec)}
                    </span>
                    <span className="truncate text-muted-foreground">{entry.userDisplayName}</span>
                    {entry.note && (
                      <span className="truncate text-foreground" title={entry.note}>
                        · {entry.note}
                      </span>
                    )}
                    {entry.syncedFinanceEntryId && (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                        В расходах
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {displayCost > 0 && (
                      <span className="font-mono text-2xs tabular-nums text-muted-foreground">
                        {formatRub(displayCost)}
                      </span>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={cn(
                          'size-6 text-muted-foreground hover:text-destructive',
                          busy && 'opacity-50',
                        )}
                        aria-label="Удалить запись времени"
                        disabled={busy}
                        onClick={() => void handleDelete(entry.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

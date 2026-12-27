import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Bug, ExternalLink, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/switch';
import { useContainer } from '@/infrastructure/di/container';
import type { AlertSeverity } from '@/domain/monitoring/Alert';
import type {
  IncidentPolicy,
  IncidentPolicyInput,
  IncidentTaskLink,
} from '@/domain/incidents/IncidentPolicy';
import { plural } from '@/lib/i18n/runtime';
import { relativeTime } from '@/lib/relativeTime';
import { cn } from '@/lib/utils';

const SEVERITY_OPTIONS: readonly SegmentOption<AlertSeverity>[] = [
  { value: 'critical', label: 'Критические' },
  { value: 'warning', label: 'Предупреждения' },
  { value: 'info', label: 'Все' },
];

function taskStatusLabel(status: string | null): string {
  switch (status) {
    case 'todo':
      return 'Воркер';
    case 'in_progress':
      return 'В работе';
    case 'awaiting_clarification':
      return 'Уточнение';
    case 'pending_approval':
      return 'На приёмке';
    case 'done':
      return 'Готово';
    case 'backlog':
      return 'Черновики';
    default:
      return 'Открыта';
  }
}

function taskStatusChipClass(status: string | null): string {
  if (status === 'done') return 'bg-done-soft text-done-ink';
  if (status === 'todo' || status === 'in_progress') return 'bg-primary-soft text-primary-ink';
  if (status === 'awaiting_clarification' || status === 'pending_approval') {
    return 'bg-warning-soft text-warning-ink';
  }
  return 'bg-muted text-muted-foreground';
}

export function IncidentPolicyCard({
  projectId,
  canManage,
  links,
}: {
  projectId: string;
  canManage: boolean;
  links: readonly IncidentTaskLink[];
}): React.ReactElement {
  const { incidentPolicyRepository } = useContainer();
  const [saved, setSaved] = useState<IncidentPolicy | null>(null);
  const [draft, setDraft] = useState<IncidentPolicyInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const thresholdId = useId();
  const windowId = useId();

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    incidentPolicyRepository
      .getPolicy(projectId)
      .then((policy) => {
        if (cancelled) return;
        setSaved(policy);
        setDraft({
          enabled: policy.enabled,
          autoAssignWorker: policy.autoAssignWorker,
          errorSpikeThreshold: policy.errorSpikeThreshold,
          errorSpikeWindowMinutes: policy.errorSpikeWindowMinutes,
          minAlertSeverity: policy.minAlertSeverity,
        });
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [incidentPolicyRepository, projectId]);

  const dirty = useMemo(() => {
    if (!saved || !draft) return false;
    return (
      saved.enabled !== draft.enabled ||
      saved.autoAssignWorker !== draft.autoAssignWorker ||
      saved.errorSpikeThreshold !== draft.errorSpikeThreshold ||
      saved.errorSpikeWindowMinutes !== draft.errorSpikeWindowMinutes ||
      saved.minAlertSeverity !== draft.minAlertSeverity
    );
  }, [saved, draft]);

  const save = async (): Promise<void> => {
    if (!draft || !canManage) return;
    setSaving(true);
    try {
      const updated = await incidentPolicyRepository.savePolicy(projectId, {
        ...draft,
        errorSpikeThreshold: Math.max(1, Math.min(1000, Math.round(draft.errorSpikeThreshold || 1))),
        errorSpikeWindowMinutes: Math.max(
          1,
          Math.min(1440, Math.round(draft.errorSpikeWindowMinutes || 1)),
        ),
      });
      setSaved(updated);
      setDraft({
        enabled: updated.enabled,
        autoAssignWorker: updated.autoAssignWorker,
        errorSpikeThreshold: updated.errorSpikeThreshold,
        errorSpikeWindowMinutes: updated.errorSpikeWindowMinutes,
        minAlertSeverity: updated.minAlertSeverity,
      });
      toast.success('Настройки автореакции сохранены');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Не удалось сохранить настройки');
    } finally {
      setSaving(false);
    }
  };

  const recentLinks = links.slice(0, 5);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldAlert className="size-4 shrink-0 text-muted-foreground" />
          <CardTitle className="text-base">Автореакция на инциденты</CardTitle>
          {draft && (
            <span
              className={cn(
                'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                draft.enabled
                  ? 'bg-done-soft text-done-ink'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {draft.enabled ? 'Включена' : 'Выключена'}
            </span>
          )}
        </div>
        {draft && (
          <Switch
            aria-label="Включить автореакцию на инциденты"
            checked={draft.enabled}
            disabled={!canManage || saving}
            onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked })}
          />
        )}
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && !draft ? (
          <p className="text-sm text-muted-foreground">Загрузка настроек…</p>
        ) : error ? (
          <p className="text-sm text-destructive">Не удалось загрузить настройки: {error}</p>
        ) : draft ? (
          <>
            <p className="text-xs text-muted-foreground">
              Автоматически создаёт дедуплицированные задачи-баги при алертах мониторинга и
              всплесках ошибок приложения. Повторные срабатывания дописываются в открытую задачу.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex items-start justify-between gap-3 rounded-md border border-border p-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <Bot className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>Отправлять сразу AI-воркеру</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Создавать в колонке «Воркер» для авто-исправления PR, иначе — в черновиках.
                  </p>
                </div>
                <Switch
                  aria-label="Отправлять сразу AI-воркеру"
                  checked={draft.autoAssignWorker}
                  disabled={!canManage || !draft.enabled || saving}
                  onCheckedChange={(checked) => setDraft({ ...draft, autoAssignWorker: checked })}
                />
              </div>

              <div className="flex flex-col justify-between gap-2 rounded-md border border-border p-3">
                <span className="text-sm font-medium">Минимальный уровень алерта</span>
                <div className={cn(!canManage || !draft.enabled ? 'pointer-events-none opacity-60' : '')}>
                  <SegmentedControl
                    size="sm"
                    options={SEVERITY_OPTIONS}
                    value={draft.minAlertSeverity}
                    onChange={(v) => setDraft({ ...draft, minAlertSeverity: v })}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label htmlFor={thresholdId} className="block text-xs font-medium text-muted-foreground">
                    Порог всплеска ошибок
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={thresholdId}
                      type="number"
                      min={1}
                      max={1000}
                      value={draft.errorSpikeThreshold}
                      disabled={!canManage || !draft.enabled || saving}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          errorSpikeThreshold: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="h-8 w-20 text-sm tabular-nums"
                    />
                    <span className="text-xs text-muted-foreground">
                      {plural(draft.errorSpikeThreshold, 'ошибка', 'ошибки', 'ошибок')}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor={windowId} className="block text-xs font-medium text-muted-foreground">
                    Окно подсчёта
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id={windowId}
                      type="number"
                      min={1}
                      max={1440}
                      value={draft.errorSpikeWindowMinutes}
                      disabled={!canManage || !draft.enabled || saving}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          errorSpikeWindowMinutes: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="h-8 w-20 text-sm tabular-nums"
                    />
                    <span className="text-xs text-muted-foreground">мин</span>
                  </div>
                </div>
              </div>

              {canManage ? (
                <Button
                  size="sm"
                  loading={saving}
                  disabled={!dirty || saving}
                  onClick={() => void save()}
                >
                  Сохранить
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Изменять настройки могут редакторы проекта.
                </span>
              )}
            </div>

            {recentLinks.length > 0 && (
              <div className="space-y-2 border-bs border-border pbs-3">
                <p className="text-xs font-medium text-muted-foreground">
                  Связанные задачи-инциденты ({links.length})
                </p>
                <ul className="space-y-1.5">
                  {recentLinks.map((link) => (
                    <li
                      key={link.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-2.5 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Bug className="size-3.5 shrink-0 text-destructive" />
                        <Link
                          to={`/projects/${projectId}/tasks/${link.taskId}`}
                          className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-foreground hover:text-primary"
                        >
                          <span className="truncate">
                            {link.taskTitle ?? 'Задача-инцидент'}
                          </span>
                          <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                        </Link>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium',
                            taskStatusChipClass(link.taskStatus),
                          )}
                        >
                          {taskStatusLabel(link.taskStatus)}
                        </span>
                        <span className="text-2xs tabular-nums text-muted-foreground">
                          {link.occurrenceCount}{' '}
                          {plural(link.occurrenceCount, 'повтор', 'повтора', 'повторов')}
                        </span>
                        <span className="text-2xs text-muted-foreground">
                          · {relativeTime(link.lastSeenAt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

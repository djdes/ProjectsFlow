import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Clock,
  Cpu,
  KeyRound,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type {
  DispatcherCandidate,
  ProjectWorkerOverview,
  ProjectWorkerRun,
} from "@/application/project/ProjectRepository";
import { SectionHeader, StatusPill } from "./sectionUi";
import type { DashboardContentProps } from "./types";

const WORKER_RUN_STATUS: Record<
  ProjectWorkerRun["status"],
  { label: string; tone: "ok" | "warn" | "muted" }
> = {
  running: { label: "Выполняется", tone: "ok" },
  completed: { label: "Завершён", tone: "ok" },
  failed: { label: "Ошибка", tone: "warn" },
  timeout: { label: "Таймаут", tone: "warn" },
  canceled: { label: "Отменён", tone: "muted" },
};

function formatWorkerTime(iso: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

function WorkerRunRow({
  run,
}: {
  run: ProjectWorkerRun;
}): React.ReactElement {
  const meta = WORKER_RUN_STATUS[run.status];
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm">
      <Cpu className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {run.agentName ?? "Воркер"}
          {run.attempt > 1 ? `, попытка ${run.attempt}` : ""}
        </p>
        <p className="mbs-0.5 truncate text-xs text-muted-foreground">
          {formatWorkerTime(run.startedAt)}
          {run.model ? `, ${run.model}` : ""}
          {run.costUsd != null ? `, $${run.costUsd.toFixed(4)}` : ""}
        </p>
      </div>
      <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
    </div>
  );
}

export function AgentsSection({
  project,
  onProjectUpdated,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [candidates, setCandidates] = useState<readonly DispatcherCandidate[]>(
    [],
  );
  const [selected, setSelected] = useState(project.dispatcherUserId ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [overview, setOverview] = useState<ProjectWorkerOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewNonce, setOverviewNonce] = useState(0);
  useEffect(() => {
    setSelected(project.dispatcherUserId ?? "");
  }, [project.dispatcherUserId]);
  useEffect(() => {
    let cancelled = false;
    setOverviewLoading(true);
    projectRepository
      .getProjectWorkerOverview(project.id)
      .then((value) => {
        if (!cancelled) setOverview(value);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      })
      .finally(() => {
        if (!cancelled) setOverviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, projectRepository, overviewNonce]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    projectRepository
      .listDispatcherCandidates(project.id)
      .then((items) => {
        if (!cancelled) setCandidates(items);
      })
      .catch(() => {
        if (!cancelled) toast.error("Не удалось загрузить агентов");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [project.id, projectRepository]);
  const saveDispatcher = async (): Promise<void> => {
    setSaving(true);
    try {
      const updated = await projectRepository.setDispatcher(
        project.id,
        selected || null,
      );
      onProjectUpdated(updated);
      toast.success(
        selected ? "Диспетчер назначен" : "Автономный диспетчер отключён",
      );
    } catch {
      toast.error("Не удалось изменить диспетчера");
    } finally {
      setSaving(false);
    }
  };
  const toggleParallel = async (): Promise<void> => {
    setSaving(true);
    try {
      const updated = await projectRepository.setMultiTaskWorker(
        project.id,
        !project.multiTaskWorker,
      );
      onProjectUpdated(updated);
      toast.success(
        updated.multiTaskWorker
          ? "Параллельная работа включена"
          : "Параллельная работа выключена",
      );
    } catch {
      toast.error("Не удалось изменить режим воркера");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Агенты"
        description="Реальный ProjectsFlow-воркер: кто диспетчер, чем он сейчас занят, какими правами владеет и что запускал последним."
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={overviewLoading}
            onClick={() => setOverviewNonce((n) => n + 1)}
          >
            <RefreshCw
              className={cn(
                "me-1.5 size-4",
                overviewLoading && "motion-safe:animate-spin",
              )}
            />
            Обновить
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <section className="space-y-4 rounded-xl p-4 bg-card shadow-card">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Диспетчер проекта</span>
            <select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              disabled={loading || saving || project.role !== "owner"}
              className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
            >
              <option value="">Работа вручную</option>
              {candidates.map((candidate) => (
                <option key={candidate.userId} value={candidate.userId}>
                  {candidate.displayName}, {candidate.activeTokenCount}{" "}
                  токен(а){candidate.isAdmin ? ", admin" : ""}
                </option>
              ))}
            </select>
          </label>
          {loading && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 motion-safe:animate-spin" />
              Проверяем активные agent tokens…
            </p>
          )}{" "}
          {!loading && candidates.length === 0 && (
            <p className="text-xs leading-5 text-muted-foreground">
              Нет участников с активным agent token. Подключите диспетчер в
              настройках аккаунта.
            </p>
          )}
          <Button
            disabled={
              saving ||
              loading ||
              project.role !== "owner" ||
              selected === (project.dispatcherUserId ?? "")
            }
            onClick={() => void saveDispatcher()}
          >
            {saving && <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />}
            Сохранить диспетчера
          </Button>
        </section>
        <aside className="rounded-xl bg-panel p-4">
          <div className="flex items-center gap-2">
            <Bot className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Режим выполнения</h3>
          </div>
          <p className="mbs-2 text-sm leading-6 text-muted-foreground">
            {project.dispatcherUserId
              ? "Диспетчер назначен и может получать задачи проекта."
              : "Задачи выполняются вручную, пока диспетчер не назначен."}
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={project.multiTaskWorker}
            disabled={
              saving || !project.dispatcherUserId || project.role !== "owner"
            }
            onClick={() => void toggleParallel()}
            className={cn(
              "mbs-4 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-start text-sm",
              !project.dispatcherUserId && "cursor-not-allowed opacity-50",
            )}
          >
            <span>До трёх задач параллельно</span>
            <span
              className={cn(
                "h-5 w-9 rounded-full p-0.5 transition-colors",
                project.multiTaskWorker
                  ? "bg-primary"
                  : "bg-foreground/20",
              )}
            >
              <span
                className={cn(
                  "block size-4 rounded-full bg-white shadow motion-safe:transition-transform",
                  project.multiTaskWorker && "translate-x-4",
                )}
              />
            </span>
          </button>
        </aside>
      </div>
      <section className="rounded-xl bg-card shadow-card">
        <div className="flex items-center justify-between border-be px-4 py-3">
          <div className="flex items-center gap-2">
            <Activity className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Состояние воркера</h3>
          </div>
          {overview &&
            (overview.runningCount > 0 ? (
              <StatusPill tone="ok">
                Идёт работа: {overview.runningCount}
              </StatusPill>
            ) : (
              <StatusPill tone="muted">Простаивает</StatusPill>
            ))}
        </div>
        {overviewLoading && !overview ? (
          <p className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 motion-safe:animate-spin" />
            Загружаем состояние воркера…
          </p>
        ) : !overview ? (
          <p className="px-4 py-4 text-xs leading-5 text-muted-foreground">
            Состояние воркера пока недоступно.
          </p>
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            <div className="rounded-lg bg-panel p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <KeyRound className="size-4 text-muted-foreground" />
                Права доступа (capabilities)
              </div>
              {overview.capabilities.active === 0 ? (
                <p className="mbs-2 text-xs leading-5 text-muted-foreground">
                  Сейчас у воркера нет активных прав. Они выдаются автоматически
                  на время выполнения задачи и истекают сами.
                </p>
              ) : (
                <ul className="mbs-2 space-y-1 text-xs text-muted-foreground">
                  <li>
                    Активных прав:{" "}
                    <span className="font-medium text-foreground">
                      {overview.capabilities.active}
                    </span>
                  </li>
                  <li>
                    Привязано к задаче: {overview.capabilities.taskScoped} · ко
                    всему проекту: {overview.capabilities.projectScoped}
                  </li>
                  {overview.capabilities.nextExpiryAt && (
                    <li className="flex items-center gap-1">
                      <Clock className="size-3" />
                      Ближайшее истечение:{" "}
                      {formatWorkerTime(overview.capabilities.nextExpiryAt)}
                    </li>
                  )}
                </ul>
              )}
            </div>
            <div className="rounded-lg bg-panel p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Bot className="size-4 text-muted-foreground" />
                Режим
              </div>
              <ul className="mbs-2 space-y-1 text-xs text-muted-foreground">
                <li>
                  Диспетчер:{" "}
                  <span className="font-medium text-foreground">
                    {overview.dispatcherUserId ? "назначен" : "не назначен"}
                  </span>
                </li>
                <li>
                  Параллельность:{" "}
                  {overview.multiTaskWorker
                    ? "до трёх задач одновременно"
                    : "по одной задаче"}
                </li>
              </ul>
            </div>
          </div>
        )}
      </section>
      <section className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="border-be px-4 py-3 text-sm font-semibold">
          История запусков
        </div>
        {overviewLoading && !overview ? (
          <p className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 motion-safe:animate-spin" />
            Загружаем историю…
          </p>
        ) : overview && overview.recentRuns.length > 0 ? (
          <div className="divide-y">
            {overview.recentRuns.map((run) => (
              <WorkerRunRow key={run.id} run={run} />
            ))}
          </div>
        ) : (
          <p className="px-4 py-4 text-xs leading-5 text-muted-foreground">
            Воркер ещё ничего не запускал в этом проекте. Прогоны появятся здесь,
            когда диспетчер возьмёт задачу в работу.
          </p>
        )}
      </section>
    </div>
  );
}

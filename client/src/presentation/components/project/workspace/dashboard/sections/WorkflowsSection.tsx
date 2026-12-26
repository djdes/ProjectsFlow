import { useEffect, useState } from "react";
import { plural } from '@/lib/i18n/runtime';
import { Loader2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type { AutomationConfig } from "@/domain/automation/AutomationConfig";
import { SectionHeader } from "./sectionUi";
import type { DashboardContentProps } from "./types";
import { WorkflowRulesPanel } from "./WorkflowRulesPanel";

export function WorkflowsSection({
  project,
  canEdit,
  members,
  onOpenAutomation,
}: DashboardContentProps): React.ReactElement {
  const { automationRepository } = useContainer();
  const [automation, setAutomation] = useState<AutomationConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    void automationRepository
      .get(project.id)
      .then((value) => {
        if (!cancelled) setAutomation(value);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [automationRepository, project.id]);
  const states = [
    {
      label: "Автономный цикл",
      value: automation?.enabled
        ? automation.runStatus === "running"
          ? "Выполняется"
          : "Включён"
        : "Выключен",
      ok: Boolean(automation?.enabled),
    },
    {
      label: "Автономный диспетчер",
      value: project.dispatcherUserId ? "Назначен" : "Не назначен",
      ok: Boolean(project.dispatcherUserId),
    },
    {
      label: "Параллельная обработка",
      value: project.multiTaskWorker ? "До 3 задач" : "По одной задаче",
      ok: project.multiTaskWorker,
    },
    {
      label: "Репозиторий результата",
      value: project.gitRepoUrl ? "Подключён" : "Не подключён",
      ok: Boolean(project.gitRepoUrl),
    },
    {
      label: "Проверка коммитов",
      value: automation?.commitSyncEnabled
        ? `${String(automation.commitSyncHour).padStart(2, "0")}:${String(automation.commitSyncMinute).padStart(2, "0")}`
        : "Выключена",
      ok: Boolean(automation?.commitSyncEnabled),
    },
    {
      label: "Сводка по ответственным",
      value: automation?.assigneeDigestEnabled
        ? "Проект включён"
        : "Не включён",
      ok: Boolean(automation?.assigneeDigestEnabled),
    },
  ];
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Автоматизации"
        description="Единое окно существующего планировщика ProjectsFlow: лимиты, публикация, сводки и проверка коммитов."
        action={
          <Button size="sm" onClick={onOpenAutomation} disabled={!canEdit}>
            <Workflow className="me-1.5 size-4" />
            Открыть настройки
          </Button>
        }
      />
      <WorkflowRulesPanel project={project} canEdit={canEdit} members={members} />
      {loading ? (
        <div className="grid min-h-44 place-items-center rounded-xl text-sm text-muted-foreground bg-card shadow-card">
          <span>
            <Loader2 className="me-2 inline size-4 motion-safe:animate-spin" />
            Загружаем конфигурацию…
          </span>
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-warning-ink">
          Не удалось прочитать настройки автоматизации. Основной проект и задачи
          не затронуты.
        </div>
      ) : (
        automation && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <section className="rounded-xl p-4 bg-card shadow-card">
              <p className="text-xs font-medium text-muted-foreground">
                Прогресс цикла
              </p>
              <p className="mbs-2 text-lg font-semibold">
                {automation.tasksCreated} {plural(automation.tasksCreated, 'задача', 'задачи', 'задач')}
              </p>
              <p className="mbs-1 text-xs text-muted-foreground">
                {automation.runStatus === "running"
                  ? "Сейчас выполняется"
                  : automation.lastTaskAt
                    ? `Последняя: ${new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(automation.lastTaskAt))}`
                    : "Запусков пока не было"}
              </p>
            </section>
            <section className="rounded-xl p-4 bg-card shadow-card">
              <p className="text-xs font-medium text-muted-foreground">
                Лимит запуска
              </p>
              <p className="mbs-2 text-lg font-semibold">
                {automation.limitKind === "count"
                  ? `${automation.limitCount ?? 0} ${plural(automation.limitCount ?? 0, 'задача', 'задачи', 'задач')}`
                  : `${automation.limitMinutes ?? 0} ${plural(automation.limitMinutes ?? 0, 'минута', 'минуты', 'минут')}`}
              </p>
              <p className="mbs-1 text-xs text-muted-foreground">
                Пауза {automation.pauseMinSeconds}–{automation.pauseMaxSeconds}{" "}
                сек.
              </p>
            </section>
            <section className="rounded-xl p-4 bg-card shadow-card">
              <p className="text-xs font-medium text-muted-foreground">
                Публикация
              </p>
              <p className="mbs-2 text-lg font-semibold">
                {automation.deployMethod === "github_auto"
                  ? "GitHub Actions"
                  : automation.deployMethod === "ssh_manual"
                    ? "SSH-команда"
                    : automation.deployMethod === "auto"
                      ? "По инструкции"
                      : "Без деплоя"}
              </p>
              <p className="mbs-1 text-xs text-muted-foreground">
                Review:{" "}
                {automation.ultracodeReviewEnabled ? "включён" : "выключен"}
              </p>
            </section>
            <section className="rounded-xl p-4 bg-card shadow-card">
              <p className="text-xs font-medium text-muted-foreground">
                Активные критерии
              </p>
              <p className="mbs-2 text-lg font-semibold">
                {
                  automation.criteria.filter((criterion) => criterion.enabled)
                    .length
                }{" "}
                из {automation.criteria.length}
              </p>
              <p className="mbs-1 text-xs text-muted-foreground">
                Режим: {automation.ralphMode || "по умолчанию"}
              </p>
            </section>
          </div>
        )
      )}
      <section className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="bg-panel px-4 py-3">
          <p className="text-sm font-semibold">Готовность проекта</p>
          <p className="mbs-1 text-xs text-muted-foreground">
            Перед запуском планировщик проверит эти реальные настройки.
          </p>
        </div>
        <div className="divide-y">
          {states.map((state) => (
            <div
              key={state.label}
              className="flex items-center gap-3 px-4 py-4"
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  state.ok ? "bg-done" : "bg-warning",
                )}
              />
              <span className="min-w-0 flex-1 text-sm font-medium">
                {state.label}
              </span>
              <span className="text-sm text-muted-foreground">
                {state.value}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

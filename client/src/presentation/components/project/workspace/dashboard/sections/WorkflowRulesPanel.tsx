import { useEffect, useId, useState } from "react";
import { Loader2, Trash2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type { Project } from "@/domain/project/Project";
import type { ProjectMember } from "@/domain/project/ProjectMembership";
import {
  WORKFLOW_PRIORITIES,
  WORKFLOW_TASK_STATUSES,
  WORKFLOW_WEBHOOK_EVENTS,
} from "@/application/automation/WorkflowRepository";
import type {
  CreateWorkflowInput,
  WorkflowAction,
  WorkflowPriority,
  WorkflowRule,
  WorkflowTaskStatus,
  WorkflowTrigger,
  WorkflowWebhookEvent,
} from "@/application/automation/WorkflowRepository";
import { Input } from "@/components/ui/input";
import {
  WORKFLOW_ACTION_LABELS,
  WORKFLOW_PRIORITY_LABELS,
  WORKFLOW_STATUS_LABELS,
  WORKFLOW_TRIGGER_LABELS,
  describeAction,
  describeLastRun,
  describeTrigger,
} from "./workflowLabels";

const selectCls = "h-9 w-full rounded-lg border bg-background px-2 text-sm";

// Конструктор правил «событие → действие» поверх статуса автономного цикла (срез 8).
// Замкнутые триггеры/действия — те же, что валидируются на сервере. Никаких выражений над
// данными: пользователь лишь выбирает тип события и тип действия из фиксированных списков.
export function WorkflowRulesPanel({
  project,
  canEdit,
  members,
}: {
  project: Project;
  canEdit: boolean;
  members: readonly ProjectMember[];
}): React.ReactElement {
  const { workflowRepository } = useContainer();
  const triggerId = useId();
  const actionId = useId();
  const [rules, setRules] = useState<readonly WorkflowRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Черновик нового правила.
  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState<WorkflowTrigger["type"]>("task_status_changed");
  const [status, setStatus] = useState<WorkflowTaskStatus>("done");
  const [hoursBefore, setHoursBefore] = useState(24);
  const [webhookKey, setWebhookKey] = useState("");
  const [actionType, setActionType] = useState<WorkflowAction["type"]>("send_telegram");
  const [assigneeUserId, setAssigneeUserId] = useState<string>(members[0]?.userId ?? "");
  const [priority, setPriority] = useState<WorkflowPriority>(2);
  const [message, setMessage] = useState("");
  const [event, setEvent] = useState<WorkflowWebhookEvent>("task.status_changed");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    void workflowRepository
      .list(project.id)
      .then((value) => {
        if (!cancelled) setRules(value);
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
  }, [workflowRepository, project.id]);

  function buildTrigger(): WorkflowTrigger {
    switch (triggerType) {
      case "task_created":
        return { type: "task_created" };
      case "task_status_changed":
        return { type: "task_status_changed", status };
      case "task_deadline_approaching":
        return { type: "task_deadline_approaching", hoursBefore };
      case "webhook_received":
        return { type: "webhook_received", key: webhookKey.trim() };
    }
  }

  function buildAction(): WorkflowAction {
    switch (actionType) {
      case "delegate":
        return { type: "delegate", assigneeUserId };
      case "set_priority":
        return { type: "set_priority", priority };
      case "send_telegram":
        return { type: "send_telegram", message: message.trim() };
      case "trigger_webhook":
        return { type: "trigger_webhook", event };
    }
  }

  async function handleCreate(): Promise<void> {
    const input: CreateWorkflowInput = {
      name: name.trim(),
      trigger: buildTrigger(),
      action: buildAction(),
    };
    if (!input.name) {
      toast.error("Укажите название правила");
      return;
    }
    setCreating(true);
    try {
      const created = await workflowRepository.create(project.id, input);
      setRules((prev) => [...prev, created]);
      setName("");
      setMessage("");
      toast.success("Правило создано");
    } catch {
      toast.error("Не удалось создать правило. Проверьте параметры.");
    } finally {
      setCreating(false);
    }
  }

  async function handleToggle(rule: WorkflowRule): Promise<void> {
    setBusyId(rule.id);
    try {
      const updated = await workflowRepository.update(project.id, rule.id, {
        enabled: !rule.enabled,
      });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
    } catch {
      toast.error("Не удалось изменить правило");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(rule: WorkflowRule): Promise<void> {
    setBusyId(rule.id);
    try {
      await workflowRepository.remove(project.id, rule.id);
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
    } catch {
      toast.error("Не удалось удалить правило");
    } finally {
      setBusyId(null);
    }
  }

  const memberLabel = (userId: string): string =>
    members.find((m) => m.userId === userId)?.user.displayName ?? userId;

  return (
    <section className="overflow-clip rounded-xl bg-card shadow-card">
      <div className="bg-panel px-4 py-3">
        <p className="text-sm font-semibold">Правила «событие → действие»</p>
        <p className="mbs-1 text-xs text-muted-foreground">
          Конструктор поверх автономного цикла: замкнутый набор триггеров и действий над
          задачами, дедлайнами и вебхуками. Правило, зациклившее само себя, сервер отключает
          автоматически.
        </p>
      </div>

      {loading ? (
        <p className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 motion-safe:animate-spin" />
          Загружаем правила…
        </p>
      ) : loadError ? (
        <p className="px-4 py-4 text-sm text-warning">
          Не удалось прочитать правила. Проект и задачи не затронуты.
        </p>
      ) : rules.length === 0 ? (
        <p className="px-4 py-4 text-xs leading-5 text-muted-foreground">
          Правил пока нет. Соберите первое ниже — например «Задача → Готово ⇒ сообщение в
          Telegram».
        </p>
      ) : (
        <div className="divide-y">
          {rules.map((rule) => (
            <div key={rule.id} className="flex items-center gap-3 px-4 py-3">
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  rule.enabled ? "bg-done" : "bg-muted-foreground/40",
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium sm:truncate">{rule.name}</p>
                <p className="break-words text-xs text-muted-foreground sm:truncate">
                  {describeTrigger(rule.trigger)} ⇒ {describeAction(rule.action)}
                  {rule.action.type === "delegate"
                    ? ` (${memberLabel(rule.action.assigneeUserId)})`
                    : ""}
                </p>
                {rule.lastStatus ? (() => {
                  const run = describeLastRun(rule.lastStatus, rule.lastRunAt);
                  return (
                    <p
                      className={cn(
                        "mbs-0.5 break-words text-2xs sm:truncate",
                        run.warn ? "text-warning" : "text-muted-foreground",
                      )}
                      title={run.text}
                    >
                      {run.text}
                    </p>
                  );
                })() : null}
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={!canEdit || busyId === rule.id}
                onClick={() => void handleToggle(rule)}
              >
                {rule.enabled ? "Выключить" : "Включить"}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={!canEdit || busyId === rule.id}
                onClick={() => void handleDelete(rule)}
                aria-label="Удалить правило"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {canEdit && (
        <div className="space-y-3 border-bs bg-panel p-4">
          <p className="text-xs font-semibold text-muted-foreground">Новое правило</p>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название правила"
            maxLength={120}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor={triggerId} className="text-xs font-medium text-muted-foreground">Событие (триггер)</label>
              <select
                id={triggerId}
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as WorkflowTrigger["type"])}
                className={selectCls}
              >
                {(Object.keys(WORKFLOW_TRIGGER_LABELS) as WorkflowTrigger["type"][]).map((t) => (
                  <option key={t} value={t}>
                    {WORKFLOW_TRIGGER_LABELS[t]}
                  </option>
                ))}
              </select>
              {triggerType === "task_status_changed" && (
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as WorkflowTaskStatus)}
                  className={selectCls}
                >
                  {WORKFLOW_TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {WORKFLOW_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              )}
              {triggerType === "task_deadline_approaching" && (
                <Input
                  type="number"
                  min={1}
                  max={168}
                  value={hoursBefore}
                  onChange={(e) => setHoursBefore(Number(e.target.value))}
                  placeholder="Часов до дедлайна"
                />
              )}
              {triggerType === "webhook_received" && (
                <Input
                  value={webhookKey}
                  onChange={(e) => setWebhookKey(e.target.value)}
                  placeholder="ключ вебхука (a-z0-9_-)"
                  maxLength={64}
                />
              )}
            </div>
            <div className="space-y-2">
              <label htmlFor={actionId} className="text-xs font-medium text-muted-foreground">Действие</label>
              <select
                id={actionId}
                value={actionType}
                onChange={(e) => setActionType(e.target.value as WorkflowAction["type"])}
                className={selectCls}
              >
                {(Object.keys(WORKFLOW_ACTION_LABELS) as WorkflowAction["type"][]).map((a) => (
                  <option key={a} value={a}>
                    {WORKFLOW_ACTION_LABELS[a]}
                  </option>
                ))}
              </select>
              {actionType === "delegate" && (
                <select
                  value={assigneeUserId}
                  onChange={(e) => setAssigneeUserId(e.target.value)}
                  className={selectCls}
                >
                  {members.length === 0 ? (
                    <option value="">Нет участников</option>
                  ) : (
                    members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.user.displayName}
                      </option>
                    ))
                  )}
                </select>
              )}
              {actionType === "set_priority" && (
                <select
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value) as WorkflowPriority)}
                  className={selectCls}
                >
                  {WORKFLOW_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {WORKFLOW_PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              )}
              {actionType === "send_telegram" && (
                <Input
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Текст сообщения"
                  maxLength={1000}
                />
              )}
              {actionType === "trigger_webhook" && (
                <select
                  value={event}
                  onChange={(e) => setEvent(e.target.value as WorkflowWebhookEvent)}
                  className={selectCls}
                >
                  {WORKFLOW_WEBHOOK_EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => void handleCreate()} disabled={creating}>
              {creating ? (
                <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
              ) : (
                <Workflow className="me-1.5 size-4" />
              )}
              Добавить правило
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

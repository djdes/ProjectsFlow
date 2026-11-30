import type {
  WorkflowAction,
  WorkflowPriority,
  WorkflowTaskStatus,
  WorkflowTrigger,
} from "@/application/automation/WorkflowRepository";

// Человекочитаемые ярлыки замкнутых наборов правил (событие → действие).
export const WORKFLOW_STATUS_LABELS: Record<WorkflowTaskStatus, string> = {
  backlog: "Бэклог",
  todo: "К выполнению",
  in_progress: "У воркера",
  awaiting_clarification: "Ждёт уточнения",
  done: "Готово",
  manual: "Ручная",
};

export const WORKFLOW_PRIORITY_LABELS: Record<WorkflowPriority, string> = {
  1: "Срочный",
  2: "Высокий",
  3: "Средний",
  4: "Низкий",
};

export const WORKFLOW_TRIGGER_LABELS: Record<WorkflowTrigger["type"], string> = {
  task_created: "Задача создана",
  task_status_changed: "Задача перешла в статус",
  task_deadline_approaching: "До дедлайна осталось ≤ N часов",
  webhook_received: "Пришёл входящий вебхук",
};

export const WORKFLOW_ACTION_LABELS: Record<WorkflowAction["type"], string> = {
  delegate: "Делегировать участнику",
  set_priority: "Выставить приоритет",
  send_telegram: "Отправить в Telegram",
  trigger_webhook: "Дёрнуть исходящий вебхук",
};

export function describeTrigger(trigger: WorkflowTrigger): string {
  switch (trigger.type) {
    case "task_created":
      return "Когда задача создана";
    case "task_status_changed":
      return `Когда задача → «${WORKFLOW_STATUS_LABELS[trigger.status]}»`;
    case "task_deadline_approaching":
      return `Когда до дедлайна ≤ ${trigger.hoursBefore} ч`;
    case "webhook_received":
      return `Когда пришёл вебхук «${trigger.key}»`;
  }
}

export function describeAction(action: WorkflowAction): string {
  switch (action.type) {
    case "delegate":
      return "делегировать участнику";
    case "set_priority":
      return `выставить приоритет «${WORKFLOW_PRIORITY_LABELS[action.priority]}»`;
    case "send_telegram":
      return "отправить в Telegram";
    case "trigger_webhook":
      return `дёрнуть вебхук на событии ${action.event}`;
  }
}

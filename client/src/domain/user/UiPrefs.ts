// Персональные UI-настройки клиента, сохраняемые за аккаунтом (users.ui_prefs, db/069).
// Обобщённый «мешок» preferences: сейчас хранит только группировку личного блока,
// но рассчитан на расширение без новых миграций. Зеркало server/src/domain/user/UiPrefs.ts.

// Режим группировки личного блока на «Входящих».
// project — по проекту (дефолт, как было исторически); created — по дате создания;
// deadline — по дедлайну; priority — по приоритету; taskType — по типу (Фича/Баг).
export const ASSIGNED_GROUPINGS = ['project', 'created', 'deadline', 'priority', 'taskType'] as const;
export type AssignedGrouping = (typeof ASSIGNED_GROUPINGS)[number];

// Дефолт — «проект» (дизайн C4 «Одна доска»): «Входящие» открываются очередью по проектам
// рядом с закреплённой колонкой «В работе»; срок/дата/приоритет/тип — по выбору в «Фильтрах».
// Сохранённый выбор пользователя (users.ui_prefs) дефолт не перебивает.
export const DEFAULT_ASSIGNED_GROUPING: AssignedGrouping = 'project';

// Человекочитаемые подписи режимов — для дропдауна. Кириллица (пользовательские строки).
export const ASSIGNED_GROUPING_LABELS: Record<AssignedGrouping, string> = {
  project: 'Проект',
  created: 'Дата создания',
  deadline: 'Дедлайн',
  priority: 'Приоритет',
  taskType: 'Тип',
};

// Ключи строк-свойств в окне задачи. Порядок ниже — дефолтный;
// новые ключи normalizeTaskPropertyOrder дописывает в конец сохранённого порядка
// (кроме перечисленных в TASK_PROPERTY_INSERT_AFTER — те встают к своему соседу).
export const TASK_PROPERTY_KEYS = [
  'status',
  'project',
  'assignee',
  // «Кто утверждает» — справочный ряд с lead/owner пространства, рядом с исполнителем.
  'approver',
  'deadline',
  // Повтор задачи (db/185) — продолжение срока: от срока считается следующий повтор.
  'recurrence',
  'priority',
  'taskType',
  // Релиз / спринт задачи (db/204) — рядом с типом.
  'milestone',
  'mode',
  // Режим запуска воркера (db/188) — рядом с режимом Ralph.
  'runMode',
  'files',
] as const;
export type TaskPropertyKey = (typeof TASK_PROPERTY_KEYS)[number];

// Новые строки, которым место рядом с уже существующей: у людей с сохранённым порядком
// «Повтор» появляется прямо под «Сроком», а не после «Файлов».
const TASK_PROPERTY_INSERT_AFTER: Partial<Record<TaskPropertyKey, TaskPropertyKey>> = {
  recurrence: 'deadline',
  milestone: 'taskType',
  runMode: 'mode',
};

// Нормализуем сохранённый порядок: оставляем только известные ключи, дополняем
// недостающими в дефолтном порядке (устойчиво к добавлению новых свойств в будущем).
export function normalizeTaskPropertyOrder(saved: readonly string[] | undefined): TaskPropertyKey[] {
  const known = new Set<string>(TASK_PROPERTY_KEYS);
  const seen = new Set<string>();
  const out: TaskPropertyKey[] = [];
  for (const k of saved ?? []) {
    if (known.has(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k as TaskPropertyKey);
    }
  }
  for (const k of TASK_PROPERTY_KEYS) {
    if (seen.has(k)) continue;
    // Ключ, появившийся после сохранения порядка, встаёт к своему соседу (если тот есть
    // в списке), остальные — в конец, как раньше.
    const anchor = TASK_PROPERTY_INSERT_AFTER[k];
    const at = anchor ? out.indexOf(anchor) : -1;
    if (at >= 0) out.splice(at + 1, 0, k);
    else out.push(k);
    seen.add(k);
  }
  return out;
}

export function reorderTaskProperties(
  order: readonly TaskPropertyKey[], from: TaskPropertyKey, to: TaskPropertyKey,
): TaskPropertyKey[] {
  const next = [...order];
  const source = next.indexOf(from);
  const target = next.indexOf(to);
  if (source < 0 || target < 0 || source === target) return next;
  next.splice(target, 0, next.splice(source, 1)[0]);
  return next;
}

export type UiPrefs = {
  readonly inboxAssignedGrouping?: AssignedGrouping;
  // Порядок строк-свойств окна задачи (TaskPropertyKey[]). Один на пользователя, все проекты.
  readonly taskPropertyOrder?: readonly string[];
  // Ширина левой панели (px), тянется ручкой у правого края. За аккаунтом → одинакова
  // во всех пространствах и переживает перезагрузку. Клиент дополнительно кэширует в localStorage.
  readonly sidebarWidth?: number;
};

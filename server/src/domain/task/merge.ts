import type { TaskStatus } from './Task.js';
import { checklistItems } from './checklist.js';

// Слияние задач-дублей (spec 2026-11-30-task-merge-design.md). Чистые функции без I/O:
// конверт job'а диспетчера, разбор его ответа и правила слияния полей.

export type MergeTaskSnapshot = {
  readonly taskId: string;
  readonly projectId: string;
  readonly description: string;
  readonly comments: readonly { readonly author: string; readonly body: string; readonly createdAt: string }[];
};

export type MergeOutput = { readonly title: string; readonly description: string };

const ENVELOPE_KIND = 'task-merge';
const LABEL_MAX = 255;

// target — задача, на которую бросили (B, выживает); source — перетаскиваемая (A).
export function buildMergeJobInput(target: MergeTaskSnapshot, source: MergeTaskSnapshot): string {
  return JSON.stringify({ v: 1, kind: ENVELOPE_KIND, target, source });
}

// Диспетчер Ralph исполняет режим 'text': конверт { v: 1, instructions, input } (db/180).
// Так слияние идёт тем же путём, что и переформулировка задач ботом, когда серверная
// очередь ИИ выключена.
export function buildMergeTextEnvelope(instructions: string, mergeInput: string): string {
  return JSON.stringify({ v: 1, instructions, input: mergeInput });
}

export function parseMergeJobInput(text: string): { targetTaskId: string; sourceTaskId: string } | null {
  let parsed = safeJson(text);
  if (isRecord(parsed) && parsed['kind'] === undefined && typeof parsed['input'] === 'string') {
    parsed = safeJson(parsed['input']);
  }
  if (!isRecord(parsed) || parsed['kind'] !== ENVELOPE_KIND) return null;
  const target = parsed['target'];
  const source = parsed['source'];
  if (!isRecord(target) || !isRecord(source)) return null;
  const targetTaskId = target['taskId'];
  const sourceTaskId = source['taskId'];
  if (typeof targetTaskId !== 'string' || typeof sourceTaskId !== 'string') return null;
  return { targetTaskId, sourceTaskId };
}

// Ответ модели: JSON { title, description }, допускается обёртка ```json … ```.
export function parseMergeOutput(text: string): MergeOutput | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const parsed = safeJson((fenced ? fenced[1]! : text).trim());
  if (!isRecord(parsed)) return null;
  const title = parsed['title'];
  const description = parsed['description'];
  if (typeof title !== 'string' || !title.trim()) return null;
  if (typeof description !== 'string') return null;
  return { title: title.trim(), description: description.trim() };
}

// У задач нет колонки заголовка: карточка берёт первую строку описания.
export function composeMergedDescription(out: MergeOutput): string {
  const body = out.description.trim();
  return body ? `${out.title.trim()}\n\n${body}` : out.title.trim();
}

// Чеклист — данные (прогресс задачи), а не текст: пункты исходных задач, которых нет в ответе
// диспетчера, дописываем в конец с их отметкой. Сравнение — по тексту без учёта регистра.
export function appendMissingChecklistItems(merged: string, sources: readonly string[]): string {
  const present = new Set(checklistItems(merged).map((i) => i.text.toLowerCase()));
  const missing: string[] = [];
  for (const source of sources) {
    for (const item of checklistItems(source)) {
      const key = item.text.toLowerCase();
      if (present.has(key)) continue;
      present.add(key);
      missing.push(`- [${item.checked ? 'x' : ' '}] ${item.text}`);
    }
  }
  return missing.length ? `${merged.trimEnd()}\n\n${missing.join('\n')}` : merged;
}

type Scalars = { readonly deadline: string | null; readonly priority: number | null };

// Срок — более ранний, приоритет — более высокий (1 = «Срочно», меньше число — выше).
export function mergeScalarFields(target: Scalars, source: Scalars): Scalars {
  return {
    deadline: pickMin(target.deadline, source.deadline),
    priority: pickMin(target.priority, source.priority),
  };
}

export function isWorkerBusy(status: TaskStatus, hasRunningLiveSession: boolean): boolean {
  return hasRunningLiveSession || status === 'in_progress' || status === 'awaiting_clarification';
}

// Подпись задачи-источника для «из задачи «…»» и системного комментария.
export function mergeLabelOf(description: string): string {
  const line = description
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  return (line ?? 'Без названия').slice(0, LABEL_MAX);
}

function pickMin<T extends string | number>(a: T | null, b: T | null): T | null {
  if (a === null) return b;
  if (b === null) return a;
  return a <= b ? a : b;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

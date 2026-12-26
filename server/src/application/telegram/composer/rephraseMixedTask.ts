import type { GenerateLlmText } from '../../llm/LlmTextGenerator.js';
import type { LlmJsonSchema } from '../../llm/LlmTransport.js';
import { RUN_PROMPT_INSTRUCTIONS } from '../../llm/promptTemplate.js';

const REPHRASE_TIMEOUT_MS = 25_000;
// Жёсткий потолок на весь вызов: таймаут транспорта не покрывает получение токена, повтор
// после 401 и запасную модель — без потолка «⏳ Перефразирую задачу…» могло висеть минутами.
export const REPHRASE_HARD_LIMIT_MS = 40_000;

const REPHRASE_SCHEMA: LlmJsonSchema = {
  name: 'rephrase_group_task',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'body'],
    properties: {
      title: { type: 'string' },
      body: { type: 'string' },
    },
  },
};

export type RephrasedTask = { readonly title: string; readonly body: string };

// Смешанная группа: у проекта нет воркера, автор выбрал исполнителя-человека. Раньше задача
// уходила сырым текстом из чата (14.12.2026 — «этот микс D:\… СРОЧНО» без заголовка и
// перефразирования). Перефразируем через серверный ИИ, тот же, что выбирает проект группы:
// диспетчер для этого не нужен.
export type RephraseOutcome =
  | { readonly task: RephrasedTask; readonly failure: null }
  | { readonly task: null; readonly failure: string };

// Best-effort: любой сбой → null, задача создаётся как раньше.
export async function rephraseMixedTask(
  llm: GenerateLlmText | undefined,
  billedUserId: string,
  text: string,
  projectName: string,
): Promise<RephrasedTask | null> {
  return (await rephraseMixedTaskDetailed(llm, billedUserId, text, projectName)).task;
}

// То же, но с причиной сбоя — её показываем автору в Telegram, а не только в логе.
export async function rephraseMixedTaskDetailed(
  llm: GenerateLlmText | undefined,
  billedUserId: string,
  text: string,
  projectName: string,
  hardLimitMs = REPHRASE_HARD_LIMIT_MS,
): Promise<RephraseOutcome> {
  if (!llm) return { task: null, failure: 'ИИ не настроен на сервере' };
  if (text.trim().length === 0) return { task: null, failure: 'пустой текст сообщения' };
  const input =
    'Сообщение из рабочей Telegram-группы — задача для исполнителя-человека. Перепиши его в понятную ' +
    'задачу на русском: короткий заголовок (до 80 символов, повелительное наклонение) и описание. ' +
    'Сохрани все факты дословно: пути к файлам, ссылки, названия, числа, сроки, срочность. ' +
    'Ничего не выдумывай и не добавляй шагов, которых нет в сообщении. Обращения к боту и ' +
    'упоминания @ убери. Описание — простым текстом или коротким списком Markdown. ' +
    'Ответ строго JSON {"title":"…","body":"…"}.\n\n' +
    `=== ПРОЕКТ ===\n${projectName}\n\n=== СООБЩЕНИЕ ===\n${text.slice(0, 6000)}`;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error(`ИИ не ответил за ${Math.round(hardLimitMs / 1000)} с`));
    }, hardLimitMs);
  });
  try {
    const res = await Promise.race([
      llm.generate({
        billedUserId,
        tier: 'fast',
        instructions: RUN_PROMPT_INSTRUCTIONS,
        input,
        reasoningEffort: 'low',
        timeoutMs: REPHRASE_TIMEOUT_MS,
        signal: abort.signal,
        jsonSchema: REPHRASE_SCHEMA,
      }),
      deadline,
    ]);
    let parsed: { title?: unknown; body?: unknown };
    try {
      parsed = JSON.parse(res.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) as typeof parsed;
    } catch {
      return { task: null, failure: 'ИИ вернул ответ не в том формате' };
    }
    const title = typeof parsed.title === 'string' ? parsed.title.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim() : '';
    if (!title || !body) return { task: null, failure: 'ИИ вернул пустой заголовок или описание' };
    return { task: { title, body }, failure: null };
  } catch (err) {
    console.warn('[tg-mixed] AI rephrase failed:', err);
    return { task: null, failure: errorText(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const oneLine = raw.replace(/\s+/g, ' ').trim();
  return (oneLine || 'неизвестная ошибка').slice(0, 200);
}

export function rephrasedDescription(task: RephrasedTask): string {
  return `**${task.title}**\n\n${task.body}`;
}

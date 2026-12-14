import type { GenerateLlmText } from '../../llm/LlmTextGenerator.js';
import type { LlmJsonSchema } from '../../llm/LlmTransport.js';
import { RUN_PROMPT_INSTRUCTIONS } from '../../llm/promptTemplate.js';

const REPHRASE_TIMEOUT_MS = 25_000;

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
// диспетчер для этого не нужен. Best-effort: любой сбой → null, задача создаётся как раньше.
export async function rephraseMixedTask(
  llm: GenerateLlmText | undefined,
  billedUserId: string,
  text: string,
  projectName: string,
): Promise<RephrasedTask | null> {
  if (!llm || text.trim().length === 0) return null;
  const input =
    'Сообщение из рабочей Telegram-группы — задача для исполнителя-человека. Перепиши его в понятную ' +
    'задачу на русском: короткий заголовок (до 80 символов, повелительное наклонение) и описание. ' +
    'Сохрани все факты дословно: пути к файлам, ссылки, названия, числа, сроки, срочность. ' +
    'Ничего не выдумывай и не добавляй шагов, которых нет в сообщении. Обращения к боту и ' +
    'упоминания @ убери. Описание — простым текстом или коротким списком Markdown. ' +
    'Ответ строго JSON {"title":"…","body":"…"}.\n\n' +
    `=== ПРОЕКТ ===\n${projectName}\n\n=== СООБЩЕНИЕ ===\n${text.slice(0, 6000)}`;
  try {
    const res = await llm.generate({
      billedUserId,
      tier: 'fast',
      instructions: RUN_PROMPT_INSTRUCTIONS,
      input,
      reasoningEffort: 'low',
      timeoutMs: REPHRASE_TIMEOUT_MS,
      jsonSchema: REPHRASE_SCHEMA,
    });
    const parsed = JSON.parse(res.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) as {
      title?: unknown;
      body?: unknown;
    };
    const title = typeof parsed.title === 'string' ? parsed.title.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim() : '';
    if (!title || !body) return null;
    return { title, body };
  } catch (err) {
    console.warn('[tg-mixed] AI rephrase failed:', err);
    return null;
  }
}

export function rephrasedDescription(task: RephrasedTask): string {
  return `**${task.title}**\n\n${task.body}`;
}

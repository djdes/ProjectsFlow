// ИИ-сводка «что сделано» по задаче на утверждении (db/186, db/201): 2–3 короткие строки,
// структурированный чек-лист требований против диффа, пары скриншотов «до/после» и ссылка на PR.
// Хранится одна запись на задачу вместе с хэшем входа — пока вход тот же, модель повторно не зовём.

export type ApprovalChecklistStatus = 'met' | 'partial' | 'missing';

export type ApprovalChecklistItem = {
  readonly requirement: string;
  readonly status: ApprovalChecklistStatus;
  readonly evidence: string;
};

export type ApprovalScreenshotViewport = 'desktop' | 'mobile';

export type ApprovalScreenshotPair = {
  readonly viewport: ApprovalScreenshotViewport;
  readonly label: string;
  readonly beforeUrl: string | null;
  readonly afterUrl: string | null;
};

export type ApprovalPrState = 'open' | 'closed' | 'merged';

export type ApprovalPrInfo = {
  readonly number: number;
  readonly url: string;
  readonly branch: string | null;
  readonly state: ApprovalPrState | null;
  readonly mergeable: boolean | null;
};

export type StoredApprovalSummary = {
  readonly taskId: string;
  readonly inputHash: string;
  readonly summary: string;
  readonly checklist: readonly ApprovalChecklistItem[];
  readonly screenshots: readonly ApprovalScreenshotPair[];
  readonly pr: ApprovalPrInfo | null;
  readonly generatedAt: Date;
};

// Ответ эндпоинта. summary=null — ИИ-сводки нет (подписка недоступна, нет текстовых данных или
// задача не на утверждении). При этом для задачи на утверждении могут быть найдены screenshots и pr.
export type ApprovalSummaryResult = {
  readonly summary: string | null;
  readonly generatedAt: Date | null;
  readonly checklist: readonly ApprovalChecklistItem[];
  readonly screenshots: readonly ApprovalScreenshotPair[];
  readonly pr: ApprovalPrInfo | null;
};

export const EMPTY_APPROVAL_SUMMARY: ApprovalSummaryResult = {
  summary: null,
  generatedAt: null,
  checklist: [],
  screenshots: [],
  pr: null,
};

export const APPROVAL_SUMMARY_MAX_LINES = 3;
const MAX_LINE_CHARS = 220;
const MAX_CHECKLIST_ITEMS = 12;
const MAX_REQUIREMENT_CHARS = 240;
const MAX_EVIDENCE_CHARS = 400;
const MAX_SCREENSHOT_PAIRS = 12;

// Ответ модели → не больше трёх простых строк. Модель просят писать без markdown, но
// заголовки, маркеры списков и выделение всё равно иногда приходят — снимаем их здесь,
// чтобы карточка не показывала «## Итог» или «**…**».
export function normalizeApprovalSummary(raw: string): string | null {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    // Заголовок — не строка сводки, а подпись к ней: выбрасываем целиком.
    .filter((line) => !/^\s*#{1,6}\s/.test(line))
    .map((line) => cleanInline(line))
    .filter((line) => line.length > 0 && !/^(?:итог|сводка|резюме|summary)\s*:?$/i.test(line))
    .slice(0, APPROVAL_SUMMARY_MAX_LINES)
    .map((line) => clip(line, MAX_LINE_CHARS));
  return lines.length > 0 ? lines.join('\n') : null;
}

export function normalizeApprovalChecklist(raw: unknown): ApprovalChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ApprovalChecklistItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const requirement = typeof rec['requirement'] === 'string' ? clip(cleanInline(rec['requirement']), MAX_REQUIREMENT_CHARS) : '';
    if (!requirement) continue;
    const key = requirement.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const status = normalizeChecklistStatus(rec['status']);
    const evidence = typeof rec['evidence'] === 'string' ? clip(cleanInline(rec['evidence']), MAX_EVIDENCE_CHARS) : '';
    items.push({ requirement, status, evidence });
    if (items.length >= MAX_CHECKLIST_ITEMS) break;
  }
  return items;
}

export function normalizeApprovalScreenshots(raw: unknown): ApprovalScreenshotPair[] {
  if (!Array.isArray(raw)) return [];
  const out: ApprovalScreenshotPair[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const viewport: ApprovalScreenshotViewport = rec['viewport'] === 'mobile' ? 'mobile' : 'desktop';
    const label = typeof rec['label'] === 'string' && rec['label'].trim()
      ? clip(rec['label'].trim(), 120)
      : viewport === 'mobile'
        ? 'Мобильный'
        : 'Десктоп';
    const beforeUrl = sanitizeScreenshotUrl(rec['beforeUrl']);
    const afterUrl = sanitizeScreenshotUrl(rec['afterUrl']);
    if (!beforeUrl && !afterUrl) continue;
    out.push({ viewport, label, beforeUrl, afterUrl });
    if (out.length >= MAX_SCREENSHOT_PAIRS) break;
  }
  return out;
}

export function parseApprovalLlmResponse(raw: string): {
  readonly summary: string | null;
  readonly checklist: readonly ApprovalChecklistItem[];
} {
  const trimmed = raw.trim();
  if (!trimmed) return { summary: null, checklist: [] };
  const stripped = trimmed.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  if (stripped.startsWith('{') && stripped.endsWith('}')) {
    try {
      const parsed = JSON.parse(stripped) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const rawSummary = typeof parsed['summary'] === 'string' ? parsed['summary'] : '';
        const summary = normalizeApprovalSummary(rawSummary);
        const checklist = normalizeApprovalChecklist(parsed['checklist']);
        if (summary || checklist.length > 0) {
          return { summary, checklist };
        }
      }
    } catch {
      // Модель вернула невалидный JSON — падаем на текстовый фолбэк.
    }
  }
  return {
    summary: normalizeApprovalSummary(raw),
    checklist: [],
  };
}

function normalizeChecklistStatus(value: unknown): ApprovalChecklistStatus {
  if (value === 'met' || value === 'partial' || value === 'missing') return value;
  return 'partial';
}

function sanitizeScreenshotUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/attachments/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed.slice(0, 1024);
  }
  return null;
}

function cleanInline(line: string): string {
  return line
    .replace(/^\s*(?:>\s*|[-*•·–—]\s+|\d{1,2}[.)]\s+)/, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

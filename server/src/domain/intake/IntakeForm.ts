import type { TaskPriority, TaskStatus, TaskType } from '../task/Task.js';

export const INTAKE_SLUG_MIN = 3;
export const INTAKE_SLUG_MAX = 80;
export const INTAKE_TITLE_MAX = 160;
export const INTAKE_DESCRIPTION_MAX = 2000;
export const INTAKE_SUBMISSION_TITLE_MAX = 200;
export const INTAKE_SUBMISSION_DETAILS_MAX = 10_000;
export const INTAKE_SUBMITTER_NAME_MAX = 120;
export const INTAKE_SUBMITTER_EMAIL_MAX = 200;
export const MAX_INTAKE_SCREENSHOTS = 3;
export const MAX_INTAKE_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const MAX_INTAKE_FIELDS = 12;

export const ALLOWED_INTAKE_IMAGE_MIMES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const RESERVED_INTAKE_SLUGS: ReadonlySet<string> = new Set([
  'api',
  'admin',
  'track',
  'submit',
  'widget',
  'new',
  'edit',
  'login',
  'register',
]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;
const TRACKING_TOKEN_PATTERN = /^[a-f0-9]{32}$/i;

export type IntakeFormFieldType = 'text' | 'textarea' | 'select';

export type IntakeFormField = {
  readonly id: string;
  readonly label: string;
  readonly type: IntakeFormFieldType;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly options?: readonly string[];
};

export type IntakeForm = {
  readonly id: string;
  readonly projectId: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly enabled: boolean;
  readonly autoTriageAi: boolean;
  readonly fields: readonly IntakeFormField[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

export type IntakeSubmission = {
  readonly id: string;
  readonly formId: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly trackingToken: string;
  readonly submitterName: string | null;
  readonly submitterEmail: string | null;
  readonly createdAt: Date;
};

// Whitelisted public representation: never leaks projectId, internal flags, or IDs.
export type PublicIntakeForm = {
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly fields: readonly IntakeFormField[];
};

// Whitelisted read-only tracking status: never leaks taskId, projectId, internal comments, or assignees.
export type TrackedIntakeSubmission = {
  readonly slug: string;
  readonly formTitle: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly taskType: TaskType | null;
  readonly priority: TaskPriority | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type IntakeExtraFieldValue = {
  readonly label: string;
  readonly value: string;
};

export function normalizeIntakeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, INTAKE_SLUG_MAX);
}

export function isValidIntakeSlug(slug: string): boolean {
  if (slug.length < INTAKE_SLUG_MIN || slug.length > INTAKE_SLUG_MAX) return false;
  if (!SLUG_PATTERN.test(slug)) return false;
  if (slug.includes('--')) return false;
  if (RESERVED_INTAKE_SLUGS.has(slug)) return false;
  return true;
}

export function isValidTrackingToken(token: string): boolean {
  return TRACKING_TOKEN_PATTERN.test(token);
}

const CYRILLIC_MAP: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function suggestIntakeSlug(title: string, fallbackSuffix: string): string {
  const transliterated = title
    .toLowerCase()
    .split('')
    .map((ch) => CYRILLIC_MAP[ch] ?? ch)
    .join('');
  const base = normalizeIntakeSlug(transliterated);
  const cleanSuffix = normalizeIntakeSlug(fallbackSuffix).slice(0, 8) || 'form';
  if (base.length >= INTAKE_SLUG_MIN && isValidIntakeSlug(base)) {
    return base;
  }
  const combined = normalizeIntakeSlug(`${base || 'intake'}-${cleanSuffix}`);
  return isValidIntakeSlug(combined) ? combined : `intake-${cleanSuffix}`.slice(0, INTAKE_SLUG_MAX);
}

/**
 * Returns true if the hidden anti-spam honeypot field was filled in by a bot.
 */
export function isHoneypotTriggered(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== 'string') return true;
  return value.trim().length > 0;
}

export function parseIntakeFieldsJson(raw: string | null | undefined): readonly IntakeFormField[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: IntakeFormField[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec['id'] === 'string' ? rec['id'].trim().slice(0, 64) : '';
      const label = typeof rec['label'] === 'string' ? rec['label'].trim().slice(0, 120) : '';
      const type = rec['type'];
      if (!id || !label) continue;
      if (type !== 'text' && type !== 'textarea' && type !== 'select') continue;
      const options = Array.isArray(rec['options'])
        ? rec['options']
            .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
            .map((o) => o.trim().slice(0, 100))
            .slice(0, 20)
        : undefined;
      result.push({
        id,
        label,
        type,
        required: Boolean(rec['required']),
        ...(typeof rec['placeholder'] === 'string' && rec['placeholder'].trim()
          ? { placeholder: rec['placeholder'].trim().slice(0, 160) }
          : {}),
        ...(options && options.length > 0 ? { options } : {}),
      });
      if (result.length >= MAX_INTAKE_FIELDS) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function serializeIntakeFieldsJson(
  fields: readonly IntakeFormField[] | null | undefined,
): string | null {
  if (!fields || fields.length === 0) return null;
  const normalized = fields.slice(0, MAX_INTAKE_FIELDS).map((f) => ({
    id: f.id.trim().slice(0, 64),
    label: f.label.trim().slice(0, 120),
    type: f.type,
    ...(f.required ? { required: true } : {}),
    ...(f.placeholder?.trim() ? { placeholder: f.placeholder.trim().slice(0, 160) } : {}),
    ...(f.options && f.options.length > 0
      ? { options: f.options.map((o) => o.trim().slice(0, 100)).filter(Boolean).slice(0, 20) }
      : {}),
  }));
  return normalized.length > 0 ? JSON.stringify(normalized) : null;
}

export function buildIntakeTaskDescription(input: {
  readonly title: string;
  readonly details: string;
  readonly submitterName?: string | null;
  readonly submitterEmail?: string | null;
  readonly formTitle?: string | null;
  readonly extraFields?: readonly IntakeExtraFieldValue[];
  readonly aiSummary?: string | null;
  readonly pageUrl?: string | null;
  readonly screenshotCount?: number;
}): string {
  const cleanTitle = input.title.replace(/\r?\n+/g, ' ').trim();
  const cleanDetails = input.details.trim();
  const lines: string[] = [cleanTitle];

  if (input.aiSummary && input.aiSummary.trim()) {
    lines.push('', `> **ИИ-резюме:** ${input.aiSummary.trim()}`);
  }

  if (cleanDetails) {
    lines.push('', cleanDetails);
  }

  const validExtras = (input.extraFields ?? []).filter(
    (f) => f.label.trim().length > 0 && f.value.trim().length > 0,
  );
  if (validExtras.length > 0) {
    lines.push('');
    for (const f of validExtras) {
      lines.push(`- **${f.label.trim()}:** ${f.value.trim()}`);
    }
  }

  const meta: string[] = [];
  if (input.formTitle?.trim()) meta.push(`Форма: ${input.formTitle.trim()}`);
  if (input.submitterName?.trim()) meta.push(`Отправитель: ${input.submitterName.trim()}`);
  if (input.submitterEmail?.trim()) meta.push(`Email: ${input.submitterEmail.trim()}`);
  if (input.pageUrl?.trim()) meta.push(`Страница: ${input.pageUrl.trim()}`);
  if (input.screenshotCount && input.screenshotCount > 0) {
    meta.push(`Скриншотов приложено: ${input.screenshotCount}`);
  }

  if (meta.length > 0) {
    lines.push('', '---', ...meta.map((m) => `_${m}_`));
  }

  return lines.join('\n');
}

/**
 * Extracts a safe public single-line title from a task description without leaking
 * any internal notes, body details, or comments added later by the team.
 */
export function extractIntakeTaskTitle(description: string | null | undefined): string {
  if (!description) return 'Обращение';
  const firstLine = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) return 'Обращение';
  return firstLine.replace(/^#+\s*/, '').slice(0, INTAKE_SUBMISSION_TITLE_MAX);
}

/**
 * Builds an embeddable HTML <script> snippet for floating client intake widget.
 */
export function buildIntakeWidgetSnippet(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const safeSlug = encodeURIComponent(slug);
  return `<script src="${cleanOrigin}/api/public/intake/${safeSlug}/widget.js" defer></script>`;
}

export function buildIntakePublicUrl(origin: string, slug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/f/${encodeURIComponent(slug)}`;
}

export function buildIntakeTrackingUrl(origin: string, slug: string, trackingToken: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/f/${encodeURIComponent(slug)}/track/${encodeURIComponent(trackingToken)}`;
}

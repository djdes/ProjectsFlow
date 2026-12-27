import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LOCALE_NAMES, LOCALES, isLocale } from '../src/lib/i18n/locales.ts';
import { catalogLocales, readCatalog, type SourceCatalog, type Translation } from './catalogs.ts';
import { collect, problem, save, type Source } from './cli.ts';

// Delta translator for client/i18n catalogs via ProjectsFlow Codex gateway.
// Usage:
//   node --import tsx client/i18n/translate.ts --status-json [--existing | --all | de,fr]
//   node --import tsx client/i18n/translate.ts --existing [--prune] [--dry-run]
//   node --import tsx client/i18n/translate.ts de fr [--batch-size 80] [--concurrency 3]

export type CliOptions = {
  existing: boolean;
  all: boolean;
  locales: string[];
  statusJson: boolean;
  prune: boolean;
  dryRun: boolean;
  batchSize: number;
  concurrency: number;
  maxRetries: number;
};

export type LocaleStatus = {
  locale: string;
  translated: number;
  missing: number;
};

export type StatusSummary = {
  totalMessages: number;
  locales: LocaleStatus[];
  totalMissing: number;
};

export type MissingEntry = {
  key: string;
  plural: boolean;
  where: string[];
  en?: Translation;
  previousError?: string;
};

export type TextJobRunner = (input: string, instructions: string) => Promise<string>;

const DEFAULT_GATEWAY_URL = 'https://projectsflow.ru/api';
const DEFAULT_BATCH_SIZE = 80;
const DEFAULT_BATCH_CHARS = 16_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_JOB_TIMEOUT_MS = 300_000;

const CYRILLIC_LOCALES = new Set(['ru', 'be', 'kk', 'ky', 'tg', 'uk', 'bg', 'sr', 'mk']);
const VALID_PLURAL_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** Russian-only Cyrillic letters that do not exist in the target Cyrillic alphabet. */
const FORBIDDEN_CYRILLIC: Readonly<Record<string, RegExp>> = {
  uk: /[ыэъё]/i,
  be: /[ищъ]/i,
  bg: /[ыэё]/i,
  sr: /[ыэъёйщюяь]/i,
  mk: /[ыэъёйщюяь]/i,
};

const HINT_SUFFIX = / ⟨([^⟩]+)⟩$/;
const PLACEHOLDER_RE = /\{\d+\}/g;
const LETTER_RE = /\p{L}/gu;

const stripHint = (key: string): string => key.replace(HINT_SUFFIX, '');
const extractHint = (key: string): string | undefined => HINT_SUFFIX.exec(key)?.[1];
const placeholdersOf = (text: string): string => (text.match(PLACEHOLDER_RE) ?? []).sort().join();

function allowedLetterPattern(locale: string): RegExp {
  if (locale === 'el') return /[\p{Script=Greek}\p{Script=Latin}]/u;
  if (locale === 'hy') return /[\p{Script=Armenian}\p{Script=Latin}]/u;
  if (locale === 'ka') return /[\p{Script=Georgian}\p{Script=Latin}]/u;
  if (CYRILLIC_LOCALES.has(locale)) return /[\p{Script=Cyrillic}\p{Script=Latin}]/u;
  return /\p{Script=Latin}/u;
}

/**
 * Validates a single translated catalog entry beyond `problem()`:
 * checks plural shape/categories, placeholders, service markers, leaked `⟨...⟩` hints,
 * leftover Cyrillic in non-Cyrillic locales, and unexpected foreign script/letters.
 */
export function wrong(locale: string, key: string, plural: boolean, value: Translation | undefined): string | null {
  if (plural) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'plural forms expected';
    for (const [category, form] of Object.entries(value)) {
      if (!VALID_PLURAL_CATEGORIES.has(category)) return `unknown plural form: ${category}`;
      if (typeof form !== 'string' || !form.trim()) return `empty plural form: ${category}`;
    }
  }

  const baseProblem = problem(locale, key, plural, value);
  if (baseProblem) return baseProblem;

  const sourceBase = stripHint(key);
  const expectedPlaceholders = placeholdersOf(sourceBase);
  const texts = plural ? Object.values(value as Record<string, string>) : [value as string];
  const allowedLetter = allowedLetterPattern(locale);
  const isCyrillicLocale = CYRILLIC_LOCALES.has(locale);
  const forbiddenCyrillic = FORBIDDEN_CYRILLIC[locale];

  for (const text of texts) {
    if (plural && placeholdersOf(text) !== expectedPlaceholders) {
      return `plural placeholders differ: ${text}`;
    }
    if (/[⟨⟩]/.test(text) && !/[⟨⟩]/.test(sourceBase)) {
      return 'context hint ⟨…⟩ leaked into translation';
    }
    if (!isCyrillicLocale && /\p{Script=Cyrillic}/u.test(text)) {
      return 'cyrillic letters left in translation';
    }
    if (forbiddenCyrillic) {
      const bad = forbiddenCyrillic.exec(text);
      if (bad) return `foreign cyrillic letter "${bad[0]}" for ${locale}`;
    }
    for (const match of text.matchAll(LETTER_RE)) {
      const ch = match[0];
      if (!allowedLetter.test(ch) && !sourceBase.includes(ch)) {
        return `foreign letter "${ch}" for ${locale}`;
      }
    }
  }

  return null;
}

/** Splits items into batches bounded by both item count and serialized character budget. */
export function batches<T>(
  items: readonly T[],
  maxItems = DEFAULT_BATCH_SIZE,
  maxChars = DEFAULT_BATCH_CHARS,
  sizeOf: (item: T) => number = (item) => JSON.stringify(item).length,
): T[][] {
  if (items.length === 0) return [];
  const limitItems = Math.max(1, Math.floor(maxItems));
  const limitChars = Math.max(1, Math.floor(maxChars));
  const result: T[][] = [];
  let current: T[] = [];
  let chars = 0;

  for (const item of items) {
    const cost = Math.max(1, sizeOf(item));
    if (current.length > 0 && (current.length >= limitItems || chars + cost > limitChars)) {
      result.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += cost;
  }

  if (current.length > 0) result.push(current);
  return result;
}

/** Extracts and parses the JSON object returned by the LLM, tolerating code fences or wrapper prose. */
export function parseAnswer(raw: string): Record<string, Translation> {
  const trimmed = raw.replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('Empty translation response');

  const candidates: string[] = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('Expected a JSON object mapping indices to translations');
      }
      return parsed as Record<string, Translation>;
    } catch (error) {
      lastError = error;
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Invalid JSON translation response: ${message}`);
}

/** Computes coverage and missing delta counts for the given locales against collected source keys. */
export function missingSummary(
  source: ReadonlyMap<string, Source>,
  catalogs: Readonly<Record<string, SourceCatalog>>,
  locales: readonly string[],
): StatusSummary {
  const totalMessages = source.size;
  const entries: LocaleStatus[] = [];
  let totalMissing = 0;

  for (const locale of locales) {
    const catalog = catalogs[locale] ?? {};
    let translated = 0;
    for (const key of source.keys()) {
      if (Object.hasOwn(catalog, key)) translated += 1;
    }
    const missing = totalMessages - translated;
    totalMissing += missing;
    entries.push({ locale, translated, missing });
  }

  return { totalMessages, locales: entries, totalMissing };
}

function parsePositiveInt(flag: string, raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw)) throw new Error(`${flag} requires a positive integer`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${flag} must be >= 1`);
  return parsed;
}

function parseNonNegativeInt(flag: string, raw: string | undefined): number {
  if (!raw || !/^\d+$/.test(raw)) throw new Error(`${flag} requires a non-negative integer`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${flag} must be >= 0`);
  return parsed;
}

function pushLocaleTokens(raw: string, target: { existing: boolean; all: boolean; locales: string[] }): void {
  for (const token of raw.split(',').map((part) => part.trim()).filter(Boolean)) {
    if (token === 'existing') {
      target.existing = true;
      continue;
    }
    if (token === 'all') {
      target.all = true;
      continue;
    }
    if (token === 'ru') throw new Error('Locale "ru" is the source language and does not need a catalog');
    if (!isLocale(token)) throw new Error(`Unknown locale: ${token}`);
    if (!target.locales.includes(token)) target.locales.push(token);
  }
}

/** Parses CLI flags and locale selectors for `translate.ts`. */
export function parseCliArgs(argv: readonly string[]): CliOptions {
  const state = { existing: false, all: false, locales: [] as string[] };
  let statusJson = false;
  let prune = false;
  let dryRun = false;
  let batchSize = DEFAULT_BATCH_SIZE;
  let concurrency = DEFAULT_CONCURRENCY;
  let maxRetries = DEFAULT_MAX_RETRIES;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--existing') {
      state.existing = true;
    } else if (arg === '--all') {
      state.all = true;
    } else if (arg === '--status-json') {
      statusJson = true;
    } else if (arg === '--prune') {
      prune = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--locales') {
      const value = argv[++i];
      if (!value) throw new Error('--locales requires a value');
      pushLocaleTokens(value, state);
    } else if (arg.startsWith('--locales=')) {
      pushLocaleTokens(arg.slice('--locales='.length), state);
    } else if (arg === '--batch-size') {
      batchSize = parsePositiveInt('--batch-size', argv[++i]);
    } else if (arg.startsWith('--batch-size=')) {
      batchSize = parsePositiveInt('--batch-size', arg.slice('--batch-size='.length));
    } else if (arg === '--concurrency') {
      concurrency = parsePositiveInt('--concurrency', argv[++i]);
    } else if (arg.startsWith('--concurrency=')) {
      concurrency = parsePositiveInt('--concurrency', arg.slice('--concurrency='.length));
    } else if (arg === '--max-retries') {
      maxRetries = parseNonNegativeInt('--max-retries', argv[++i]);
    } else if (arg.startsWith('--max-retries=')) {
      maxRetries = parseNonNegativeInt('--max-retries', arg.slice('--max-retries='.length));
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      pushLocaleTokens(arg, state);
    }
  }

  // Default to --existing when no explicit locale list or --all was provided.
  if (!state.all && state.locales.length === 0) {
    state.existing = true;
  }

  return {
    existing: state.existing,
    all: state.all,
    locales: state.locales,
    statusJson,
    prune,
    dryRun,
    batchSize,
    concurrency,
    maxRetries,
  };
}

/** Ensures `en` is translated first whenever present so other locales get fresh English references. */
export function orderLocales(locales: readonly string[]): string[] {
  const unique = [...new Set(locales)].filter((locale) => locale !== 'ru');
  if (!unique.includes('en')) return unique;
  return ['en', ...unique.filter((locale) => locale !== 'en')];
}

export function resolveGatewayToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const tokenFile = env.CODEX_GATEWAY_TOKEN_FILE?.trim();
  if (tokenFile) {
    const fileToken = readFileSync(tokenFile, 'utf8').trim();
    if (fileToken) return fileToken;
  }
  const directToken = env.CODEX_GATEWAY_TOKEN?.trim();
  return directToken || null;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function createCodexGatewayRunner(
  token: string,
  baseUrl = process.env.CODEX_GATEWAY_URL ?? DEFAULT_GATEWAY_URL,
  timeoutMs = DEFAULT_JOB_TIMEOUT_MS,
): TextJobRunner {
  const base = baseUrl.replace(/\/+$/, '');
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  return async (input: string, instructions: string): Promise<string> => {
    let jobId = '';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const created = await fetch(`${base}/ai/text-jobs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ input, instructions }),
      });
      if (created.status === 429 && attempt < 3) {
        await sleep(5_000 * (attempt + 1));
        continue;
      }
      if (created.status !== 202) {
        throw new Error(`codex-gateway: POST ${created.status} ${await created.text()}`);
      }
      const payload = (await created.json()) as { id?: string };
      if (!payload.id) throw new Error('codex-gateway: POST 202 without job id');
      jobId = payload.id;
      break;
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = await fetch(`${base}/ai/text-jobs/${jobId}?wait=55`, { headers });
      if (res.status === 429 || res.status >= 500) {
        await sleep(3_000);
        continue;
      }
      if (!res.ok) {
        throw new Error(`codex-gateway: GET ${res.status} ${await res.text()}`);
      }
      const job = (await res.json()) as { status: string; text: string | null; error: string | null };
      if (job.status === 'succeeded') {
        if (!job.text) throw new Error(`codex-gateway: job ${jobId} succeeded with empty text`);
        return job.text;
      }
      if (job.status === 'failed' || job.status === 'cancelled') {
        throw new Error(`codex-gateway: ${job.status} ${job.error ?? ''}`.trim());
      }
    }

    throw new Error(`codex-gateway: timeout after ${timeoutMs}ms, job ${jobId}`);
  };
}

function buildPrompt(locale: string, batch: readonly MissingEntry[]): { instructions: string; input: string } {
  const languageName = isLocale(locale) ? LOCALE_NAMES[locale] : locale;
  const pluralForms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  const instructions = [
    `Translate UI messages of ProjectsFlow (a Kanban project management app) from Russian into ${languageName} (${locale}).`,
    'Return ONLY a valid JSON object mapping each numeric string key ("0", "1", …) to its translation. No markdown fences, no commentary.',
    'Rules:',
    '- Preserve every placeholder ({0}, {1}, …) and HTML service marker (<!-- ... -->) verbatim.',
    '- Keep brand/technical terms natural (ProjectsFlow, GitHub, API, JSON, URL, SSH, Markdown, Kanban, Claude, Codex, PWA).',
    '- NEVER include context hints (⟨...⟩), "hint", or "file" paths in the translated text.',
    `- For entries with "plural": true, return a JSON object with exact CLDR categories for ${locale}: ${JSON.stringify(pluralForms)}. Each value must be just the inflected word/phrase (no {0} unless present in source).`,
    `- Use strictly the native script of ${languageName} (${locale}) plus Latin only for technical/brand terms. Never leave untranslated Russian words.`,
    '- Match concise UI tone, capitalization, and trailing punctuation.',
  ].join('\n');

  const payload: Record<string, Record<string, unknown>> = {};
  batch.forEach((entry, index) => {
    const base = stripHint(entry.key);
    const hint = extractHint(entry.key);
    const file = entry.where[0]?.replace(/^src\/(presentation\/)?|:\d+$/g, '');
    const item: Record<string, unknown> = {
      ru: entry.plural ? base.split('|') : base,
    };
    if (entry.plural) item.plural = true;
    if (hint) item.hint = hint;
    if (entry.en !== undefined) item.en = entry.en;
    if (file) item.file = file;
    if (entry.previousError) item.fix = `Previous attempt rejected (${entry.previousError}); fix this.`;
    payload[String(index)] = item;
  });

  return { instructions, input: JSON.stringify(payload) };
}

async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async (): Promise<void> => {
    while (next < items.length) {
      const current = next++;
      results[current] = await worker(items[current]!, current);
    }
  };
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

function pruneExistingCatalogs(source: ReadonlyMap<string, Source>): void {
  for (const locale of catalogLocales()) {
    const existing = readCatalog(locale);
    const kept = Object.fromEntries(Object.entries(existing).filter(([key]) => source.has(key)));
    const removed = Object.keys(existing).length - Object.keys(kept).length;
    if (removed > 0 && Object.keys(kept).length > 0) {
      save(locale, kept);
      console.error(`[i18n] pruned ${removed} obsolete keys from ${locale}`);
    }
  }
}

function resolveTargetLocales(opts: CliOptions, existingLocales: readonly string[]): string[] {
  const selected = new Set<string>();
  if (opts.all) {
    for (const locale of LOCALES) {
      if (locale !== 'ru') selected.add(locale);
    }
  }
  if (opts.existing) {
    for (const locale of existingLocales) selected.add(locale);
  }
  for (const locale of opts.locales) selected.add(locale);
  return orderLocales([...selected]);
}

async function translateLocale(
  locale: string,
  source: ReadonlyMap<string, Source>,
  enCatalog: Readonly<SourceCatalog>,
  opts: CliOptions,
  runJob: TextJobRunner,
): Promise<{ added: number; remaining: number }> {
  const exists = catalogLocales().includes(locale);
  const catalog: SourceCatalog = exists ? { ...readCatalog(locale) } : {};

  let pending: MissingEntry[] = [...source.entries()]
    .filter(([key]) => !Object.hasOwn(catalog, key))
    .map(([key, info]) => ({
      key,
      plural: info.plural,
      where: info.where,
      en: locale === 'en' ? undefined : enCatalog[key],
    }));

  if (pending.length === 0) {
    console.error(`[i18n] ${locale}: 0 missing (skip)`);
    return { added: 0, remaining: 0 };
  }

  const initialCount = pending.length;
  if (opts.dryRun) {
    console.error(`[i18n] ${locale}: ${initialCount} missing (dry-run)`);
    return { added: 0, remaining: initialCount };
  }

  let addedTotal = 0;

  for (let round = 0; round <= opts.maxRetries && pending.length > 0; round += 1) {
    const roundBatchSize = round === 0 ? opts.batchSize : Math.min(opts.batchSize, 25);
    const roundBatches = batches(pending, roundBatchSize, DEFAULT_BATCH_CHARS);
    console.error(
      `[i18n] ${locale}: round ${round + 1}/${opts.maxRetries + 1}, ${pending.length} keys in ${roundBatches.length} batch(es)`,
    );

    const nextPending: MissingEntry[] = [];
    await mapConcurrent(roundBatches, opts.concurrency, async (batch, batchIdx) => {
      const { instructions, input } = buildPrompt(locale, batch);
      let answers: Record<string, Translation>;
      try {
        const raw = await runJob(input, instructions);
        answers = parseAnswer(raw);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`[i18n] ${locale} batch ${batchIdx + 1}: gateway/parse error: ${reason}`);
        for (const entry of batch) {
          nextPending.push({ ...entry, previousError: reason });
        }
        return;
      }

      let batchAdded = 0;
      batch.forEach((entry, itemIdx) => {
        const value = answers[String(itemIdx)];
        const reason = value === undefined ? 'missing from response' : wrong(locale, entry.key, entry.plural, value);
        if (reason) {
          nextPending.push({ ...entry, previousError: reason });
        } else {
          catalog[entry.key] = value;
          batchAdded += 1;
          addedTotal += 1;
        }
      });

      // Persist incrementally whenever valid entries were added; never write empty catalogs.
      if (batchAdded > 0 && Object.keys(catalog).length > 0) {
        save(locale, catalog);
      }
    });

    pending = nextPending;
  }

  console.error(`[i18n] ${locale}: added ${addedTotal}/${initialCount}, remaining ${pending.length}`);
  if (pending.length > 0) {
    for (const item of pending.slice(0, 10)) {
      console.error(`  - ${JSON.stringify(item.key)}: ${item.previousError ?? 'untranslated'}`);
    }
  }
  return { added: addedTotal, remaining: pending.length };
}

async function main(argv: string[]): Promise<void> {
  const opts = parseCliArgs(argv);
  const source = collect();

  if (opts.prune) {
    pruneExistingCatalogs(source);
  }

  const existingLocales = catalogLocales();
  let targetLocales = resolveTargetLocales(opts, existingLocales);

  const readAll = (locales: readonly string[]): Record<string, SourceCatalog> => {
    const map: Record<string, SourceCatalog> = {};
    for (const locale of locales) {
      map[locale] = existingLocales.includes(locale) ? readCatalog(locale) : {};
    }
    return map;
  };

  if (opts.statusJson) {
    const summary = missingSummary(source, readAll(targetLocales), targetLocales);
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  // Always translate `en` first whenever `en` itself has missing keys so other languages
  // receive fresh English reference strings.
  if (!targetLocales.includes('en') && existingLocales.includes('en')) {
    const enStatus = missingSummary(source, { en: readCatalog('en') }, ['en']);
    if (enStatus.totalMissing > 0) {
      targetLocales = ['en', ...targetLocales];
    }
  } else {
    targetLocales = orderLocales(targetLocales);
  }

  const before = missingSummary(source, readAll(targetLocales), targetLocales);
  if (before.totalMissing === 0) {
    console.error(`[i18n] all ${targetLocales.length} target catalog(s) are up to date (0 missing)`);
    return;
  }

  if (opts.dryRun) {
    for (const row of before.locales) {
      console.error(`[i18n] ${row.locale}: ${row.missing} missing (dry-run)`);
    }
    return;
  }

  const token = resolveGatewayToken();
  if (!token) {
    throw new Error('CODEX_GATEWAY_TOKEN or CODEX_GATEWAY_TOKEN_FILE is required to translate missing keys');
  }

  const runJob = createCodexGatewayRunner(token);
  let remainingTotal = 0;

  for (const locale of targetLocales) {
    const enCatalog = catalogLocales().includes('en') ? readCatalog('en') : {};
    const result = await translateLocale(locale, source, enCatalog, opts, runJob);
    remainingTotal += result.remaining;
  }

  if (remainingTotal > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

import type {
  ApprovalPrInfo,
  ApprovalScreenshotPair,
  ApprovalScreenshotViewport,
} from '../../domain/approval-summary/ApprovalSummary.js';
import type { LiveEvent } from '../../domain/live/LiveEvent.js';
import type { LiveSession } from '../../domain/live/LiveSession.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskAttachment } from '../../domain/task/TaskAttachment.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { TaskCommit } from '../../domain/task/TaskCommit.js';

// Сборка входа для ИИ-сводки и чек-листа полки «На утверждении»: из последнего LIVE-запуска,
// коммитов, комментариев и вложений — короткий текст с фактами, пары скриншотов «до/после»
// и ссылка на PR. Текст детерминирован (без «N часов назад» и локали), потому что от него
// считается хэш кэша: тот же вход — та же сводка и чек-лист из БД.

export type ApprovalEvidenceInput = {
  readonly task: Pick<Task, 'description' | 'assignee'>;
  // Последний запуск воркера по задаче и хвост его событий (по возрастанию seq).
  readonly session: LiveSession | null;
  readonly events: readonly LiveEvent[];
  readonly commits: readonly TaskCommit[];
  // Комментарии задачи в порядке создания (как отдаёт репозиторий).
  readonly comments: readonly TaskComment[];
  // Все вложения задачи (и описания, и комментариев). Опционально для обратной совместимости.
  readonly attachments?: readonly TaskAttachment[];
  // GitHub owner/repo проекта, чтобы распознавать короткие ссылки вида `PR #42`.
  readonly repo?: { readonly owner: string; readonly repo: string } | null;
};

export type ApprovalEvidence = {
  readonly taskText: string;
  readonly evidence: string;
  // false — о работе не известно ничего: ни сообщений воркера, ни файлов, ни проверок,
  // ни коммитов, ни комментариев. Модель тогда не спрашиваем.
  readonly hasEvidence: boolean;
  readonly screenshots: readonly ApprovalScreenshotPair[];
  readonly pr: ApprovalPrInfo | null;
};

const TASK_TEXT_MAX = 1_500;
const ASSISTANT_MESSAGES = 3;
const ASSISTANT_MESSAGE_MAX = 700;
const FILES_MAX = 25;
const DIFF_FILES_MAX = 4;
const DIFF_LINES_PER_FILE = 12;
const DIFF_LINE_MAX = 160;
const DIFF_TOTAL_MAX = 2_500;
const COMMITS_MAX = 10;
const COMMIT_MESSAGE_MAX = 160;
const COMMENTS_MAX = 4;
const COMMENT_MAX = 500;
const MAX_SCREENSHOT_PAIRS = 12;

const SESSION_STATUS_LABEL: Record<LiveSession['status'], string> = {
  running: 'ещё идёт',
  completed: 'завершён',
  failed: 'завершился ошибкой',
  timeout: 'прерван по таймауту',
  canceled: 'отменён',
};

const CHANGE_LABEL: Record<string, string> = {
  added: 'добавлен',
  modified: 'изменён',
  deleted: 'удалён',
  renamed: 'переименован',
};

type FileStat = { path: string; change: string; additions: number; deletions: number };

export function collectApprovalEvidence(input: ApprovalEvidenceInput): ApprovalEvidence {
  const sections: string[] = [];
  const session = input.session ? describeSession(input.session, input.events) : null;
  if (session) sections.push(session);
  const commits = describeCommits(input.commits);
  if (commits) sections.push(commits);
  const comments = describeComments(input.comments, input.task.assignee.userId);
  if (comments) sections.push(comments);

  const screenshots = extractApprovalScreenshots({
    taskDescription: input.task.description ?? '',
    comments: input.comments,
    assigneeUserId: input.task.assignee.userId,
    attachments: input.attachments ?? [],
  });

  const pr = extractApprovalPr({
    taskDescription: input.task.description ?? '',
    comments: input.comments,
    events: input.events,
    commits: input.commits,
    repo: input.repo ?? null,
  });

  return {
    taskText: clip(plainText(input.task.description ?? ''), TASK_TEXT_MAX) || '(текст задачи пуст)',
    evidence: sections.join('\n\n'),
    hasEvidence: sections.length > 0,
    screenshots,
    pr,
  };
}

// Извлечение ссылки на PR из комментариев, итоговых сообщений воркера, коммитов и описания.
// Приоритет: последние комментарии/сообщения воркера → коммиты → остальные комментарии → описание.
export function extractApprovalPr(input: {
  readonly taskDescription: string;
  readonly comments: readonly TaskComment[];
  readonly events: readonly LiveEvent[];
  readonly commits: readonly TaskCommit[];
  readonly repo: { readonly owner: string; readonly repo: string } | null;
}): ApprovalPrInfo | null {
  const agentAndRecentComments = [...input.comments].reverse().map((c) => c.body);
  const assistantTexts = [...input.events]
    .reverse()
    .filter((e) => e.kind === 'assistant_text' && typeof e.text === 'string')
    .map((e) => e.text!);
  const commitMessages = [...input.commits]
    .sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime())
    .map((c) => c.message);

  const orderedSources = [
    ...agentAndRecentComments,
    ...assistantTexts,
    ...commitMessages,
    input.taskDescription,
  ];

  // 1. Полная ссылка GitHub PR — самый надёжный сигнал.
  for (const text of orderedSources) {
    const match = /https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i.exec(text);
    if (!match) continue;
    const owner = match[1]!;
    const repoName = match[2]!;
    const number = Number(match[3]);
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    // Если у проекта задан репозиторий, предпочитаем совпадение, но не отбрасываем явную ссылку.
    if (
      input.repo &&
      (owner.toLowerCase() !== input.repo.owner.toLowerCase() || repoName.toLowerCase() !== input.repo.repo.toLowerCase())
    ) {
      continue;
    }
    return {
      number,
      url: `https://github.com/${owner}/${repoName}/pull/${number}`,
      branch: extractBranchHint(text) ?? extractBranchFromSources(orderedSources),
      state: null,
      mergeable: null,
    };
  }

  // 2. Короткое упоминание PR #N / pull/N / Merge pull request #N, если известен repo проекта.
  if (input.repo) {
    for (const text of orderedSources) {
      const mergeMatch = /Merge pull request #(\d+)\s+from\s+[A-Za-z0-9_.-]+\/([A-Za-z0-9_./-]+)/i.exec(text);
      if (mergeMatch) {
        const number = Number(mergeMatch[1]);
        if (Number.isSafeInteger(number) && number > 0) {
          return {
            number,
            url: `https://github.com/${input.repo.owner}/${input.repo.repo}/pull/${number}`,
            branch: mergeMatch[2] ?? null,
            state: null,
            mergeable: null,
          };
        }
      }
      const shortMatch = /(?:PR|pull request|ПР)\s*#(\d+)\b|\bpull\/(\d+)\b/i.exec(text);
      if (shortMatch) {
        const number = Number(shortMatch[1] ?? shortMatch[2]);
        if (Number.isSafeInteger(number) && number > 0) {
          return {
            number,
            url: `https://github.com/${input.repo.owner}/${input.repo.repo}/pull/${number}`,
            branch: extractBranchHint(text) ?? extractBranchFromSources(orderedSources),
            state: null,
            mergeable: null,
          };
        }
      }
    }
  }

  return null;
}

function extractBranchFromSources(sources: readonly string[]): string | null {
  for (const s of sources) {
    const b = extractBranchHint(s);
    if (b) return b;
  }
  return null;
}

function extractBranchHint(text: string): string | null {
  const labeled = /(?:branch|ветка|ветке|ветки|head)\s*[:—–-]?\s*`?((?:feat|fix|chore|refactor|docs|test|hotfix)\/[A-Za-z0-9_.-]+|[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)`?/i.exec(text);
  if (labeled?.[1]) return labeled[1];
  const bare = /\b((?:feat|fix|chore|refactor|hotfix)\/[A-Za-z0-9_.-]{2,120})\b/.exec(text);
  if (bare?.[1]) return bare[1];
  return null;
}

type ImageCandidate = {
  readonly url: string;
  readonly label: string;
  readonly viewport: ApprovalScreenshotViewport;
  readonly phase: 'before' | 'after';
  readonly groupKey: string;
  readonly order: number;
};

// Извлечение скриншотов «до/после» (desktop + mobile) из вложений задачи, комментариев и markdown.
export function extractApprovalScreenshots(input: {
  readonly taskDescription: string;
  readonly comments: readonly TaskComment[];
  readonly assigneeUserId: string;
  readonly attachments: readonly TaskAttachment[];
}): ApprovalScreenshotPair[] {
  const candidates = new Map<string, ImageCandidate>();
  let order = 0;

  const commentById = new Map(input.comments.map((c) => [c.id, c]));

  const addCandidate = (
    url: string,
    rawLabel: string,
    contextText: string,
    defaultPhase: 'before' | 'after',
  ): void => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return;
    if (!cleanUrl.startsWith('/api/attachments/') && !/^https?:\/\//i.test(cleanUrl)) return;
    if (candidates.has(cleanUrl)) return;

    const combined = `${rawLabel} ${contextText}`.trim();
    const viewport = detectViewport(combined);
    const phase = detectPhase(rawLabel, contextText, defaultPhase);
    const label = cleanScreenshotLabel(rawLabel, viewport);
    const groupKey = `${viewport}:${normalizeGroupSlug(rawLabel)}`;
    candidates.set(cleanUrl, { url: cleanUrl, label, viewport, phase, groupKey, order: order++ });
  };

  // 1. Инлайн-картинки в описании задачи (обычно «до» / баг-репорт).
  for (const img of extractInlineImages(input.taskDescription)) {
    addCandidate(img.url, img.alt, input.taskDescription.slice(0, 300), 'before');
  }

  // 2. Файлы-вложения самой задачи (commentId === null).
  for (const att of input.attachments) {
    if (att.commentId !== null) continue;
    if (!att.mimeType.startsWith('image/')) continue;
    addCandidate(`/api/attachments/${att.id}`, att.filename, '', 'before');
  }

  // 3. Инлайн-картинки и вложения из комментариев (воркера и исполнителя — обычно «после»).
  const workComments = input.comments.filter(
    (c) => c.actorKind === 'agent' || (c.actorKind === 'user' && c.ownerUserId === input.assigneeUserId),
  );
  const workCommentIds = new Set(workComments.map((c) => c.id));

  for (const c of workComments) {
    const ctx = plainText(c.body).slice(0, 400);
    for (const img of extractInlineImages(c.body)) {
      addCandidate(img.url, img.alt, ctx, 'after');
    }
  }

  for (const att of input.attachments) {
    if (!att.commentId) continue;
    if (!att.mimeType.startsWith('image/')) continue;
    const comment = commentById.get(att.commentId);
    // Вложения комментариев воркера/исполнителя — «после»; остальные комментарии (например,
    // репорт руководителя с багом) — если явно помечены before/after или иначе пропускаем,
    // чтобы не засорять сравнение случайными картинками.
    if (!comment) continue;
    const isWorkComment = workCommentIds.has(att.commentId);
    const ctx = plainText(comment.body).slice(0, 400);
    const explicitPhase = detectExplicitPhase(`${att.filename} ${ctx}`);
    if (!isWorkComment && !explicitPhase) continue;
    addCandidate(`/api/attachments/${att.id}`, att.filename, ctx, isWorkComment ? 'after' : 'before');
  }

  if (candidates.size === 0) return [];

  const all = [...candidates.values()].sort((a, b) => a.order - b.order);
  const pairs: ApprovalScreenshotPair[] = [];

  for (const viewport of ['desktop', 'mobile'] as const) {
    const list = all.filter((c) => c.viewport === viewport);
    if (list.length === 0) continue;
    const befores = list.filter((c) => c.phase === 'before');
    const afters = list.filter((c) => c.phase === 'after');
    const usedAfters = new Set<string>();

    // Сначала соединяем по совпадающему базовому имени (например home-before.png ↔ home-after.png).
    for (const b of befores) {
      const match =
        afters.find((a) => !usedAfters.has(a.url) && a.groupKey === b.groupKey && a.groupKey !== `${viewport}:`) ??
        afters.find((a) => !usedAfters.has(a.url));
      if (match) {
        usedAfters.add(match.url);
        pairs.push({
          viewport,
          label: pickPairLabel(b.label, match.label, viewport),
          beforeUrl: b.url,
          afterUrl: match.url,
        });
      } else {
        pairs.push({
          viewport,
          label: b.label,
          beforeUrl: b.url,
          afterUrl: null,
        });
      }
    }

    for (const a of afters) {
      if (usedAfters.has(a.url)) continue;
      pairs.push({
        viewport,
        label: a.label,
        beforeUrl: null,
        afterUrl: a.url,
      });
    }
  }

  return pairs.slice(0, MAX_SCREENSHOT_PAIRS);
}

function extractInlineImages(text: string): Array<{ url: string; alt: string }> {
  const out: Array<{ url: string; alt: string }> = [];
  // Markdown: ![alt](url)
  const mdRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdRe.exec(text)) !== null) {
    out.push({ alt: m[1] ?? '', url: m[2] ?? '' });
  }
  // HTML: <img ... src="..." ...>
  const htmlRe = /<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  while ((m = htmlRe.exec(text)) !== null) {
    const tag = m[0];
    const url = m[1] ?? '';
    const altMatch = /\balt=["']([^"']*)["']/i.exec(tag);
    out.push({ alt: altMatch?.[1] ?? '', url });
  }
  return out;
}

function detectViewport(text: string): ApprovalScreenshotViewport {
  if (/(?:^|[\s._/-])(mobile|phone|iphone|android|ios|pwa|моб(?:ильн\w*)?|телефон\w*|320px|375px|390px|414px)(?:$|[\s._/-])/i.test(text)) {
    return 'mobile';
  }
  return 'desktop';
}

function detectExplicitPhase(text: string): 'before' | 'after' | null {
  const hasAfter = /(?:^|[\s._/-])(after|post|fixed|result|actual|после|стало|исправлен\w*)(?:$|[\s._/-])/i.test(text);
  const hasBefore = /(?:^|[\s._/-])(before|pre|old|orig|original|baseline|bug|до|было|исходн\w*)(?:$|[\s._/-])/i.test(text);
  if (hasAfter && !hasBefore) return 'after';
  if (hasBefore && !hasAfter) return 'before';
  return null;
}

function detectPhase(rawLabel: string, contextText: string, fallback: 'before' | 'after'): 'before' | 'after' {
  const fromLabel = detectExplicitPhase(rawLabel);
  if (fromLabel) return fromLabel;
  const fromContext = detectExplicitPhase(contextText);
  if (fromContext) return fromContext;
  return fallback;
}

function normalizeGroupSlug(rawLabel: string): string {
  return rawLabel
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/\b(before|after|desktop|mobile|phone|screenshot|screen|image|img|до|после|десктоп|мобильный|скриншот|скрин)\b/gi, '')
    .replace(/[^a-zа-яё0-9]+/gi, '')
    .trim();
}

function cleanScreenshotLabel(rawLabel: string, viewport: ApprovalScreenshotViewport): string {
  const fallback = viewport === 'mobile' ? 'Мобильный' : 'Десктоп';
  const base = rawLabel
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(before|after|до|после)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base || /^(image|img|screenshot|screen|photo|file|\d+)$/i.test(base)) return fallback;
  return clip(base, 80);
}

function pickPairLabel(a: string, b: string, viewport: ApprovalScreenshotViewport): string {
  const def = viewport === 'mobile' ? 'Мобильный' : 'Десктоп';
  if (b !== def) return b;
  if (a !== def) return a;
  return def;
}

// Раздел LIVE-запуска. null — в запуске нет ничего содержательного (одни вызовы
// инструментов или пустая лента): голый статус модели ни о чём не скажет.
function describeSession(session: LiveSession, events: readonly LiveEvent[]): string | null {
  const parts: string[] = [];

  const messages = events
    .filter((e) => e.kind === 'assistant_text' && e.text?.trim())
    .slice(-ASSISTANT_MESSAGES)
    .map((e) => `- ${clip(oneLine(e.text ?? ''), ASSISTANT_MESSAGE_MAX)}`);
  if (messages.length > 0) parts.push(`Итоговые сообщения воркера:\n${messages.join('\n')}`);

  const checks = new Map<string, number | null>();
  for (const e of events) {
    if (e.kind !== 'check_result') continue;
    const p = asRecord(e.payload);
    const name = typeof p['name'] === 'string' ? p['name'] : null;
    if (!name) continue;
    checks.set(name, typeof p['exitCode'] === 'number' ? p['exitCode'] : null);
  }
  if (checks.size > 0) {
    const list = [...checks].map(([name, code]) =>
      code === 0 ? `${name} — прошла` : code === null ? `${name} — без результата` : `${name} — не прошла (код ${code})`,
    );
    parts.push(`Проверки: ${list.join('; ')}`);
  }

  const verdict = [...events].reverse().find((e) => e.kind === 'review_verdict');
  if (verdict) {
    const p = asRecord(verdict.payload);
    const summary = typeof p['summary'] === 'string' ? clip(oneLine(p['summary']), 400) : '';
    const approved = p['approved'] === true ? 'принято' : p['approved'] === false ? 'есть замечания' : 'без вердикта';
    parts.push(`Ревью: ${approved}${summary ? ` — ${summary}` : ''}`);
  }

  const files = fileStats(events);
  if (files.length > 0) {
    const list = files
      .slice(0, FILES_MAX)
      .map((f) => `- ${CHANGE_LABEL[f.change] ?? f.change} ${f.path} (+${f.additions} −${f.deletions})`);
    const more = files.length > FILES_MAX ? `\n- и ещё файлов: ${files.length - FILES_MAX}` : '';
    parts.push(`Изменённые файлы (${files.length}):\n${list.join('\n')}${more}`);
  }

  const excerpt = diffExcerpt(events);
  if (excerpt) parts.push(`Фрагменты изменений:\n${excerpt}`);

  if (parts.length === 0) return null;
  return [`Последний запуск воркера (${SESSION_STATUS_LABEL[session.status]}).`, ...parts].join('\n');
}

// Список файлов — из последней diff_summary; если её нет в хвосте, из событий file_diff.
function fileStats(events: readonly LiveEvent[]): FileStat[] {
  const summary = [...events].reverse().find((e) => e.kind === 'diff_summary');
  const raw = summary
    ? asArray(asRecord(summary.payload)['files'])
    : events.filter((e) => e.kind === 'file_diff').map((e) => e.payload);
  const out: FileStat[] = [];
  for (const item of raw) {
    const p = asRecord(item);
    if (typeof p['path'] !== 'string' || !p['path']) continue;
    out.push({
      path: p['path'],
      change: typeof p['change'] === 'string' ? p['change'] : 'modified',
      additions: Number(p['additions'] ?? 0) || 0,
      deletions: Number(p['deletions'] ?? 0) || 0,
    });
  }
  return out;
}

// Несколько изменённых строк из финальных диффов: помогает назвать результат, когда воркер
// сам его не описал. Только строки +/-, без заголовков диффа и с жёстким потолком объёма.
function diffExcerpt(events: readonly LiveEvent[]): string {
  const blocks: string[] = [];
  let total = 0;
  for (const e of events) {
    if (e.kind !== 'file_diff' || blocks.length >= DIFF_FILES_MAX) continue;
    const p = asRecord(e.payload);
    if (p['isBinary'] === true || typeof p['unifiedDiff'] !== 'string' || typeof p['path'] !== 'string') continue;
    const lines = p['unifiedDiff']
      .split('\n')
      .filter((line) => /^[+-]/.test(line) && !/^(?:\+\+\+|---)(?:\s|$)/.test(line) && line.slice(1).trim())
      .slice(0, DIFF_LINES_PER_FILE)
      .map((line) => clip(line, DIFF_LINE_MAX));
    if (lines.length === 0) continue;
    const block = `${p['path']}:\n${lines.join('\n')}`;
    if (total + block.length > DIFF_TOTAL_MAX) break;
    total += block.length;
    blocks.push(block);
  }
  return blocks.join('\n');
}

function describeCommits(commits: readonly TaskCommit[]): string | null {
  if (commits.length === 0) return null;
  const list = [...commits]
    .sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime() || a.sha.localeCompare(b.sha))
    .slice(0, COMMITS_MAX)
    .map((c) => {
      const message = clip(oneLine(c.message.split('\n')[0] ?? ''), COMMIT_MESSAGE_MAX);
      return `- ${c.sha.slice(0, 7)} ${c.committedAt.toISOString().slice(0, 10)} ${c.authorName}: ${message}`;
    });
  const more = commits.length > COMMITS_MAX ? `\n- и ещё коммитов: ${commits.length - COMMITS_MAX}` : '';
  return `Коммиты (${commits.length}), новые сверху:\n${list.join('\n')}${more}`;
}

// Последние комментарии самого исполнителя и воркера (агента): там обычно отчёт о сделанном.
// Комментарии руководителя и остальных в сводку о работе не берём.
function describeComments(comments: readonly TaskComment[], assigneeUserId: string): string | null {
  const picked = comments
    .filter((c) => c.actorKind === 'agent' || (c.actorKind === 'user' && c.ownerUserId === assigneeUserId))
    .map((c) => ({ c, text: clip(oneLine(plainText(c.body)), COMMENT_MAX) }))
    .filter(({ text }) => text.length > 0)
    .slice(-COMMENTS_MAX);
  if (picked.length === 0) return null;
  const list = picked.map(
    ({ c, text }) => `- ${c.actorKind === 'agent' ? 'Воркер' : 'Исполнитель'} (${c.createdAt.toISOString().slice(0, 10)}): ${text}`,
  );
  return `Комментарии исполнителя и воркера (последние):\n${list.join('\n')}`;
}

// Без служебных маркеров (<!-- ralph-… -->), HTML картинок и лишних пустых строк.
function plainText(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

import { createHash } from 'node:crypto';
import type { SemanticEntityKind } from '../../domain/semantic-search/SemanticDocument.js';
import {
  buildTokenVector,
  normalizePlainText,
  serializeTokenVector,
} from '../../domain/semantic-search/semanticScoring.js';
import type { KbDocumentRepository } from '../kb/KbDocumentRepository.js';
import type { TaskCommitRepository } from '../task/TaskCommitRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type {
  SemanticCommentSource,
  SemanticDocumentRepository,
  UpsertSemanticDocumentInput,
} from './SemanticDocumentRepository.js';

const DEFAULT_STALE_TTL_MS = 60_000;
const MAX_TITLE_LEN = 280;
const MAX_BODY_LEN = 16_000;
const MAX_CONCURRENT_INDEX = 5;

export type IndexProjectDocumentsDeps = {
  readonly semanticDocs: SemanticDocumentRepository;
  readonly tasks: Pick<TaskRepository, 'listByProject'>;
  readonly comments?: SemanticCommentSource;
  readonly commits?: Pick<TaskCommitRepository, 'listByTasks'>;
  readonly kbDocs?: Pick<KbDocumentRepository, 'listByProject'>;
  readonly idGen: () => string;
  readonly now?: () => number;
  readonly staleTtlMs?: number;
};

export type IndexProjectStats = {
  readonly projectId: string;
  readonly upserted: number;
  readonly total: number;
  readonly skippedFresh: boolean;
};

type RawCandidate = {
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly title: string;
  readonly bodyText: string;
};

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function extractTaskTitle(description: string | null): string {
  if (!description) return 'Без названия';
  const lines = description.split(/\r?\n/);
  for (const line of lines) {
    const clean = normalizePlainText(line);
    if (clean) return truncate(clean, MAX_TITLE_LEN);
  }
  return 'Без названия';
}

function extractKbTitle(path: string, content: string): string {
  // Check YAML frontmatter title if present.
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch?.[1]) {
    const titleMatch = fmMatch[1].match(/^\s*title\s*:\s*["']?(.+?)["']?\s*$/m);
    if (titleMatch?.[1]?.trim()) return truncate(titleMatch[1].trim(), MAX_TITLE_LEN);
  }
  // Fallback to first Markdown heading.
  const headingMatch = content.match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch?.[1]?.trim()) {
    return truncate(normalizePlainText(headingMatch[1]), MAX_TITLE_LEN);
  }
  const fileName = path.split('/').pop() ?? path;
  return truncate(fileName.replace(/\.md$/i, ''), MAX_TITLE_LEN);
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

export class IndexProjectDocuments {
  private readonly lastIndexedAt = new Map<string, number>();
  private readonly inFlight = new Map<string, Promise<IndexProjectStats>>();

  constructor(private readonly deps: IndexProjectDocumentsDeps) {}

  invalidateProject(projectId: string): void {
    this.lastIndexedAt.delete(projectId);
  }

  async ensureFresh(projectIds: readonly string[]): Promise<void> {
    const unique = [...new Set(projectIds)];
    if (unique.length === 0) return;

    const nowMs = this.now();
    const ttl = this.deps.staleTtlMs ?? DEFAULT_STALE_TTL_MS;
    const stale = unique.filter((id) => {
      const last = this.lastIndexedAt.get(id);
      return last === undefined || nowMs - last >= ttl;
    });
    if (stale.length === 0) return;

    // Process in bounded batches so large workspaces stay fast and predictable.
    for (let i = 0; i < stale.length; i += MAX_CONCURRENT_INDEX) {
      const batch = stale.slice(i, i + MAX_CONCURRENT_INDEX);
      await Promise.all(
        batch.map((projectId) =>
          this.indexProject(projectId).catch((err) => {
            console.warn(`[semantic-search] failed to index project ${projectId}:`, err);
          }),
        ),
      );
    }
  }

  async indexProject(
    projectId: string,
    opts?: { readonly force?: boolean },
  ): Promise<IndexProjectStats> {
    const ttl = this.deps.staleTtlMs ?? DEFAULT_STALE_TTL_MS;
    const last = this.lastIndexedAt.get(projectId);
    if (!opts?.force && last !== undefined && this.now() - last < ttl) {
      return { projectId, upserted: 0, total: 0, skippedFresh: true };
    }

    const existingPromise = this.inFlight.get(projectId);
    if (existingPromise) return existingPromise;

    const run = this.doIndexProject(projectId).finally(() => {
      if (this.inFlight.get(projectId) === run) {
        this.inFlight.delete(projectId);
      }
    });
    this.inFlight.set(projectId, run);
    return run;
  }

  private async doIndexProject(projectId: string): Promise<IndexProjectStats> {
    const [tasks, existingHashes, kbDocs] = await Promise.all([
      this.deps.tasks.listByProject(projectId),
      this.deps.semanticDocs.listHashesByProject(projectId),
      this.deps.kbDocs ? this.deps.kbDocs.listByProject(projectId) : Promise.resolve([]),
    ]);

    const taskIds = tasks.map((t) => t.id);
    const taskTitleById = new Map<string, string>();
    const candidates: RawCandidate[] = [];

    for (const task of tasks) {
      const title = extractTaskTitle(task.description);
      taskTitleById.set(task.id, title);
      const bodyText = truncate(normalizePlainText(task.description ?? ''), MAX_BODY_LEN);
      if (!bodyText) continue;
      candidates.push({
        entityKind: 'task',
        entityId: task.id,
        title,
        bodyText,
      });
    }

    const [comments, commits] = await Promise.all([
      this.deps.comments && taskIds.length > 0
        ? this.deps.comments.listByTaskIds(taskIds)
        : Promise.resolve([]),
      this.deps.commits && taskIds.length > 0
        ? this.deps.commits.listByTasks(taskIds)
        : Promise.resolve([]),
    ]);

    for (const comment of comments) {
      const bodyText = truncate(normalizePlainText(comment.body), MAX_BODY_LEN);
      if (!bodyText) continue;
      const taskTitle = taskTitleById.get(comment.taskId) ?? 'Задача';
      candidates.push({
        entityKind: 'comment',
        entityId: `${comment.taskId}:${comment.id}`,
        title: truncate(`Комментарий: ${taskTitle}`, MAX_TITLE_LEN),
        bodyText,
      });
    }

    for (const commit of commits) {
      const messageClean = normalizePlainText(commit.message);
      if (!messageClean) continue;
      const firstLine = messageClean.split(/\r?\n/)[0] ?? messageClean;
      const taskTitle = taskTitleById.get(commit.taskId) ?? '';
      const bodyText = truncate(
        `${messageClean}${commit.authorName ? ` (${commit.authorName})` : ''}${taskTitle ? ` — ${taskTitle}` : ''}`,
        MAX_BODY_LEN,
      );
      candidates.push({
        entityKind: 'commit',
        entityId: `${commit.taskId}:${commit.sha}`,
        title: truncate(`${commit.sha.slice(0, 7)} — ${firstLine}`, MAX_TITLE_LEN),
        bodyText,
      });
    }

    for (const kb of kbDocs) {
      const entityId = kb.path.slice(0, 128);
      const title = extractKbTitle(kb.path, kb.content);
      const bodyText = truncate(normalizePlainText(stripFrontmatter(kb.content)), MAX_BODY_LEN);
      if (!bodyText && !title) continue;
      candidates.push({
        entityKind: 'kb',
        entityId,
        title,
        bodyText: bodyText || title,
      });
    }

    const hashMap = new Map<string, string>();
    for (const h of existingHashes) {
      hashMap.set(`${h.entityKind}|${h.entityId}`, h.contentHash);
    }

    const toUpsert: UpsertSemanticDocumentInput[] = [];
    const keepByKind: Record<SemanticEntityKind, string[]> = {
      task: [],
      comment: [],
      kb: [],
      commit: [],
    };

    for (const candidate of candidates) {
      keepByKind[candidate.entityKind].push(candidate.entityId);
      const contentHash = sha256(`${candidate.title}\0${candidate.bodyText}`);
      const prevHash = hashMap.get(`${candidate.entityKind}|${candidate.entityId}`);
      if (prevHash === contentHash) continue;

      const vector = buildTokenVector(candidate.bodyText, { title: candidate.title });
      toUpsert.push({
        id: this.deps.idGen(),
        projectId,
        entityKind: candidate.entityKind,
        entityId: candidate.entityId,
        title: candidate.title,
        bodyText: candidate.bodyText,
        tokensJson: serializeTokenVector(vector),
        contentHash,
      });
    }

    if (toUpsert.length > 0) {
      await this.deps.semanticDocs.upsertBatch(toUpsert);
    }

    // Prune deleted entities per kind (only for sources that are configured).
    const kindsToPrune: SemanticEntityKind[] = ['task'];
    if (this.deps.comments) kindsToPrune.push('comment');
    if (this.deps.commits) kindsToPrune.push('commit');
    if (this.deps.kbDocs) kindsToPrune.push('kb');

    await Promise.all(
      kindsToPrune.map((kind) =>
        this.deps.semanticDocs.deleteMissingForProject(projectId, kind, keepByKind[kind]),
      ),
    );

    this.lastIndexedAt.set(projectId, this.now());
    return {
      projectId,
      upserted: toUpsert.length,
      total: candidates.length,
      skippedFresh: false,
    };
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}

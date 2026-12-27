import { canMember } from '../../domain/project/permissions.js';
import { projectDisplayName } from '../../domain/project/Project.js';
import {
  extractTaskIdFromEntity,
  type DuplicateTaskCandidate,
  type SemanticAskResult,
  type SemanticCitation,
  type SemanticEntityKind,
  type SemanticSearchHit,
} from '../../domain/semantic-search/SemanticDocument.js';
import {
  buildSnippet,
  computeSimilarityScore,
  parseTokenVector,
  scoreDocumentsHybrid,
  type ScorableDocument,
} from '../../domain/semantic-search/semanticScoring.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { ResolveActiveWorkspace } from '../workspace/activeWorkspace.js';
import type { IndexProjectDocuments } from './IndexProjectDocuments.js';
import type { SemanticDocumentRepository } from './SemanticDocumentRepository.js';
import { extractTaskTitle } from './IndexProjectDocuments.js';

export const DUPLICATE_SIMILARITY_THRESHOLD = 0.32;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;
const RAG_TOP_K = 12;
const RAG_LLM_TIMEOUT_MS = 25_000;
const RECENT_DONE_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;

const KIND_LABEL_RU: Record<SemanticEntityKind, string> = {
  task: 'Задача',
  comment: 'Комментарий',
  kb: 'База знаний',
  commit: 'Коммит',
};

export type SemanticSearchAndAskDeps = {
  readonly semanticDocs: SemanticDocumentRepository;
  readonly indexer: Pick<IndexProjectDocuments, 'ensureFresh'>;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: Pick<TaskRepository, 'listByProject'>;
  readonly llm?: GenerateLlmText;
  readonly resolveActiveWorkspace?: ResolveActiveWorkspace;
  readonly visibleTaskIds?: (
    userId: string,
    taskIds: readonly string[],
  ) => Promise<ReadonlySet<string>>;
  readonly now?: () => number;
};

export type HybridSearchInput = {
  readonly userId: string;
  readonly query: string;
  readonly projectId?: string;
  readonly limit?: number;
  readonly kinds?: readonly SemanticEntityKind[];
};

export type AskWorkspaceInput = {
  readonly userId: string;
  readonly question: string;
  readonly projectId?: string;
};

export type FindDuplicateTasksInput = {
  readonly userId: string;
  readonly projectId: string;
  readonly text: string;
  readonly limit?: number;
};

export class SemanticSearchAndAsk {
  constructor(private readonly deps: SemanticSearchAndAskDeps) {}

  async hybridSearch(input: HybridSearchInput): Promise<SemanticSearchHit[]> {
    const query = input.query.trim();
    if (query.length < 2) return [];

    const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, input.limit ?? DEFAULT_SEARCH_LIMIT));
    const authorizedProjects = new Map<string, { name: string; allowKb: boolean }>();

    if (input.projectId) {
      const { project, membership } = await requireProjectAccess(
        { projects: this.deps.projects, members: this.deps.members },
        input.projectId,
        input.userId,
        'read_project',
      );
      authorizedProjects.set(project.id, {
        name: projectDisplayName(project),
        allowKb: canMember(membership, 'read_project_data'),
      });
    } else {
      let projectList;
      if (this.deps.resolveActiveWorkspace) {
        const ws = await this.deps.resolveActiveWorkspace(input.userId);
        if (!ws) return [];
        projectList = await this.deps.members.listProjectsForUserInWorkspace(input.userId, ws.id);
      } else {
        projectList = await this.deps.members.listProjectsForUser(input.userId);
      }

      for (const p of projectList) {
        if (!canMember({ role: p.role, guest: p.guest }, 'read_project')) continue;
        authorizedProjects.set(p.id, {
          name: projectDisplayName(p),
          allowKb: canMember({ role: p.role, guest: p.guest }, 'read_project_data'),
        });
      }
    }

    const projectIds = [...authorizedProjects.keys()];
    if (projectIds.length === 0) return [];

    // Lazily refresh stale project indices before scoring.
    await this.deps.indexer.ensureFresh(projectIds);

    const rawDocs = await this.deps.semanticDocs.listByProjects(projectIds, input.kinds);
    if (rawDocs.length === 0) return [];

    // Enforce project + KB guest boundary defensively even on returned DB rows.
    const projectScopedDocs = rawDocs.filter((doc) => {
      const access = authorizedProjects.get(doc.projectId);
      if (!access) return false;
      if (doc.entityKind === 'kb' && !access.allowKb) return false;
      return true;
    });
    if (projectScopedDocs.length === 0) return [];

    // Enforce shared-project task visibility rules (db/182) for tasks, comments, commits.
    let visibleDocs = projectScopedDocs;
    if (this.deps.visibleTaskIds) {
      const referencedTaskIds = [
        ...new Set(
          projectScopedDocs
            .map((doc) => extractTaskIdFromEntity(doc.entityKind, doc.entityId))
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (referencedTaskIds.length > 0) {
        const allowedTaskIds = await this.deps.visibleTaskIds(input.userId, referencedTaskIds);
        visibleDocs = projectScopedDocs.filter((doc) => {
          const taskId = extractTaskIdFromEntity(doc.entityKind, doc.entityId);
          return !taskId || allowedTaskIds.has(taskId);
        });
      }
    }
    if (visibleDocs.length === 0) return [];

    const scorable: ScorableDocument<(typeof visibleDocs)[number]>[] = visibleDocs.map((doc) => ({
      id: doc.id,
      title: doc.title,
      bodyText: doc.bodyText,
      vector: parseTokenVector(doc.tokensJson),
      meta: doc,
    }));

    const scored = scoreDocumentsHybrid(scorable, query, { limit });

    return scored.map(({ score, snippet, meta: doc }) => {
      const projectMeta = authorizedProjects.get(doc.projectId);
      const taskId = extractTaskIdFromEntity(doc.entityKind, doc.entityId);
      return {
        entityKind: doc.entityKind,
        entityId: doc.entityId,
        projectId: doc.projectId,
        projectName: projectMeta?.name ?? '',
        ...(taskId ? { taskId } : {}),
        title: doc.title,
        snippet,
        score,
        updatedAt: doc.updatedAt.toISOString(),
      };
    });
  }

  async askWorkspace(input: AskWorkspaceInput): Promise<SemanticAskResult> {
    const question = input.question.trim();
    if (question.length < 2) {
      return {
        answer: 'Сформулируйте вопрос подробнее (минимум 2 символа).',
        citations: [],
        usedFallback: true,
      };
    }

    const hits = await this.hybridSearch({
      userId: input.userId,
      query: question,
      projectId: input.projectId,
      limit: RAG_TOP_K,
    });

    if (hits.length === 0) {
      return {
        answer:
          'По вашему вопросу в доступных проектах не найдено подходящих задач, комментариев, коммитов или документов базы знаний.',
        citations: [],
        usedFallback: true,
      };
    }

    const citations: SemanticCitation[] = hits.map((hit, idx) => ({
      index: idx + 1,
      entityKind: hit.entityKind,
      entityId: hit.entityId,
      projectId: hit.projectId,
      projectName: hit.projectName,
      ...(hit.taskId ? { taskId: hit.taskId } : {}),
      title: hit.title,
      snippet: hit.snippet,
    }));

    if (this.deps.llm) {
      const instructions = [
        'Ты — ассистент рабочего пространства ProjectsFlow.',
        'Отвечай на вопрос пользователя строго на основе приведённых источников [1], [2], ... и ничего не выдумывай.',
        'Каждое фактическое утверждение подкрепляй ссылкой в квадратных скобках, например [1] или [1][3].',
        'Если в источниках нет полного ответа, прямо укажи, чего не хватает.',
        'Отвечай кратко, структурированно и на русском языке (допускается Markdown).',
      ].join('\n');

      const buildContext = (maxSnippetChars: number, maxItems: number): string => {
        const blocks = hits.slice(0, maxItems).map((hit, i) => {
          const kindLabel = KIND_LABEL_RU[hit.entityKind];
          const text =
            hit.snippet.length > maxSnippetChars
              ? `${hit.snippet.slice(0, maxSnippetChars - 1)}…`
              : hit.snippet;
          return `[${i + 1}] (${kindLabel}, проект «${hit.projectName}») ${hit.title}\n${text}`;
        });
        return `Вопрос: ${question}\n\nИсточники:\n${blocks.join('\n\n')}`;
      };

      try {
        const result = await this.deps.llm.generate({
          billedUserId: input.userId,
          tier: 'fast',
          instructions,
          input: buildContext(900, RAG_TOP_K),
          fallbackInput: buildContext(350, 6),
          timeoutMs: RAG_LLM_TIMEOUT_MS,
        });
        const trimmedAnswer = result.text.trim();
        if (trimmedAnswer) {
          return {
            answer: trimmedAnswer,
            citations,
            usedFallback: false,
          };
        }
      } catch (err) {
        console.warn('[semantic-search] LLM ask failed, using extractive fallback:', err);
      }
    }

    // Graceful extractive fallback when LLM is unavailable or fails.
    const topCitations = citations.slice(0, 5);
    const lines = [
      'Наиболее релевантные материалы по вашему запросу:',
      '',
      ...topCitations.map((c) => {
        const kindLabel = KIND_LABEL_RU[c.entityKind];
        const projectSuffix = c.projectName ? ` (${c.projectName})` : '';
        return `- **[${c.index}] ${kindLabel}${projectSuffix}:** ${c.title} — ${c.snippet}`;
      }),
    ];

    return {
      answer: lines.join('\n'),
      citations,
      usedFallback: true,
    };
  }

  async findDuplicateTasks(input: FindDuplicateTasksInput): Promise<DuplicateTaskCandidate[]> {
    // Strictly enforce read_project permission on the target project.
    await requireProjectAccess(
      { projects: this.deps.projects, members: this.deps.members },
      input.projectId,
      input.userId,
      'read_project',
    );

    const draftText = input.text.trim();
    if (draftText.length < 10) return [];

    const limit = Math.max(1, Math.min(10, input.limit ?? 5));
    const allTasks = await this.deps.tasks.listByProject(input.projectId);
    if (allTasks.length === 0) return [];

    // Enforce shared-project visibility rules if present.
    let visibleTasks = allTasks;
    if (this.deps.visibleTaskIds) {
      const allowed = await this.deps.visibleTaskIds(
        input.userId,
        allTasks.map((t) => t.id),
      );
      visibleTasks = allTasks.filter((t) => allowed.has(t.id));
    }

    const cutoffMs = this.now() - RECENT_DONE_WINDOW_MS;
    const candidates: Array<{
      readonly candidate: DuplicateTaskCandidate;
      readonly isOpen: boolean;
      readonly updatedMs: number;
    }> = [];

    for (const task of visibleTasks) {
      const isOpen = task.status !== 'done';
      const updatedMs = task.updatedAt.getTime();
      if (!isOpen && updatedMs < cutoffMs) continue;

      const description = task.description ?? '';
      if (!description.trim()) continue;

      const score = computeSimilarityScore(draftText, description);
      if (score < DUPLICATE_SIMILARITY_THRESHOLD) continue;

      candidates.push({
        candidate: {
          taskId: task.id,
          projectId: task.projectId,
          title: extractTaskTitle(description),
          status: task.status,
          snippet: buildSnippet(description, draftText, 160),
          score,
        },
        isOpen,
        updatedMs,
      });
    }

    candidates.sort((a, b) => {
      if (b.candidate.score !== a.candidate.score) {
        return b.candidate.score - a.candidate.score;
      }
      if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
      return b.updatedMs - a.updatedMs;
    });

    return candidates.slice(0, limit).map((c) => c.candidate);
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';

import { ProjectNotFoundError } from '../../domain/project/errors.js';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectMembership } from '../../domain/project/ProjectMembership.js';
import type { SemanticDocument, SemanticEntityKind } from '../../domain/semantic-search/SemanticDocument.js';
import { buildTokenVector, serializeTokenVector } from '../../domain/semantic-search/semanticScoring.js';
import type { Task } from '../../domain/task/Task.js';
import type { GenerateLlmText, GenerateLlmTextInput } from '../llm/LlmTextGenerator.js';
import type { ProjectMemberRepository, ProjectWithRole } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import { IndexProjectDocuments } from './IndexProjectDocuments.js';
import type {
  SemanticDocumentHashEntry,
  SemanticDocumentRepository,
  UpsertSemanticDocumentInput,
} from './SemanticDocumentRepository.js';
import {
  DUPLICATE_SIMILARITY_THRESHOLD,
  SemanticSearchAndAsk,
} from './SemanticSearchAndAsk.js';

function makeProject(id: string, name: string, workspaceId = 'ws-1'): Project {
  return {
    id,
    workspaceId,
    ownerId: 'owner-1',
    name,
    icon: null,
    status: 'active',
    gitRepoUrl: null,
    kbRepoFullName: null,
    kbKind: 'local',
    financeVisibility: 'owner',
    dispatcherUserId: null,
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: {
      accentColor: '#2383e2',
      showCover: true,
      showIcon: true,
      showDescription: true,
      showTaskMeta: true,
    },
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function makeTask(
  id: string,
  projectId: string,
  description: string,
  status: Task['status'] = 'todo',
  updatedAt = new Date('2026-12-20T10:00:00Z'),
): Task {
  return {
    id,
    projectId,
    createdBy: 'user-1',
    assignee: { userId: 'user-1', displayName: 'Alice', avatarUrl: null },
    description,
    icon: null,
    cover: null,
    coverPosition: 50,
    status,
    statusBeforeDone: null,
    position: 1,
    ralphMode: 'normal',
    runMode: 'quick',
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    ralphCancelRequestedByDisplayName: null,
    deadline: null,
    startDate: null,
    parentTaskId: null,
    priority: null,
    taskType: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt,
  };
}

function makeIndexedDoc(
  id: string,
  projectId: string,
  entityKind: SemanticEntityKind,
  entityId: string,
  title: string,
  bodyText: string,
): SemanticDocument {
  return {
    id,
    projectId,
    entityKind,
    entityId,
    title,
    bodyText,
    tokensJson: serializeTokenVector(buildTokenVector(bodyText, { title })),
    contentHash: `hash-${id}`,
    updatedAt: new Date('2026-12-25T12:00:00Z'),
  };
}

class InMemorySemanticDocRepo implements SemanticDocumentRepository {
  public docs: SemanticDocument[] = [];
  public upsertCalls = 0;

  async listByProjects(
    projectIds: readonly string[],
    kinds?: readonly SemanticEntityKind[],
  ): Promise<SemanticDocument[]> {
    const allowed = new Set(projectIds);
    const allowedKinds = kinds ? new Set(kinds) : null;
    return this.docs.filter(
      (d) => allowed.has(d.projectId) && (!allowedKinds || allowedKinds.has(d.entityKind)),
    );
  }

  async listHashesByProject(projectId: string): Promise<SemanticDocumentHashEntry[]> {
    return this.docs
      .filter((d) => d.projectId === projectId)
      .map((d) => ({
        entityKind: d.entityKind,
        entityId: d.entityId,
        contentHash: d.contentHash,
        updatedAt: d.updatedAt,
      }));
  }

  async upsertBatch(inputs: readonly UpsertSemanticDocumentInput[]): Promise<void> {
    this.upsertCalls += inputs.length;
    for (const input of inputs) {
      const idx = this.docs.findIndex(
        (d) =>
          d.projectId === input.projectId &&
          d.entityKind === input.entityKind &&
          d.entityId === input.entityId,
      );
      const next: SemanticDocument = {
        ...input,
        updatedAt: new Date('2026-12-26T00:00:00Z'),
      };
      if (idx >= 0) this.docs[idx] = next;
      else this.docs.push(next);
    }
  }

  async deleteMissingForProject(
    projectId: string,
    kind: SemanticEntityKind,
    keepEntityIds: readonly string[],
  ): Promise<void> {
    const keep = new Set(keepEntityIds);
    this.docs = this.docs.filter(
      (d) => !(d.projectId === projectId && d.entityKind === kind && !keep.has(d.entityId)),
    );
  }
}

function createHarness(opts: {
  projects: Project[];
  memberships: Array<{ userId: string; projectId: string; role: ProjectMembership['role']; guest?: boolean }>;
  docs?: SemanticDocument[];
  tasks?: Task[];
  llm?: GenerateLlmText;
  visibleTaskIds?: (userId: string, taskIds: readonly string[]) => Promise<ReadonlySet<string>>;
}) {
  const docRepo = new InMemorySemanticDocRepo();
  docRepo.docs = [...(opts.docs ?? [])];

  const projectsRepo = {
    async getById(id: string): Promise<Project | null> {
      return opts.projects.find((p) => p.id === id) ?? null;
    },
  } as unknown as ProjectRepository;

  const membersRepo = {
    async findForProject(projectId: string, userId: string): Promise<ProjectMembership | null> {
      const m = opts.memberships.find((x) => x.projectId === projectId && x.userId === userId);
      if (!m) return null;
      return {
        projectId: m.projectId,
        userId: m.userId,
        role: m.role,
        guest: m.guest,
        joinedAt: new Date('2026-01-01T00:00:00Z'),
      };
    },
    async listProjectsForUser(userId: string): Promise<ProjectWithRole[]> {
      return opts.memberships
        .filter((m) => m.userId === userId)
        .map((m) => {
          const p = opts.projects.find((proj) => proj.id === m.projectId)!;
          return {
            ...p,
            role: m.role,
            guest: m.guest,
            memberCount: 1,
            taskCount: 0,
            isFavorite: false,
            favoriteSortOrder: 0,
          };
        });
    },
    async listProjectsForUserInWorkspace(userId: string, workspaceId: string): Promise<ProjectWithRole[]> {
      const all = await this.listProjectsForUser(userId);
      return all.filter((p) => p.workspaceId === workspaceId);
    },
  } as unknown as ProjectMemberRepository;

  const taskRepo = {
    async listByProject(projectId: string): Promise<Task[]> {
      return (opts.tasks ?? []).filter((t) => t.projectId === projectId);
    },
  } as unknown as Pick<TaskRepository, 'listByProject'>;

  const service = new SemanticSearchAndAsk({
    semanticDocs: docRepo,
    indexer: { ensureFresh: async () => undefined },
    projects: projectsRepo,
    members: membersRepo,
    tasks: taskRepo,
    llm: opts.llm,
    visibleTaskIds: opts.visibleTaskIds,
    now: () => new Date('2026-12-27T00:00:00Z').getTime(),
  });

  return { service, docRepo, taskRepo };
}

test('permission boundary: hybridSearch never leaks docs from unauthorized projects', async () => {
  const pPublic = makeProject('proj-allowed', 'Billing');
  const pSecret = makeProject('proj-secret', 'Secret M&A');

  const { service } = createHarness({
    projects: [pPublic, pSecret],
    memberships: [{ userId: 'user-1', projectId: 'proj-allowed', role: 'viewer' }],
    docs: [
      makeIndexedDoc('d1', 'proj-allowed', 'task', 'task-1', 'Платёжный шлюз', 'Настроить вебхук оплаты'),
      makeIndexedDoc('d2', 'proj-secret', 'task', 'task-secret', 'Секретный платёжный ключ', 'Конфиденциальный вебхук оплаты'),
      makeIndexedDoc('d3', 'proj-secret', 'kb', 'secrets.md', 'Платёжные пароли', 'Секретный вебхук оплаты'),
    ],
  });

  const crossResults = await service.hybridSearch({ userId: 'user-1', query: 'вебхук оплаты' });
  assert.equal(crossResults.length, 1);
  assert.equal(crossResults[0]?.projectId, 'proj-allowed');
  assert.equal(crossResults[0]?.entityId, 'task-1');

  await assert.rejects(
    () => service.hybridSearch({ userId: 'user-1', query: 'вебхук', projectId: 'proj-secret' }),
    ProjectNotFoundError,
  );
});

test('permission boundary: guest on shared project cannot read KB docs and hidden tasks are filtered', async () => {
  const pShared = makeProject('proj-shared', 'Shared App');
  const { service } = createHarness({
    projects: [pShared],
    memberships: [{ userId: 'guest-1', projectId: 'proj-shared', role: 'editor', guest: true }],
    docs: [
      makeIndexedDoc('d-task-ok', 'proj-shared', 'task', 'task-visible', 'Деплой мобильной версии', 'Деплой приложения в стор'),
      makeIndexedDoc('d-task-hidden', 'proj-shared', 'task', 'task-hidden', 'Деплой админки', 'Внутренний деплой приложения'),
      makeIndexedDoc('d-comment-hidden', 'proj-shared', 'comment', 'task-hidden:c-1', 'Комментарий деплой', 'Скрытый комментарий про деплой'),
      makeIndexedDoc('d-kb', 'proj-shared', 'kb', 'deploy.md', 'Деплой регламент', 'Внутренний регламент деплоя приложения'),
    ],
    visibleTaskIds: async (_userId, ids) => new Set(ids.filter((id) => id === 'task-visible')),
  });

  const results = await service.hybridSearch({ userId: 'guest-1', query: 'деплой' });
  assert.equal(results.length, 1);
  assert.equal(results[0]?.entityId, 'task-visible');
});

test('askWorkspace produces LLM answer with citations and falls back gracefully when LLM fails', async () => {
  const p1 = makeProject('proj-1', 'Core');
  const pSecret = makeProject('proj-secret', 'Secret');
  const capturedInputs: GenerateLlmTextInput[] = [];

  const workingLlm: GenerateLlmText = {
    async generate(input) {
      capturedInputs.push(input);
      return {
        text: 'Кэш сессий хранится в MariaDB [1], а токен обновляется автоматически [2].',
        model: 'gpt-5-mini',
        usage: null,
        costUsd: null,
      };
    },
  };

  const docs = [
    makeIndexedDoc('d1', 'proj-1', 'kb', 'auth.md', 'Архитектура сессий', 'Кэш сессий хранится в MariaDB'),
    makeIndexedDoc('d2', 'proj-1', 'commit', 't1:abcdef1', 'abcdef1 — auto refresh token', 'Автоматическое обновление токена сессии'),
    makeIndexedDoc('d3', 'proj-secret', 'kb', 'secret-auth.md', 'Секрет сессий', 'Секретный мастер-ключ сессий MariaDB'),
  ];

  const { service } = createHarness({
    projects: [p1, pSecret],
    memberships: [{ userId: 'user-1', projectId: 'proj-1', role: 'editor' }],
    docs,
    llm: workingLlm,
  });

  const res = await service.askWorkspace({ userId: 'user-1', question: 'Как устроены сессии и обновление токена?' });
  assert.equal(res.usedFallback, false);
  assert.ok(res.answer.includes('[1]'));
  assert.equal(res.citations.length, 2);
  assert.equal(res.citations[0]?.index, 1);
  assert.equal(res.citations[1]?.index, 2);
  // Ensure secret project was never leaked into LLM prompt.
  assert.equal(capturedInputs.length, 1);
  assert.ok(!capturedInputs[0]!.input.includes('мастер-ключ'));

  // Now verify graceful extractive fallback when LLM throws.
  const failingLlm: GenerateLlmText = {
    async generate() {
      throw new Error('LLM subscription unavailable');
    },
  };
  const { service: fallbackService } = createHarness({
    projects: [p1],
    memberships: [{ userId: 'user-1', projectId: 'proj-1', role: 'editor' }],
    docs,
    llm: failingLlm,
  });

  const fallbackRes = await fallbackService.askWorkspace({
    userId: 'user-1',
    question: 'Как устроены сессии?',
  });
  assert.equal(fallbackRes.usedFallback, true);
  assert.ok(fallbackRes.answer.includes('[1]'));
  assert.ok(fallbackRes.citations.length >= 1);
});

test('findDuplicateTasks enforces read_project and filters by similarity threshold 0.32', async () => {
  const p1 = makeProject('proj-1', 'WebApp');
  const p2 = makeProject('proj-2', 'Other');

  const { service } = createHarness({
    projects: [p1, p2],
    memberships: [{ userId: 'user-1', projectId: 'proj-1', role: 'viewer' }],
    tasks: [
      makeTask('t-dup', 'proj-1', 'Починить авторизацию через Telegram в мобильном Safari PWA'),
      makeTask('t-old-done', 'proj-1', 'Починить авторизацию через Telegram в мобильном Safari PWA', 'done', new Date('2026-01-01T00:00:00Z')),
      makeTask('t-other', 'proj-1', 'Добавить экспорт отчёта по финансам в CSV таблицу'),
    ],
  });

  await assert.rejects(
    () =>
      service.findDuplicateTasks({
        userId: 'user-1',
        projectId: 'proj-2',
        text: 'Починить авторизацию через Telegram в мобильном Safari',
      }),
    ProjectNotFoundError,
  );

  const duplicates = await service.findDuplicateTasks({
    userId: 'user-1',
    projectId: 'proj-1',
    text: 'Не работает авторизация через телеграм в мобильном Safari PWA',
  });

  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0]?.taskId, 't-dup');
  assert.ok((duplicates[0]?.score ?? 0) >= DUPLICATE_SIMILARITY_THRESHOLD);
});

test('IndexProjectDocuments indexes incrementally by content_hash and prunes deleted docs', async () => {
  const repo = new InMemorySemanticDocRepo();
  let taskList: Task[] = [
    makeTask('t1', 'p1', 'Настроить мониторинг серверов\nСобирать метрики CPU и RAM'),
    makeTask('t2', 'p1', 'Починить фильтр задач по приоритету'),
  ];
  let idSeq = 0;

  const indexer = new IndexProjectDocuments({
    semanticDocs: repo,
    tasks: { listByProject: async () => taskList },
    comments: {
      listByTaskIds: async () => [
        {
          id: 'c1',
          taskId: 't1',
          ownerUserId: 'u1',
          body: 'Добавили алерт при CPU > 90%',
          actorKind: 'user',
          agentName: null,
          notifyMode: 'all',
          replyToCommentId: null,
          quotedText: null,
          mergedFromTaskId: null,
          mergedFromLabel: null,
          createdAt: new Date('2026-12-20T00:00:00Z'),
          updatedAt: new Date('2026-12-20T00:00:00Z'),
        },
      ],
    },
    commits: {
      listByTasks: async () => [
        {
          taskId: 't1',
          sha: '1234567890abcdef',
          message: 'feat(monitoring): add CPU threshold alert',
          authorName: 'Dev',
          authorAvatarUrl: null,
          htmlUrl: 'https://github.com/org/repo/commit/1234567',
          committedAt: new Date('2026-12-20T00:00:00Z'),
          linkedAt: new Date('2026-12-20T00:00:00Z'),
        },
      ],
    },
    kbDocs: {
      listByProject: async () => [
        { path: 'ops/monitoring.md', content: '# Мониторинг\nАлерты приходят в Telegram', sha: 'sha1' },
      ],
    },
    idGen: () => `doc-${++idSeq}`,
    staleTtlMs: 0,
  });

  const first = await indexer.indexProject('p1', { force: true });
  assert.equal(first.upserted, 5); // 2 tasks + 1 comment + 1 commit + 1 kb
  assert.equal(repo.docs.length, 5);

  // Second run with unchanged content should upsert 0 docs.
  const second = await indexer.indexProject('p1', { force: true });
  assert.equal(second.upserted, 0);

  // Removing t2 should prune it from the index.
  taskList = [taskList[0]!];
  const third = await indexer.indexProject('p1', { force: true });
  assert.equal(third.upserted, 0);
  assert.equal(repo.docs.length, 4);
  assert.ok(!repo.docs.some((d) => d.entityId === 't2'));
});

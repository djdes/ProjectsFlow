import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  IdeaPlanEmptyIdeaError,
  IdeaPlanGraphError,
  type IdeaPlanNode,
} from '../../domain/ai-planner/IdeaPlan.js';
import { GithubNotConnectedError } from '../../domain/github/errors.js';
import {
  InsufficientProjectRoleError,
  ProjectNotFoundError,
} from '../../domain/project/errors.js';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { ProjectRole } from '../../domain/project/ProjectMembership.js';
import type { Task } from '../../domain/task/Task.js';
import type { GenerateLlmText, GenerateLlmTextInput } from '../llm/LlmTextGenerator.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { CreateTaskCommand } from '../task/CreateTask.js';
import { ApplyIdeaPlan } from './ApplyIdeaPlan.js';
import { IDEA_PLAN_JSON_SCHEMA, PlanIdeaIntoGraph } from './PlanIdeaIntoGraph.js';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    workspaceId: 'ws-1',
    ownerId: 'user-owner',
    name: 'ProjectsFlow',
    icon: null,
    status: 'active',
    gitRepoUrl: 'https://github.com/djdes/ProjectsFlow',
    kbRepoFullName: null,
    kbKind: 'none',
    financeVisibility: 'owner',
    dispatcherUserId: null,
    multiTaskWorker: false,
    isInbox: false,
    description: 'Platform for task management',
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeAccessDeps(project: Project | null, roleByUser: Record<string, ProjectRole>) {
  const projects = {
    getById: async (id: string) => (project && project.id === id ? project : null),
  } as unknown as ProjectRepository;

  const members = {
    findForProject: async (projectId: string, userId: string) => {
      const role = roleByUser[userId];
      if (!role || (project && project.id !== projectId)) return null;
      return { projectId, userId, role, joinedAt: new Date() };
    },
  } as unknown as ProjectMemberRepository;

  return { projects, members };
}

function sampleLlmPlanJson() {
  return JSON.stringify({
    summary: 'Добавление экспорта аналитики в CSV и UI-кнопки на доске',
    nodes: [
      {
        tempId: 't3',
        title: 'Кнопка экспорта на доске',
        description: 'Добавить кнопку экспорта в тулбар доски.',
        acceptanceCriteria: ['Кнопка видна редактору', 'Скачивается CSV-файл'],
        taskType: 'feature',
        priority: 3,
        runMode: 'quick',
        dependsOnTempIds: ['t2'],
        estimatedMinutes: 35,
        estimatedCostUsd: 0.7,
      },
      {
        tempId: 't1',
        title: 'Доменный сериализатор CSV',
        description: 'Реализовать экранирование полей CSV в domain.',
        acceptanceCriteria: ['Покрыто unit-тестами', 'Экранирует кавычки и переносы'],
        taskType: 'feature',
        priority: 1,
        runMode: 'quick',
        dependsOnTempIds: [],
        estimatedMinutes: 25,
        estimatedCostUsd: 0.45,
      },
      {
        tempId: 't2',
        title: 'HTTP-эндпоинт экспорта',
        description: 'GET /api/projects/:id/export.csv с проверкой read_project.',
        acceptanceCriteria: ['Возвращает text/csv', 'Проверяет доступ к проекту'],
        taskType: 'feature',
        priority: 2,
        runMode: 'full',
        dependsOnTempIds: ['t1'],
        estimatedMinutes: 50,
        estimatedCostUsd: 1.65,
      },
    ],
  });
}

describe('PlanIdeaIntoGraph', () => {
  it('enforces create_task access (rejects viewer with 403 and non-member with 404)', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-viewer': 'viewer' });
    const llm: GenerateLlmText = {
      generate: async () => {
        throw new Error('LLM should not be called');
      },
    };
    const planner = new PlanIdeaIntoGraph({ ...access, llm });

    await assert.rejects(
      () => planner.execute({ projectId: 'proj-1', userId: 'user-viewer', ideaText: 'Add export' }),
      InsufficientProjectRoleError,
    );
    await assert.rejects(
      () => planner.execute({ projectId: 'proj-1', userId: 'stranger', ideaText: 'Add export' }),
      ProjectNotFoundError,
    );
  });

  it('rejects empty idea text', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    const llm: GenerateLlmText = {
      generate: async () => ({ text: '{}', model: 'gpt', usage: null, costUsd: null }),
    };
    const planner = new PlanIdeaIntoGraph({ ...access, llm });

    await assert.rejects(
      () => planner.execute({ projectId: 'proj-1', userId: 'user-editor', ideaText: '   ' }),
      IdeaPlanEmptyIdeaError,
    );
  });

  it('injects real repo tree & manifest files, uses strict JSON schema, and sorts output topologically', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    let capturedLlmInput: GenerateLlmTextInput | null = null;
    const requestedFiles: string[] = [];

    const llm: GenerateLlmText = {
      generate: async (input) => {
        capturedLlmInput = input;
        return { text: sampleLlmPlanJson(), model: 'gpt-5', usage: null, costUsd: 0.05 };
      },
    };

    const repositoryCode = {
      getTree: async () => ({
        fullName: 'djdes/ProjectsFlow',
        truncated: false,
        entries: [
          { path: 'node_modules/pkg/index.js', type: 'file' as const, size: 100, sha: 's0', restricted: false },
          { path: 'package.json', type: 'file' as const, size: 400, sha: 's1', restricted: false },
          { path: 'CLAUDE.md', type: 'file' as const, size: 800, sha: 's2', restricted: false },
          { path: 'server', type: 'dir' as const, size: 0, sha: 's3', restricted: false },
          { path: 'client', type: 'dir' as const, size: 0, sha: 's4', restricted: false },
          { path: '.env', type: 'file' as const, size: 50, sha: 's5', restricted: true, restrictedReason: 'sensitive' as const },
        ],
      }),
      getFile: async (_projectId: string, _userId: string, path: string) => {
        requestedFiles.push(path);
        return {
          path,
          sha: 'sha-file',
          size: 50,
          content: path === 'package.json' ? '{"name":"projectsflow"}' : '# Architecture rules',
        };
      },
    };

    const planner = new PlanIdeaIntoGraph({ ...access, llm, repositoryCode });
    const plan = await planner.execute({
      projectId: 'proj-1',
      userId: 'user-editor',
      ideaText: 'Сделать экспорт задач в CSV',
      contextNotes: 'Без сторонних библиотек',
    });

    assert.ok(capturedLlmInput);
    const req = capturedLlmInput as GenerateLlmTextInput;
    assert.deepEqual(req.jsonSchema, IDEA_PLAN_JSON_SCHEMA);
    assert.ok(req.input.includes('djdes/ProjectsFlow'));
    assert.ok(req.input.includes('{"name":"projectsflow"}'));
    assert.ok(req.input.includes('# Architecture rules'));
    assert.ok(!req.input.includes('node_modules/pkg/index.js'));
    assert.ok(req.input.includes('Без сторонних библиотек'));
    assert.deepEqual(requestedFiles.sort(), ['CLAUDE.md', 'package.json']);

    assert.equal(plan.repoContextUsed, true);
    assert.deepEqual(
      plan.nodes.map((n) => n.tempId),
      ['t1', 't2', 't3'],
    );
    assert.equal(plan.totalEstimatedMinutes, 110);
    assert.equal(plan.totalEstimatedCostUsd, 2.8);
  });

  it('falls back gracefully when GitHub repository is not connected', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    const llm: GenerateLlmText = {
      generate: async () => ({
        text: `\`\`\`json\n${sampleLlmPlanJson()}\n\`\`\``,
        model: 'groq-fallback',
        usage: null,
        costUsd: null,
      }),
    };
    const repositoryCode = {
      getTree: async () => {
        throw new GithubNotConnectedError();
      },
      getFile: async () => {
        throw new Error('should not read files when tree fails');
      },
    };

    const planner = new PlanIdeaIntoGraph({ ...access, llm, repositoryCode });
    const plan = await planner.execute({
      projectId: 'proj-1',
      userId: 'user-editor',
      ideaText: 'Сделать экспорт задач в CSV',
    });

    assert.equal(plan.repoContextUsed, false);
    assert.equal(plan.nodes.length, 3);
  });

  it('rejects cyclic DAG returned by LLM', async () => {
    const project = makeProject({ gitRepoUrl: null });
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    const llm: GenerateLlmText = {
      generate: async () => ({
        text: JSON.stringify({
          summary: 'Broken cyclic plan',
          nodes: [
            {
              tempId: 't1',
              title: 'A',
              description: 'desc',
              acceptanceCriteria: ['ok'],
              taskType: 'feature',
              priority: 2,
              runMode: 'quick',
              dependsOnTempIds: ['t2'],
              estimatedMinutes: 30,
              estimatedCostUsd: 0.5,
            },
            {
              tempId: 't2',
              title: 'B',
              description: 'desc',
              acceptanceCriteria: ['ok'],
              taskType: 'feature',
              priority: 2,
              runMode: 'quick',
              dependsOnTempIds: ['t1'],
              estimatedMinutes: 30,
              estimatedCostUsd: 0.5,
            },
          ],
        }),
        model: 'gpt-5',
        usage: null,
        costUsd: null,
      }),
    };

    const planner = new PlanIdeaIntoGraph({ ...access, llm });
    await assert.rejects(
      () => planner.execute({ projectId: 'proj-1', userId: 'user-editor', ideaText: 'Cyclic' }),
      (err: unknown) => err instanceof IdeaPlanGraphError && err.code === 'cycle_detected',
    );
  });
});

describe('ApplyIdeaPlan', () => {
  it('creates tasks in topological order, links real upstream IDs, and starts roots when autoStartRoots=true', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    const createdCommands: CreateTaskCommand[] = [];
    let seq = 0;
    let notifiedProjectId: string | null = null;

    const createTask = {
      execute: async (cmd: CreateTaskCommand): Promise<Task> => {
        createdCommands.push(cmd);
        seq += 1;
        const id = `00000000-0000-0000-0000-00000000000${seq}`;
        return {
          id,
          projectId: cmd.projectId,
          createdBy: cmd.ownerUserId,
          assignee: { userId: cmd.ownerUserId, displayName: 'Editor', email: 'e@example.com' },
          description: cmd.description,
          icon: null,
          cover: null,
          coverPosition: 50,
          status: cmd.status,
          statusBeforeDone: null,
          position: seq * 1024,
          ralphMode: 'normal',
          runMode: cmd.runMode ?? 'quick',
          ralphCancelRequestedAt: null,
          ralphCancelRequestedBy: null,
          ralphCancelRequestedByDisplayName: null,
          deadline: null,
          startDate: null,
          parentTaskId: null,
          priority: cmd.priority ?? null,
          taskType: cmd.taskType ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    };

    const apply = new ApplyIdeaPlan({
      ...access,
      createTask,
      notifyTaskChanged: (pid) => {
        notifiedProjectId = pid;
      },
    });

    // Pass nodes out of topological order to verify ApplyIdeaPlan sorts before creation.
    const nodes: IdeaPlanNode[] = [
      {
        tempId: 't2',
        title: 'API эндпоинт',
        description: 'Сделать роут.',
        acceptanceCriteria: ['Возвращает 200'],
        taskType: 'feature',
        priority: 2,
        runMode: 'full',
        dependsOnTempIds: ['t1'],
        estimatedMinutes: 45,
        estimatedCostUsd: 1.5,
      },
      {
        tempId: 't1',
        title: 'Доменная модель',
        description: 'Создать типы.',
        acceptanceCriteria: ['Есть тесты'],
        taskType: 'feature',
        priority: 1,
        runMode: 'quick',
        dependsOnTempIds: [],
        estimatedMinutes: 20,
        estimatedCostUsd: 0.4,
      },
    ];

    const result = await apply.execute({
      projectId: 'proj-1',
      userId: 'user-editor',
      summary: 'План экспорта',
      nodes,
      autoStartRoots: true,
    });

    assert.equal(result.totalCreated, 2);
    assert.equal(result.startedRootsCount, 1);
    assert.equal(notifiedProjectId, 'proj-1');
    assert.equal(createdCommands.length, 2);

    // First created must be t1 (root -> todo)
    assert.equal(createdCommands[0]!.status, 'todo');
    assert.equal(createdCommands[0]!.priority, 1);
    assert.equal(createdCommands[0]!.runMode, 'quick');
    assert.ok(createdCommands[0]!.description.includes('**Доменная модель**'));
    assert.ok(createdCommands[0]!.description.includes('- [ ] Есть тесты'));

    // Second created must be t2 (dependent -> backlog, references real t1 ID)
    const rootId = result.idMap['t1']!;
    assert.equal(createdCommands[1]!.status, 'backlog');
    assert.equal(createdCommands[1]!.runMode, 'full');
    assert.ok(createdCommands[1]!.description.includes(rootId));
    assert.ok(createdCommands[1]!.description.includes('Доменная модель'));
    assert.deepEqual(result.created[1]!.dependsOnTaskIds, [rootId]);
  });

  it('keeps all tasks in backlog when autoStartRoots=false', async () => {
    const project = makeProject();
    const access = makeAccessDeps(project, { 'user-editor': 'editor' });
    const statuses: string[] = [];

    const apply = new ApplyIdeaPlan({
      ...access,
      createTask: {
        execute: async (cmd) => {
          statuses.push(cmd.status);
          return {
            id: `task-${statuses.length}`,
            projectId: cmd.projectId,
            createdBy: cmd.ownerUserId,
            assignee: { userId: cmd.ownerUserId, displayName: 'Editor', email: 'e@example.com' },
            description: cmd.description,
            icon: null,
            cover: null,
            coverPosition: 50,
            status: cmd.status,
            statusBeforeDone: null,
            position: 1024,
            ralphMode: 'normal',
            runMode: cmd.runMode ?? 'quick',
            ralphCancelRequestedAt: null,
            ralphCancelRequestedBy: null,
            ralphCancelRequestedByDisplayName: null,
            deadline: null,
            startDate: null,
            parentTaskId: null,
            priority: cmd.priority ?? null,
            taskType: cmd.taskType ?? null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        },
      },
    });

    const result = await apply.execute({
      projectId: 'proj-1',
      userId: 'user-editor',
      autoStartRoots: false,
      nodes: [
        {
          tempId: 't1',
          title: 'Root task',
          description: 'Do it',
          acceptanceCriteria: [],
          taskType: 'bug',
          priority: 1,
          runMode: 'quick',
          dependsOnTempIds: [],
          estimatedMinutes: 15,
          estimatedCostUsd: 0.3,
        },
      ],
    });

    assert.deepEqual(statuses, ['backlog']);
    assert.equal(result.startedRootsCount, 0);
  });
});

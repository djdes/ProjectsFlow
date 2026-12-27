import test from 'node:test';
import assert from 'node:assert/strict';
import { EvaluateWorkerBudgetGuard } from './EvaluateWorkerBudgetGuard.js';
import type { WorkerBudgetRepository } from './WorkerBudgetRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { Project } from '../../domain/project/Project.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { ProjectWorkerBudget } from '../../domain/worker-budget/WorkerBudget.js';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    name: 'Test Project',
    icon: null,
    cover: null,
    coverPosition: 50,
    ownerId: 'owner-1',
    workspaceId: 'ws-1',
    status: 'active',
    isInbox: false,
    kbKind: 'none',
    kbRepoUrl: null,
    gitRepoUrl: null,
    appRepoFullName: null,
    siteSlug: null,
    dispatcherUserId: 'dispatcher-1',
    multiTaskWorker: false,
    publicSlug: null,
    publicIndexing: false,
    publicAccent: null,
    publicTagline: null,
    kanbanSettings: null,
    groupAlias: null,
    groupKeywords: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Project;
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    projectId: 'proj-1',
    createdBy: 'owner-1',
    assignee: { userId: 'owner-1', displayName: 'Owner', avatarUrl: null },
    description: 'Исправить отображение карточки',
    icon: null,
    cover: null,
    coverPosition: 50,
    status: 'in_progress',
    statusBeforeDone: null,
    position: 1024,
    ralphMode: 'normal',
    runMode: 'quick',
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    ralphCancelRequestedByDisplayName: null,
    deadline: null,
    startDate: null,
    parentTaskId: null,
    priority: null,
    taskType: 'bug',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function createHarness(opts: {
  policy: ProjectWorkerBudget | null;
  task?: Task;
  taskCostUsd?: number;
  taskAttempts?: number;
  projectTodayCostUsd?: number;
}) {
  let currentTask = opts.task ?? makeTask();
  const updatedStatuses: TaskStatus[] = [];
  const createdComments: Array<{ body: string; actorKind?: string }> = [];
  const statusNotifications: Array<{ oldStatus: string; newStatus: string }> = [];

  const projects = {
    getById: async (id: string) => (id === 'proj-1' ? makeProject() : null),
  } as unknown as ProjectRepository;

  const members = {
    findForProject: async () => ({
      projectId: 'proj-1',
      userId: 'dispatcher-1',
      role: 'owner' as const,
      joinedAt: new Date(),
    }),
  } as unknown as ProjectMemberRepository;

  const tasks = {
    getById: async (id: string) => (id === currentTask.id ? currentTask : null),
    update: async (id: string, patch: { status?: TaskStatus }) => {
      if (id !== currentTask.id) return null;
      if (patch.status) {
        updatedStatuses.push(patch.status);
        currentTask = { ...currentTask, status: patch.status };
      }
      return currentTask;
    },
  } as unknown as TaskRepository;

  const comments = {
    create: async (input: { id: string; taskId: string; ownerUserId: string; body: string; actorKind?: string }) => {
      createdComments.push({ body: input.body, actorKind: input.actorKind });
      return {
        id: input.id,
        taskId: input.taskId,
        ownerUserId: input.ownerUserId,
        body: input.body,
        actorKind: (input.actorKind ?? 'system') as TaskComment['actorKind'],
        agentName: null,
        notifyMode: 'all' as const,
        replyToCommentId: null,
        quotedText: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
  } as unknown as TaskCommentRepository;

  const budgets: WorkerBudgetRepository = {
    getByProject: async () => opts.policy,
    upsert: async () => {
      throw new Error('not implemented');
    },
    getTaskUsage: async () => ({
      totalCostUsd: opts.taskCostUsd ?? 0,
      attemptsCount: opts.taskAttempts ?? 0,
    }),
    getProjectSpendSince: async () => opts.projectTodayCostUsd ?? 0,
    listProjectSessionsSince: async () => [],
  };

  const guard = new EvaluateWorkerBudgetGuard({
    projects,
    members,
    tasks,
    comments,
    budgets,
    idGen: () => 'comment-1',
    now: () => new Date('2026-12-27T12:00:00Z'),
    notifyStatusChanged: (_p, _t, oldStatus, newStatus) => {
      statusNotifications.push({ oldStatus, newStatus });
    },
  });

  return { guard, updatedStatuses, createdComments, statusNotifications, getTask: () => currentTask };
}

test('EvaluateWorkerBudgetGuard: allows within budget and returns recommended model route', async () => {
  const policy: ProjectWorkerBudget = {
    projectId: 'proj-1',
    maxCostPerTaskUsd: 5,
    maxAttemptsPerTask: 3,
    dailyBudgetUsd: 20,
    autoStopAction: 'awaiting_clarification',
    modelRouting: {
      bug: { tier: 'fast', runMode: 'quick' },
      feature: { tier: 'default', runMode: 'full' },
    },
    updatedAt: new Date(),
  };

  const harness = createHarness({
    policy,
    taskCostUsd: 1.5,
    taskAttempts: 1,
    projectTodayCostUsd: 4.0,
  });

  const result = await harness.guard.execute('proj-1', 'dispatcher-1', 'task-1');

  assert.equal(result.allowed, true);
  assert.deepEqual(result.recommendedRoute, {
    tier: 'fast',
    runMode: 'quick',
    source: 'task_type',
  });
  assert.equal(harness.updatedStatuses.length, 0);
  assert.equal(harness.createdComments.length, 0);
});

test('EvaluateWorkerBudgetGuard: blocks over task cost limit, moves task to awaiting_clarification, and posts Russian comment', async () => {
  const policy: ProjectWorkerBudget = {
    projectId: 'proj-1',
    maxCostPerTaskUsd: 3,
    maxAttemptsPerTask: 5,
    dailyBudgetUsd: 50,
    autoStopAction: 'awaiting_clarification',
    modelRouting: null,
    updatedAt: new Date(),
  };

  const harness = createHarness({
    policy,
    taskCostUsd: 3.25,
    taskAttempts: 2,
    projectTodayCostUsd: 3.25,
  });

  const result = await harness.guard.execute('proj-1', 'dispatcher-1', 'task-1');

  assert.equal(result.allowed, false);
  if (!result.allowed) {
    assert.equal(result.reason, 'task_cost_limit');
    assert.equal(result.autoStopped, true);
  }
  assert.deepEqual(harness.updatedStatuses, ['awaiting_clarification']);
  assert.equal(harness.getTask().status, 'awaiting_clarification');
  assert.equal(harness.statusNotifications.length, 1);
  assert.deepEqual(harness.statusNotifications[0], {
    oldStatus: 'in_progress',
    newStatus: 'awaiting_clarification',
  });
  assert.equal(harness.createdComments.length, 1);
  assert.equal(harness.createdComments[0]!.actorKind, 'system');
  assert.match(harness.createdComments[0]!.body, /Авто-стоп воркера/);
  assert.match(harness.createdComments[0]!.body, /Повысить лимит/);
});

test('EvaluateWorkerBudgetGuard: does not duplicate comment if task is already awaiting_clarification', async () => {
  const policy: ProjectWorkerBudget = {
    projectId: 'proj-1',
    maxCostPerTaskUsd: 3,
    maxAttemptsPerTask: 2,
    dailyBudgetUsd: 50,
    autoStopAction: 'awaiting_clarification',
    modelRouting: null,
    updatedAt: new Date(),
  };

  const harness = createHarness({
    policy,
    task: makeTask({ status: 'awaiting_clarification' }),
    taskCostUsd: 1,
    taskAttempts: 2,
    projectTodayCostUsd: 5,
  });

  const result = await harness.guard.execute('proj-1', 'dispatcher-1', 'task-1');

  assert.equal(result.allowed, false);
  if (!result.allowed) {
    assert.equal(result.reason, 'task_attempts_limit');
    assert.equal(result.autoStopped, false);
  }
  assert.equal(harness.updatedStatuses.length, 0);
  assert.equal(harness.createdComments.length, 0);
});

test('EvaluateWorkerBudgetGuard: respects block_only action without moving task or commenting', async () => {
  const policy: ProjectWorkerBudget = {
    projectId: 'proj-1',
    maxCostPerTaskUsd: null,
    maxAttemptsPerTask: null,
    dailyBudgetUsd: 10,
    autoStopAction: 'block_only',
    modelRouting: null,
    updatedAt: new Date(),
  };

  const harness = createHarness({
    policy,
    taskCostUsd: 0.5,
    taskAttempts: 1,
    projectTodayCostUsd: 10.5,
  });

  const result = await harness.guard.execute('proj-1', 'dispatcher-1', 'task-1');

  assert.equal(result.allowed, false);
  if (!result.allowed) {
    assert.equal(result.reason, 'daily_budget_limit');
    assert.equal(result.autoStopped, false);
  }
  assert.equal(harness.updatedStatuses.length, 0);
  assert.equal(harness.createdComments.length, 0);
});

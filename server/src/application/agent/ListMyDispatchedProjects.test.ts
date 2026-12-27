import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { Task } from '../../domain/task/Task.js';
import type { AiPromptJobRepository } from '../ai-prompt/AiPromptJobRepository.js';
import type { AutomationRepository } from '../automation/AutomationRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import { ListMyDispatchedProjects } from './ListMyDispatchedProjects.js';

function makeProject(over: Partial<Project> & { id: string; name: string }): Project {
  return {
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    icon: null,
    status: 'active',
    gitRepoUrl: 'https://github.com/org/repo',
    kbRepoFullName: null,
    kbKind: 'local',
    financeVisibility: 'owner',
    dispatcherUserId: 'dispatcher-1',
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    updatedAt: new Date('2026-06-02T12:00:00.000Z'),
    ...over,
  };
}

function makeTask(id: string, projectId: string, status: Task['status']): Task {
  return {
    id,
    projectId,
    createdBy: 'owner-1',
    creator: null,
    assignee: { userId: 'owner-1', displayName: 'Owner', avatarUrl: null },
    description: 'task',
    icon: null,
    cover: null,
    coverPosition: 50,
    status,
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
    taskType: null,
    originWorkspaceId: null,
    groupOrigin: null,
    recurrence: null,
    recurrenceNextTaskId: null,
    deletedAt: null,
    deletedBy: null,
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    updatedAt: new Date('2026-06-01T10:00:00.000Z'),
  };
}

test('uses batched countOpenByProjectIds once without N+1 listByProject calls', async () => {
  const p1 = makeProject({ id: 'p-1', name: 'Alpha' });
  const p2 = makeProject({ id: 'p-2', name: 'Beta' });
  const p3 = makeProject({ id: 'p-3', name: 'Gamma' });

  const batchedCalls: Array<readonly string[]> = [];
  let listByProjectCalls = 0;

  const useCase = new ListMyDispatchedProjects({
    projects: {
      listDispatchedByUser: async () => [p1, p2, p3],
    } as unknown as ProjectRepository,
    tasks: {
      countOpenByProjectIds: async (ids: readonly string[]) => {
        batchedCalls.push(ids);
        return new Map([
          ['p-1', 4],
          ['p-3', 1],
        ]);
      },
      listByProject: async () => {
        listByProjectCalls++;
        throw new Error('listByProject must not be called when countOpenByProjectIds exists');
      },
    } as unknown as TaskRepository,
    aiPromptJobs: {
      countPendingByProjectForDispatcher: async () => [
        { projectId: 'p-1', count: 2 },
        { projectId: null, count: 5 },
      ],
    } as unknown as AiPromptJobRepository,
    automation: {
      listEnabledProjectIds: async () => ['p-2', 'p-3'],
    } as unknown as AutomationRepository,
  });

  const result = await useCase.execute('dispatcher-1');

  assert.equal(listByProjectCalls, 0);
  assert.deepEqual(batchedCalls, [['p-1', 'p-2', 'p-3']]);
  assert.equal(result.length, 3);
  assert.deepEqual(
    result.map((r) => ({
      id: r.project.id,
      openTaskCount: r.openTaskCount,
      pendingAiPromptJobCount: r.pendingAiPromptJobCount,
      automationEnabled: r.automationEnabled,
    })),
    [
      { id: 'p-1', openTaskCount: 4, pendingAiPromptJobCount: 2, automationEnabled: false },
      { id: 'p-2', openTaskCount: 0, pendingAiPromptJobCount: 0, automationEnabled: true },
      { id: 'p-3', openTaskCount: 1, pendingAiPromptJobCount: 0, automationEnabled: true },
    ],
  );
});

test('short-circuits with zero extra queries when user has no dispatched projects', async () => {
  let tasksCalls = 0;
  let aiCalls = 0;
  let autoCalls = 0;

  const useCase = new ListMyDispatchedProjects({
    projects: {
      listDispatchedByUser: async () => [],
    } as unknown as ProjectRepository,
    tasks: {
      countOpenByProjectIds: async () => {
        tasksCalls++;
        return new Map();
      },
    } as unknown as TaskRepository,
    aiPromptJobs: {
      countPendingByProjectForDispatcher: async () => {
        aiCalls++;
        return [];
      },
    } as unknown as AiPromptJobRepository,
    automation: {
      listEnabledProjectIds: async () => {
        autoCalls++;
        return [];
      },
    } as unknown as AutomationRepository,
  });

  const result = await useCase.execute('dispatcher-empty');
  assert.deepEqual(result, []);
  assert.equal(tasksCalls, 0);
  assert.equal(aiCalls, 0);
  assert.equal(autoCalls, 0);
});

test('falls back to listByProject when legacy fake TaskRepository omits countOpenByProjectIds', async () => {
  const p1 = makeProject({ id: 'p-1', name: 'Alpha' });
  const p2 = makeProject({ id: 'p-2', name: 'Beta' });

  const tasksByProject: Record<string, Task[]> = {
    'p-1': [
      makeTask('t1', 'p-1', 'todo'),
      makeTask('t2', 'p-1', 'in_progress'),
      makeTask('t3', 'p-1', 'awaiting_clarification'),
      makeTask('t4', 'p-1', 'backlog'),
      makeTask('t5', 'p-1', 'done'),
      makeTask('t6', 'p-1', 'manual'),
    ],
    'p-2': [makeTask('t7', 'p-2', 'done')],
  };

  const useCase = new ListMyDispatchedProjects({
    projects: {
      listDispatchedByUser: async () => [p1, p2],
    } as unknown as ProjectRepository,
    tasks: {
      listByProject: async (projectId: string) => tasksByProject[projectId] ?? [],
    } as unknown as TaskRepository,
    aiPromptJobs: {
      countPendingByProjectForDispatcher: async () => [],
    } as unknown as AiPromptJobRepository,
    automation: {
      listEnabledProjectIds: async () => [],
    } as unknown as AutomationRepository,
  });

  const result = await useCase.execute('dispatcher-1');
  assert.equal(result[0]?.openTaskCount, 3);
  assert.equal(result[1]?.openTaskCount, 0);
});

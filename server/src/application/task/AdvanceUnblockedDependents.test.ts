import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { TaskCommit } from '../../domain/task/TaskCommit.js';
import type { TaskDependencyEdge } from '../../domain/task/TaskDependency.js';
import type { CreateTaskCommentInput } from './TaskCommentRepository.js';
import { AdvanceUnblockedDependents } from './AdvanceUnblockedDependents.js';
import { MoveTask } from './MoveTask.js';
import { TaskApprovalService } from './TaskApprovalService.js';

const PROJECT_ID = 'project-1';
const ACTOR_ID = 'user-1';

function makeTask(overrides: Partial<Task> & { id: string; status: TaskStatus }): Task {
  return {
    projectId: PROJECT_ID,
    createdBy: ACTOR_ID,
    assignee: { userId: 'assignee-1', displayName: 'Исполнитель', avatarUrl: null },
    description: `Задача ${overrides.id}`,
    icon: null,
    cover: null,
    coverPosition: 50,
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
    autoStartOnUnblock: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

function makeHarness(input: {
  tasks: Task[];
  edges: Array<{ taskId: string; dependsOnTaskId: string }>;
  commits?: TaskCommit[];
  workerEnabled?: boolean;
}) {
  const store = new Map(input.tasks.map((t) => [t.id, { ...t }]));
  const edges: TaskDependencyEdge[] = input.edges.map((e) => ({
    ...e,
    createdBy: ACTOR_ID,
    createdAt: new Date(0),
  }));
  const commits = input.commits ?? [];
  const createdComments: CreateTaskCommentInput[] = [];
  const statusEvents: Array<{ taskId: string; oldStatus: string; newStatus: string }> = [];
  const taskChangedProjects: string[] = [];
  const commentEvents: Array<{ taskId: string; commentId: string; actorKind?: string }> = [];
  let seq = 0;

  const taskRepo = {
    getById: async (id: string) => store.get(id) ?? null,
    listByIds: async (ids: readonly string[]) =>
      ids.map((id) => store.get(id)).filter((t): t is Task => Boolean(t)),
    getPositionBounds: async (_projectId: string, status: TaskStatus) => {
      const inCol = [...store.values()].filter((t) => t.status === status);
      if (inCol.length === 0) return null;
      const positions = inCol.map((t) => t.position);
      return { min: Math.min(...positions), max: Math.max(...positions) };
    },
    update: async (
      taskId: string,
      patch: Partial<Task>,
      _actor?: string | null,
      expected?: { projectId: string; status: TaskStatus },
    ) => {
      const current = store.get(taskId);
      if (!current) return null;
      if (expected && (current.projectId !== expected.projectId || current.status !== expected.status)) {
        return null;
      }
      const next: Task = { ...current, ...patch };
      store.set(taskId, next);
      return next;
    },
  };

  const depRepo = {
    listByProject: async () => edges,
    listDependencies: async (taskId: string) => edges.filter((e) => e.taskId === taskId),
    listDependents: async (dependsOnTaskId: string) =>
      edges.filter((e) => e.dependsOnTaskId === dependsOnTaskId),
    add: async () => true,
    remove: async () => true,
    deleteByTask: async () => {},
  };

  const commitRepo = {
    listByTasks: async (taskIds: readonly string[]) => {
      const set = new Set(taskIds);
      return commits.filter((c) => set.has(c.taskId));
    },
  };

  const commentRepo = {
    create: async (c: CreateTaskCommentInput) => {
      createdComments.push(c);
      return {
        id: c.id,
        taskId: c.taskId,
        ownerUserId: c.ownerUserId,
        body: c.body,
        actorKind: c.actorKind ?? 'user',
        agentName: c.agentName ?? null,
        notifyMode: c.notifyMode ?? 'all',
        replyToCommentId: null,
        quotedText: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      };
    },
  };

  const advance = new AdvanceUnblockedDependents({
    dependencies: depRepo as never,
    tasks: taskRepo as never,
    taskCommits: commitRepo as never,
    comments: commentRepo as never,
    idGen: () => `comment-${++seq}`,
    workerPolicy: {
      isEnabledForProject: async () => input.workerEnabled ?? true,
    },
    onTaskChanged: (projectId) => taskChangedProjects.push(projectId),
    onStatusChanged: (_p, taskId, oldStatus, newStatus) =>
      statusEvents.push({ taskId, oldStatus, newStatus }),
    onCommentAdded: (_p, taskId, commentId, _owner, actorKind) =>
      commentEvents.push({ taskId, commentId, actorKind }),
  });

  return {
    advance,
    store,
    taskRepo,
    createdComments,
    statusEvents,
    taskChangedProjects,
    commentEvents,
  };
}

test('partial unblock: dependent stays waiting when another upstream dependency is not done', async () => {
  const taskA = makeTask({ id: 'A', status: 'done', description: 'Шаг 1: схема БД' });
  const taskB = makeTask({ id: 'B', status: 'in_progress', description: 'Шаг 2: API' });
  const taskC = makeTask({
    id: 'C',
    status: 'backlog',
    description: 'Шаг 3: UI',
    autoStartOnUnblock: true,
  });

  const h = makeHarness({
    tasks: [taskA, taskB, taskC],
    edges: [
      { taskId: 'C', dependsOnTaskId: 'A' },
      { taskId: 'C', dependsOnTaskId: 'B' },
    ],
  });

  const result = await h.advance.execute({
    projectId: PROJECT_ID,
    completedTask: taskA,
    actorUserId: ACTOR_ID,
  });

  assert.equal(result.length, 0);
  assert.equal(h.store.get('C')?.status, 'backlog');
  assert.equal(h.createdComments.length, 0);
  assert.equal(h.taskChangedProjects.length, 0);
});

test('full unblock: transitions waiting backlog task to todo, posts handoff comment with commits, emits realtime events', async () => {
  const taskA = makeTask({ id: 'A', status: 'done', description: 'Настроить миграцию\nПодробности' });
  const taskB = makeTask({
    id: 'B',
    status: 'backlog',
    description: 'Реализовать UI',
    autoStartOnUnblock: true,
  });

  const h = makeHarness({
    tasks: [taskA, taskB],
    edges: [{ taskId: 'B', dependsOnTaskId: 'A' }],
    commits: [
      {
        taskId: 'A',
        sha: 'abcdef1234567890abcdef1234567890abcdef12',
        message: 'feat: add migration 200\n\nExtra details',
        authorName: 'Dev',
        authorAvatarUrl: null,
        htmlUrl: 'https://github.com/example/repo/commit/abcdef1',
        committedAt: new Date(0),
        linkedAt: new Date(0),
      },
    ],
  });

  const result = await h.advance.execute({
    projectId: PROJECT_ID,
    completedTask: taskA,
    actorUserId: ACTOR_ID,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0]?.task.id, 'B');
  assert.equal(result[0]?.previousStatus, 'backlog');
  assert.equal(h.store.get('B')?.status, 'todo');

  assert.equal(h.createdComments.length, 1);
  const comment = h.createdComments[0]!;
  assert.equal(comment.taskId, 'B');
  assert.equal(comment.actorKind, 'system');
  assert.match(comment.body, /Настроить миграцию/);
  assert.match(comment.body, /done/);
  assert.match(comment.body, /abcdef1/);
  assert.match(comment.body, /feat: add migration 200/);

  assert.deepEqual(h.statusEvents, [{ taskId: 'B', oldStatus: 'backlog', newStatus: 'todo' }]);
  assert.deepEqual(h.taskChangedProjects, [PROJECT_ID]);
  assert.deepEqual(h.commentEvents, [
    { taskId: 'B', commentId: 'comment-1', actorKind: 'system' },
  ]);
});

test('full unblock from manual status transitions to todo', async () => {
  const taskA = makeTask({ id: 'A', status: 'done', description: 'Базовый API' });
  const taskB = makeTask({
    id: 'B',
    status: 'manual',
    description: 'Интеграция клиента',
    autoStartOnUnblock: true,
  });

  const h = makeHarness({
    tasks: [taskA, taskB],
    edges: [{ taskId: 'B', dependsOnTaskId: 'A' }],
  });

  const result = await h.advance.execute({
    projectId: PROJECT_ID,
    completedTask: taskA,
    actorUserId: ACTOR_ID,
  });

  assert.equal(result.length, 1);
  assert.equal(h.store.get('B')?.status, 'todo');
  assert.equal(h.createdComments.length, 1);
});

test('disabled autoStartOnUnblock does not move unblocked task', async () => {
  const taskA = makeTask({ id: 'A', status: 'done', description: 'Шаг 1' });
  const taskB = makeTask({
    id: 'B',
    status: 'backlog',
    description: 'Шаг 2',
    autoStartOnUnblock: false,
  });

  const h = makeHarness({
    tasks: [taskA, taskB],
    edges: [{ taskId: 'B', dependsOnTaskId: 'A' }],
  });

  const result = await h.advance.execute({
    projectId: PROJECT_ID,
    completedTask: taskA,
    actorUserId: ACTOR_ID,
  });

  assert.equal(result.length, 0);
  assert.equal(h.store.get('B')?.status, 'backlog');
  assert.equal(h.createdComments.length, 0);
});

test('respects workerPolicy: does not auto-start when worker is disabled for project', async () => {
  const taskA = makeTask({ id: 'A', status: 'done', description: 'Шаг 1' });
  const taskB = makeTask({
    id: 'B',
    status: 'backlog',
    description: 'Шаг 2',
    autoStartOnUnblock: true,
  });

  const h = makeHarness({
    tasks: [taskA, taskB],
    edges: [{ taskId: 'B', dependsOnTaskId: 'A' }],
    workerEnabled: false,
  });

  const result = await h.advance.execute({
    projectId: PROJECT_ID,
    completedTask: taskA,
    actorUserId: ACTOR_ID,
  });

  assert.equal(result.length, 0);
  assert.equal(h.store.get('B')?.status, 'backlog');
  assert.equal(h.createdComments.length, 0);
});

test('MoveTask hook triggers AdvanceUnblockedDependents when task transitions to done', async () => {
  const taskA = makeTask({ id: 'A', status: 'in_progress', description: 'Backend endpoint' });
  const taskB = makeTask({
    id: 'B',
    status: 'backlog',
    description: 'Frontend screen',
    autoStartOnUnblock: true,
  });

  const h = makeHarness({
    tasks: [taskA, taskB],
    edges: [{ taskId: 'B', dependsOnTaskId: 'A' }],
  });

  const approval = new TaskApprovalService({
    workspaces: {
      getById: async () => ({
        id: 'ws-1',
        name: 'Team',
        icon: null,
        kind: 'team',
        requireTaskApproval: false,
        workerEnabled: true,
        ownerUserId: ACTOR_ID,
        createdAt: new Date(0),
      }),
      getMembership: async () => ({ workspaceId: 'ws-1', userId: ACTOR_ID, role: 'owner' }),
    } as never,
  });

  const moveTask = new MoveTask({
    projects: {
      getById: async () => ({
        id: PROJECT_ID,
        workspaceId: 'ws-1',
        ownerId: ACTOR_ID,
        name: 'Project',
        isInbox: false,
      }),
    } as never,
    members: {
      findForProject: async () => ({ projectId: PROJECT_ID, userId: ACTOR_ID, role: 'owner' }),
    } as never,
    tasks: h.taskRepo as never,
    approval,
    advanceUnblockedDependents: h.advance,
  });

  await moveTask.execute({
    projectId: PROJECT_ID,
    ownerUserId: ACTOR_ID,
    taskId: 'A',
    targetStatus: 'done',
    beforeTaskId: null,
    afterTaskId: null,
  });

  assert.equal(h.store.get('A')?.status, 'done');
  assert.equal(h.store.get('B')?.status, 'todo');
  assert.equal(h.createdComments.length, 1);
  assert.match(h.createdComments[0]!.body, /Backend endpoint/);
});

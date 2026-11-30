import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PrepareTaskMerge } from './PrepareTaskMerge.js';
import { TaskMergeDispatcherUnavailableError, TaskMergeSameTaskError, TaskMergeWorkerBusyError } from '../../domain/task/errors.js';
import { ProjectNotFoundError } from '../../domain/project/errors.js';
import { parseMergeJobInput } from '../../domain/task/merge.js';
import { AiPromptProjectHasNoDispatcherError } from '../../domain/ai-prompt/errors.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { TaskMergeAccess } from './taskMergeAccess.js';

function task(id: string, projectId: string, status: TaskStatus = 'backlog'): Task {
  return { id, projectId, status, description: `Задача ${id}\nподробности`, deadline: null, priority: null } as unknown as Task;
}

function comment(taskId: string, body: string, actorKind: TaskComment['actorKind'] = 'user'): TaskComment {
  const at = new Date('2026-11-29T10:00:00Z');
  return {
    id: `c-${body}`, taskId, ownerUserId: 'u-oleg', body, actorKind, agentName: null, notifyMode: 'all',
    replyToCommentId: null, quotedText: null, createdAt: at, updatedAt: at,
  };
}

type Setup = {
  tasks?: Record<string, Task>;
  denied?: string;
  running?: string[];
  serverHandles?: boolean;
  enqueueError?: Error;
};

function setup(opts: Setup = {}) {
  const tasks = opts.tasks ?? { B: task('B', 'p1'), A: task('A', 'p2') };
  const enqueued: { text: string; mode?: string; projectId: string | null; userId: string }[] = [];
  const access: TaskMergeAccess = async ({ projectId, taskId }) => {
    if (taskId === opts.denied) throw new ProjectNotFoundError();
    const t = tasks[taskId];
    if (!t || t.projectId !== projectId) throw new ProjectNotFoundError();
    return t;
  };
  const uc = new PrepareTaskMerge({
    access,
    comments: {
      listByTask: async (taskId: string) =>
        taskId === 'A' ? [comment('A', 'полезное'), comment('A', 'служебное', 'system')] : [comment('B', 'тоже')],
    },
    authorNames: async () => new Map([['u-oleg', 'Олег']]),
    live: { listRunningTaskIds: async () => opts.running ?? [] },
    enqueue: {
      execute: async (input) => {
        if (opts.enqueueError) throw opts.enqueueError;
        enqueued.push(input);
        return { id: 'job-1' } as never;
      },
    },
    serverHandlesMode: async () => opts.serverHandles ?? true,
  });
  return { uc, enqueued };
}

const input = { userId: 'u1', targetProjectId: 'p1', targetTaskId: 'B', sourceProjectId: 'p2', sourceTaskId: 'A' };

test('prepare: та же задача — TaskMergeSameTaskError', async () => {
  const { uc } = setup();
  await assert.rejects(uc.execute({ ...input, sourceProjectId: 'p1', sourceTaskId: 'B' }), TaskMergeSameTaskError);
});

test('prepare: нет прав на источник — ошибка доступа, job не ставится', async () => {
  const { uc, enqueued } = setup({ denied: 'A' });
  await assert.rejects(uc.execute(input), ProjectNotFoundError);
  assert.equal(enqueued.length, 0);
});

test('prepare: источник у воркера — TaskMergeWorkerBusyError', async () => {
  const { uc } = setup({ tasks: { B: task('B', 'p1'), A: task('A', 'p2', 'in_progress') } });
  await assert.rejects(uc.execute(input), TaskMergeWorkerBusyError);
});

test('prepare: идёт LIVE-сессия по цели — TaskMergeWorkerBusyError', async () => {
  const { uc } = setup({ running: ['B'] });
  await assert.rejects(uc.execute(input), TaskMergeWorkerBusyError);
});

test('prepare: серверная очередь выключена — job уходит диспетчеру (Ralph) текстовым конвертом', async () => {
  const { uc, enqueued } = setup({ serverHandles: false });
  assert.deepEqual(await uc.execute(input), { jobId: 'job-1' });
  assert.equal(enqueued[0]!.mode, 'text');
  const env = JSON.parse(enqueued[0]!.text);
  assert.equal(env.v, 1);
  assert.match(env.instructions, /ОДНУ задачу/);
  assert.deepEqual(parseMergeJobInput(enqueued[0]!.text), { targetTaskId: 'B', sourceTaskId: 'A' });
});

test('prepare: у проекта нет диспетчера — TaskMergeDispatcherUnavailableError', async () => {
  const { uc } = setup({ serverHandles: false, enqueueError: new AiPromptProjectHasNoDispatcherError('p1') });
  await assert.rejects(uc.execute(input), TaskMergeDispatcherUnavailableError);
});

test('prepare: ставит job merge на проект цели, в конверте обе задачи и комментарии без системных', async () => {
  const { uc, enqueued } = setup();
  assert.deepEqual(await uc.execute(input), { jobId: 'job-1' });
  assert.equal(enqueued[0]!.mode, 'merge');
  assert.equal(enqueued[0]!.projectId, 'p1');
  assert.equal(enqueued[0]!.userId, 'u1');
  assert.deepEqual(parseMergeJobInput(enqueued[0]!.text), { targetTaskId: 'B', sourceTaskId: 'A' });
  const env = JSON.parse(enqueued[0]!.text);
  assert.deepEqual(env.source.comments.map((c: { body: string }) => c.body), ['полезное']);
  assert.equal(env.source.comments[0].author, 'Олег');
});

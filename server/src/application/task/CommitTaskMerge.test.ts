import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommitTaskMerge } from './CommitTaskMerge.js';
import {
  TaskMergeBadOutputError,
  TaskMergeJobMismatchError,
  TaskMergeNotReadyError,
  TaskMergeWorkerBusyError,
  TaskNotFoundError,
} from '../../domain/task/errors.js';
import { buildMergeJobInput } from '../../domain/task/merge.js';
import type { AiPromptJob } from '../../domain/ai-prompt/AiPromptJob.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { ApplyTaskMergeInput } from './TaskMergeRepository.js';
import type { TaskMergeAccess } from './taskMergeAccess.js';

function task(id: string, projectId: string, extra: Partial<Task> = {}): Task {
  return { id, projectId, status: 'backlog' as TaskStatus, description: `Задача ${id}\nподробности`, deadline: null, priority: null, ...extra } as unknown as Task;
}

const snap = (taskId: string, projectId: string) => ({ taskId, projectId, description: '', comments: [] });

function job(extra: Partial<AiPromptJob> = {}): AiPromptJob {
  return {
    id: 'job-1', createdBy: 'u1', mode: 'merge', status: 'succeeded',
    inputText: buildMergeJobInput(snap('B', 'p1'), snap('A', 'p2')),
    improvedText: '{"title":"T","description":"D"}', error: null,
    ...extra,
  } as AiPromptJob;
}

function setup(opts: { job?: AiPromptJob | null; tasks?: Record<string, Task>; running?: string[] } = {}) {
  const tasks: Record<string, Task> = opts.tasks ?? {
    B: task('B', 'p1', { deadline: '2026-12-05', priority: 3 }),
    A: task('A', 'p2', { deadline: '2026-12-01', priority: null }),
  };
  const applied: ApplyTaskMergeInput[] = [];
  const access: TaskMergeAccess = async ({ taskId }) => {
    const t = tasks[taskId];
    if (!t) throw new TaskNotFoundError(taskId);
    return t;
  };
  const uc = new CommitTaskMerge({
    access,
    jobs: { findById: async () => (opts.job === undefined ? job() : opts.job) },
    live: { listRunningTaskIds: async () => opts.running ?? [] },
    merges: { apply: async (i) => void applied.push(i) },
    tasks: { getById: async (id: string) => ({ ...tasks[id]!, description: 'T\n\nD' }) },
    newId: () => 'sys-1',
  });
  return { uc, applied };
}

const input = { userId: 'u1', targetProjectId: 'p1', targetTaskId: 'B', sourceProjectId: 'p2', sourceTaskId: 'A', jobId: 'job-1' };

test('rejects job for another pair', async () => {
  const other = setup({ job: job({ inputText: buildMergeJobInput(snap('B', 'p1'), snap('X', 'p2')) }) });
  await assert.rejects(other.uc.execute(input), TaskMergeJobMismatchError);
  assert.equal(other.applied.length, 0);
  const foreign = setup({ job: job({ createdBy: 'someone-else' }) });
  await assert.rejects(foreign.uc.execute(input), TaskMergeJobMismatchError);
  const notMerge = setup({ job: job({ mode: 'improve' }) });
  await assert.rejects(notMerge.uc.execute(input), TaskMergeJobMismatchError);
  const missing = setup({ job: null });
  await assert.rejects(missing.uc.execute(input), TaskMergeJobMismatchError);
});

test('job not finished — TaskMergeNotReadyError; failed job — TaskMergeBadOutputError with its error', async () => {
  await assert.rejects(setup({ job: job({ status: 'running', improvedText: null }) }).uc.execute(input), TaskMergeNotReadyError);
  await assert.rejects(
    setup({ job: job({ status: 'failed', improvedText: null, error: 'llm_failed: timeout' }) }).uc.execute(input),
    (e: Error) => e instanceof TaskMergeBadOutputError && /llm_failed: timeout/.test(e.message),
  );
});

test('broken improvedText — TaskMergeBadOutputError', async () => {
  const { uc, applied } = setup({ job: job({ improvedText: 'не json' }) });
  await assert.rejects(uc.execute(input), TaskMergeBadOutputError);
  assert.equal(applied.length, 0);
});

test('rejects when source deleted meanwhile', async () => {
  const { uc, applied } = setup({ tasks: { B: task('B', 'p1') } });
  await assert.rejects(uc.execute(input), TaskNotFoundError);
  assert.equal(applied.length, 0);
});

test('rejects when target became worker-busy', async () => {
  const { uc, applied } = setup({ running: ['B'] });
  await assert.rejects(uc.execute(input), TaskMergeWorkerBusyError);
  assert.equal(applied.length, 0);
});

test('success: apply gets composed description, merged scalars and source label; returns updated target', async () => {
  const { uc, applied } = setup();
  const result = await uc.execute(input);
  assert.deepEqual(applied[0], {
    targetTaskId: 'B',
    sourceTaskId: 'A',
    actorUserId: 'u1',
    description: 'T\n\nD',
    deadline: '2026-12-01',
    priority: 3,
    sourceLabel: 'Задача A',
    systemCommentId: 'sys-1',
  });
  assert.equal(result.id, 'B');
  assert.equal(result.description, 'T\n\nD');
});

test('success: checklist items the dispatcher dropped are appended with their state', async () => {
  const { uc, applied } = setup({
    tasks: {
      B: task('B', 'p1', { description: 'Задача B\n- [ ] Собрать ссылки' } as Partial<Task>),
      A: task('A', 'p2', { description: 'Задача A\n- [x] Созвониться' } as Partial<Task>),
    },
  });
  await uc.execute(input);
  assert.equal(applied[0]!.description, 'T\n\nD\n\n- [ ] Собрать ссылки\n- [x] Созвониться');
});

test('success: a text-mode job from the dispatcher (Ralph) is accepted', async () => {
  const env = JSON.stringify({ v: 1, instructions: 'x', input: buildMergeJobInput(snap('B', 'p1'), snap('A', 'p2')) });
  const { uc, applied } = setup({ job: job({ mode: 'text', inputText: env, improvedText: '```json\n{"title":"T","description":"D"}\n```' }) });
  await uc.execute(input);
  assert.equal(applied[0]!.description, 'T\n\nD');
});

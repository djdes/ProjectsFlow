import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MergeTasks, type MergeStage } from './MergeTasks';
import type { TaskMergeRepository } from './TaskMergeRepository';
import type { AiPromptJobResult, AiPromptRepository } from '../ai/AiPromptRepository';
import type { Task } from '../../domain/task/Task';

const pair = { target: { projectId: 'p1', taskId: 'B' }, source: { projectId: 'p2', taskId: 'A' } };

function setup(statuses: AiPromptJobResult['status'][], opts: { error?: string; clock?: () => number } = {}) {
  const commits: unknown[] = [];
  const merges: TaskMergeRepository = {
    prepare: async () => ({ jobId: 'job-1' }),
    commit: async (...args) => {
      commits.push(args);
      return { id: 'B' } as Task;
    },
  };
  let i = 0;
  const ai: Pick<AiPromptRepository, 'waitFor'> = {
    waitFor: async (jobId) => {
      const status = statuses[Math.min(i++, statuses.length - 1)]!;
      return { jobId, status, improvedText: null, error: status === 'failed' ? (opts.error ?? 'boom') : null };
    },
  };
  return { uc: new MergeTasks(merges, ai, opts.clock), commits };
}

test('stages follow job statuses queued → running → saving, then commit', async () => {
  const { uc, commits } = setup(['queued', 'running', 'succeeded']);
  const stages: MergeStage[] = [];
  const task = await uc.execute(pair, (s) => stages.push(s));
  assert.deepEqual(stages, ['queued', 'running', 'saving']);
  assert.equal(task.id, 'B');
  assert.deepEqual(commits[0], ['p1', 'B', { projectId: 'p2', taskId: 'A' }, 'job-1']);
});

test('failed job → error with job text, no commit', async () => {
  const { uc, commits } = setup(['running', 'failed'], { error: 'llm_failed: timeout' });
  await assert.rejects(uc.execute(pair, () => {}), /llm_failed: timeout/);
  assert.equal(commits.length, 0);
});

test('dispatcher never answers → «Диспетчер не ответил вовремя»', async () => {
  let now = 0;
  const { uc, commits } = setup(['queued'], { clock: () => (now += 60_000) });
  await assert.rejects(uc.execute(pair, () => {}), /Диспетчер не ответил вовремя/);
  assert.equal(commits.length, 0);
});

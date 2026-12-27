import assert from 'node:assert/strict';
import test from 'node:test';
import type { ApprovalSummary } from '@/domain/approval/ApprovalSummary';
import type { ApprovalSummaryRepository } from './ApprovalSummaryRepository';
import { LoadApprovalSummary } from './LoadApprovalSummary';
import { AcceptAndMergeTaskPr } from './AcceptAndMergeTaskPr';

function repository(reply: (taskId: string) => Promise<ApprovalSummary>): {
  repo: ApprovalSummaryRepository;
  calls: string[];
  mergeCalls: Array<{ projectId: string; taskId: string; prNumber?: number; mergeMethod?: string }>;
} {
  const calls: string[] = [];
  const mergeCalls: Array<{ projectId: string; taskId: string; prNumber?: number; mergeMethod?: string }> = [];
  return {
    calls,
    mergeCalls,
    repo: {
      get: (_projectId, taskId) => {
        calls.push(taskId);
        return reply(taskId);
      },
      acceptAndMerge: async (projectId, taskId, options) => {
        mergeCalls.push({ projectId, taskId, prNumber: options?.prNumber, mergeMethod: options?.mergeMethod });
        return {
          task: { id: taskId, projectId, status: 'done' } as never,
          comment: { id: 'c1', taskId, body: 'Принято и смержено' } as never,
          pr: { number: options?.prNumber ?? 12, url: 'https://github.com/acme/app/pull/12', branch: 'feat/x', state: 'merged', mergeable: null },
          mergeSha: 'abc1234',
        };
      },
    },
  };
}

const ready = (summary: string | null): ApprovalSummary => ({
  summary,
  generatedAt: summary ? new Date('2026-11-17T09:00:00Z') : null,
  checklist: [],
  screenshots: [],
  pr: null,
});

test('re-renders and parallel cards share one request and the cached value', async () => {
  const { repo, calls } = repository(async () => ready('Страница врачей готова.'));
  const load = new LoadApprovalSummary(repo);
  const key = { projectId: 'p1', taskId: 't1', revision: '1' };
  assert.equal(load.peek(key), undefined);
  const [a, b] = await Promise.all([load.execute(key), load.execute(key)]);
  assert.equal(a.summary, 'Страница врачей готова.');
  assert.equal(b, a);
  assert.equal(load.peek(key)?.summary, 'Страница врачей готова.');
  await load.execute(key);
  assert.deepEqual(calls, ['t1']);
});

test('a new task revision asks again', async () => {
  const { repo, calls } = repository(async () => ready('x'));
  const load = new LoadApprovalSummary(repo);
  await load.execute({ projectId: 'p1', taskId: 't1', revision: '1' });
  await load.execute({ projectId: 'p1', taskId: 't1', revision: '2' });
  assert.deepEqual(calls, ['t1', 't1']);
});

test('an empty summary expires after a short while, a network error is not cached', async () => {
  let clock = 0;
  let fail = true;
  const { repo, calls } = repository(async () => {
    if (fail) throw new Error('offline');
    return ready(null);
  });
  const load = new LoadApprovalSummary(repo, () => clock);
  const key = { projectId: 'p1', taskId: 't1' };
  await assert.rejects(() => load.execute(key), /offline/);
  assert.equal(load.peek(key), undefined);

  fail = false;
  assert.equal((await load.execute(key)).summary, null);
  clock += 60_000;
  assert.equal(load.peek(key)?.summary, null);
  clock += 2 * 60_000;
  assert.equal(load.peek(key), undefined);
  await load.execute(key);
  assert.equal(calls.length, 3);
});

test('AcceptAndMergeTaskPr calls repository and invalidates cached approval summary', async () => {
  const { repo, mergeCalls } = repository(async () => ready('Готово к слиянию'));
  const load = new LoadApprovalSummary(repo);
  const key = { projectId: 'p1', taskId: 't1', revision: '1' };
  await load.execute(key);
  assert.ok(load.peek(key));

  const acceptAndMerge = new AcceptAndMergeTaskPr(repo, load);
  const res = await acceptAndMerge.execute({ projectId: 'p1', taskId: 't1', prNumber: 12, mergeMethod: 'squash' });
  assert.equal(res.pr.state, 'merged');
  assert.equal(res.mergeSha, 'abc1234');
  assert.deepEqual(mergeCalls, [{ projectId: 'p1', taskId: 't1', prNumber: 12, mergeMethod: 'squash' }]);
  assert.equal(load.peek(key), undefined);
});

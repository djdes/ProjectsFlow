import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { GetApprovalSummary } from '../../application/approval-summary/GetApprovalSummary.js';
import { ApprovalPrMergeConflictError } from '../../domain/approval-summary/errors.js';
import { LlmRateLimitedError } from '../../domain/llm/errors.js';
import { NotTaskApproverError } from '../../domain/task/errors.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { approvalSummaryRouter } from './routes.js';

const NOW = new Date('2026-11-17T09:00:00Z');

async function withServer(
  options: {
    status: string;
    llmError?: Error;
    acceptAndMergeError?: Error;
  },
  run: (base: string, calls: { count: number; mergeCount: number }) => Promise<void>,
): Promise<void> {
  const calls = { count: 0, mergeCount: 0 };
  const get = new GetApprovalSummary({
    projects: { getById: async () => ({ id: 'p1', isInbox: false, ownerId: 'lead', gitRepoUrl: null, appRepoFullName: null }) } as never,
    members: {
      findForProject: async (_p: string, userId: string) =>
        userId === 'lead' ? { projectId: 'p1', userId, role: 'owner', joinedAt: NOW } : null,
    } as never,
    tasks: {
      getById: async () => ({
        id: 't1',
        projectId: 'p1',
        description: 'Сверстать страницу врачей',
        status: options.status,
        assignee: { userId: 'worker', displayName: 'Борис', avatarUrl: null },
      }),
    } as never,
    live: { listSessions: async () => [], listEvents: async () => [] },
    taskCommits: {
      listByTask: async () => [
        {
          taskId: 't1',
          sha: 'abc1234def',
          message: 'feat: страница врачей',
          authorName: 'Борис',
          authorAvatarUrl: null,
          htmlUrl: 'https://github.com/acme/site/commit/abc1234def',
          committedAt: new Date('2026-11-16T10:00:00Z'),
          linkedAt: new Date('2026-11-16T10:00:00Z'),
        },
      ],
    },
    comments: { listByTask: async () => [] },
    summaries: { find: async () => null, save: async () => {} },
    llm: {
      async generate() {
        calls.count++;
        if (options.llmError) throw options.llmError;
        return {
          text: JSON.stringify({
            summary: 'Добавлена страница врачей.',
            checklist: [{ requirement: 'Страница врачей', status: 'met', evidence: 'Коммит abc1234' }],
          }),
          model: 'fake',
          usage: null,
          costUsd: null,
        };
      },
    },
    now: () => NOW,
  });

  const acceptAndMerge = {
    async execute() {
      calls.mergeCount++;
      if (options.acceptAndMergeError) throw options.acceptAndMergeError;
      return {
        task: {
          id: 't1',
          projectId: 'p1',
          description: 'Сверстать страницу врачей',
          status: 'done' as const,
          statusBeforeDone: 'in_progress' as const,
          position: 1024,
          assignee: { userId: 'worker', displayName: 'Борис', avatarUrl: null },
          createdBy: 'lead',
          deadline: null,
          icon: null,
          cover: null,
          coverPosition: 50,
          runMode: 'quick' as const,
          ralphMode: 'none' as const,
          ralphCancelRequestedAt: null,
          ralphCancelRequestedBy: null,
          deletedAt: null,
          deletedBy: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
        comment: {
          id: 'c1',
          taskId: 't1',
          ownerUserId: 'lead',
          body: 'Принято и смержено: [PR #12](https://github.com/acme/site/pull/12)',
          actorKind: 'user' as const,
          agentName: null,
          notifyMode: 'all' as const,
          replyToCommentId: null,
          quotedText: null,
          createdAt: NOW,
          updatedAt: NOW,
        },
        pr: {
          number: 12,
          url: 'https://github.com/acme/site/pull/12',
          branch: 'feat/doctors',
          state: 'merged' as const,
          mergeable: null,
        },
        mergeSha: 'deadbeef',
      };
    },
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-user']) req.user = { id: req.headers['x-test-user'] } as never;
    next();
  });
  app.use('/api/projects', approvalSummaryRouter({ get, acceptAndMerge }));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects`;
  try {
    await run(base, calls);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

test('GET approval-summary returns summary with checklist for a reader and hides the task from outsiders', async () => {
  await withServer({ status: 'pending_approval' }, async (base, calls) => {
    const ok = await fetch(`${base}/p1/tasks/t1/approval-summary`, { headers: { 'x-test-user': 'lead' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), {
      summary: 'Добавлена страница врачей.',
      generatedAt: '2026-11-17T09:00:00.000Z',
      checklist: [{ requirement: 'Страница врачей', status: 'met', evidence: 'Коммит abc1234' }],
      screenshots: [],
      pr: null,
    });

    const outsider = await fetch(`${base}/p1/tasks/t1/approval-summary`, { headers: { 'x-test-user': 'stranger' } });
    assert.equal(outsider.status, 404);
    const anonymous = await fetch(`${base}/p1/tasks/t1/approval-summary`);
    assert.equal(anonymous.status, 401);
    assert.equal(calls.count, 1);
  });
});

test('GET approval-summary answers 200 with null when the task is not pending or the subscription is out', async () => {
  await withServer({ status: 'in_progress' }, async (base, calls) => {
    const res = await fetch(`${base}/p1/tasks/t1/approval-summary`, { headers: { 'x-test-user': 'lead' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      summary: null,
      generatedAt: null,
      checklist: [],
      screenshots: [],
      pr: null,
    });
    assert.equal(calls.count, 0);
  });
  await withServer({ status: 'pending_approval', llmError: new LlmRateLimitedError(null) }, async (base) => {
    const res = await fetch(`${base}/p1/tasks/t1/approval-summary`, { headers: { 'x-test-user': 'lead' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      summary: null,
      generatedAt: null,
      checklist: [],
      screenshots: [],
      pr: null,
    });
  });
});

test('POST approval/accept-and-merge returns 200 on success, 403 for non-approver and 409 on conflict', async () => {
  await withServer({ status: 'pending_approval' }, async (base, calls) => {
    const res = await fetch(`${base}/p1/tasks/t1/approval/accept-and-merge`, {
      method: 'POST',
      headers: { 'x-test-user': 'lead', 'content-type': 'application/json' },
      body: JSON.stringify({ mergeMethod: 'squash' }),
    });
    assert.equal(res.status, 200);
    const json = (await res.json()) as { task: { status: string }; pr: { number: number; state: string }; mergeSha: string };
    assert.equal(json.task.status, 'done');
    assert.equal(json.pr.number, 12);
    assert.equal(json.pr.state, 'merged');
    assert.equal(json.mergeSha, 'deadbeef');
    assert.equal(calls.mergeCount, 1);
  });

  await withServer({ status: 'pending_approval', acceptAndMergeError: new NotTaskApproverError() }, async (base) => {
    const res = await fetch(`${base}/p1/tasks/t1/approval/accept-and-merge`, {
      method: 'POST',
      headers: { 'x-test-user': 'worker', 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 403);
  });

  await withServer(
    { status: 'pending_approval', acceptAndMergeError: new ApprovalPrMergeConflictError(12, 'конфликт слияния') },
    async (base) => {
      const res = await fetch(`${base}/p1/tasks/t1/approval/accept-and-merge`, {
        method: 'POST',
        headers: { 'x-test-user': 'lead', 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 409);
      const json = (await res.json()) as { error: string; message: string };
      assert.equal(json.error, 'approval_pr_merge_conflict');
      assert.match(json.message, /PR #12/);
    },
  );
});

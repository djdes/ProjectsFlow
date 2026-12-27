import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AcceptAndMergeTaskPr } from './AcceptAndMergeTaskPr.js';
import {
  ApprovalPrAlreadyClosedError,
  ApprovalPrMergeConflictError,
  ApprovalPrNotFoundError,
} from '../../domain/approval-summary/errors.js';
import { GithubApiError, GithubNotConnectedError } from '../../domain/github/errors.js';
import { NotTaskApproverError, TaskNotPendingApprovalError } from '../../domain/task/errors.js';
import type { GithubPullRequest, MergePullRequestInput } from '../github/GithubApiClient.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';

const NOW = new Date('2026-11-17T10:00:00Z');

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'p1',
    description: 'Добавить чек-лист приёмки',
    status: 'pending_approval',
    statusBeforeDone: 'in_progress',
    position: 1024,
    assignee: { userId: 'worker', displayName: 'Борис', avatarUrl: null },
    createdBy: 'lead',
    deadline: null,
    icon: null,
    cover: null,
    coverPosition: 50,
    runMode: 'quick',
    ralphMode: 'none',
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    deletedAt: null,
    deletedBy: null,
    originWorkspaceId: 'ws1',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function harness(options: {
  taskStatus?: Task['status'];
  canApprove?: boolean;
  hasToken?: boolean;
  pr?: GithubPullRequest | null;
  mergeError?: Error;
  cachedPrNumber?: number | null;
} = {}) {
  let currentTask = makeTask({ status: options.taskStatus ?? 'pending_approval' });
  const mergeCalls: MergePullRequestInput[] = [];
  const moveCalls: Array<{ targetStatus: string; requirePendingApproval?: boolean }> = [];
  const commentCalls: string[] = [];

  const defaultPr: GithubPullRequest = {
    number: 88,
    htmlUrl: 'https://github.com/acme/app/pull/88',
    state: 'open',
    mergeable: true,
    mergeableState: 'clean',
    headRef: 'feat/enhanced-approval',
    headSha: 'deadbeef1234',
    title: 'Enhanced approval screen',
  };

  const pr = options.pr === undefined ? defaultPr : options.pr;

  const useCase = new AcceptAndMergeTaskPr({
    projects: {
      getById: async (id: string) =>
        id === 'p1'
          ? {
              id: 'p1',
              workspaceId: 'ws1',
              ownerId: 'lead',
              name: 'App',
              isInbox: false,
              gitRepoUrl: 'https://github.com/acme/app',
              appRepoFullName: null,
              dispatcherUserId: null,
            }
          : null,
    } as never,
    members: {
      findForProject: async (_projectId: string, userId: string) =>
        ['lead', 'worker'].includes(userId)
          ? { projectId: 'p1', userId, role: userId === 'lead' ? 'owner' : 'editor', joinedAt: NOW }
          : null,
    } as never,
    tasks: {
      getById: async (id: string) => (id === 't1' ? currentTask : null),
    } as never,
    approval: {
      canApprove: async (_project, actorUserId) =>
        options.canApprove !== undefined ? options.canApprove : actorUserId === 'lead',
    },
    summaries: {
      find: async () =>
        options.cachedPrNumber === null
          ? null
          : {
              taskId: 't1',
              inputHash: 'h',
              summary: 'Готово',
              checklist: [],
              screenshots: [],
              pr: {
                number: options.cachedPrNumber ?? 88,
                url: `https://github.com/acme/app/pull/${options.cachedPrNumber ?? 88}`,
                branch: 'feat/enhanced-approval',
                state: 'open',
                mergeable: true,
              },
              generatedAt: NOW,
            },
    },
    comments: { listByTask: async () => [] },
    taskCommits: { listByTask: async () => [] },
    tokens: {
      getWithTokenByUserId: async () =>
        options.hasToken === false
          ? null
          : {
              userId: 'lead',
              githubLogin: 'lead-gh',
              githubUserId: '1',
              scopes: ['repo'],
              connectedAt: NOW,
              accessToken: 'gho_token',
            },
    } as never,
    delegations: { listEnabledForProject: async () => [], logAccess: async () => {} } as never,
    users: { getManyByIds: async () => [] } as never,
    githubApi: {
      getPullRequest: async () => pr,
      listPullRequestsForCommit: async () => [],
      mergePullRequest: async (_token, input) => {
        mergeCalls.push(input);
        if (options.mergeError) throw options.mergeError;
        return { merged: true, sha: '998877665544', message: 'Pull Request successfully merged' };
      },
    },
    moveTask: {
      execute: async (cmd) => {
        moveCalls.push({ targetStatus: cmd.targetStatus, requirePendingApproval: cmd.requirePendingApproval });
        currentTask = { ...currentTask, status: cmd.targetStatus };
        return currentTask;
      },
    },
    createComment: {
      execute: async (cmd): Promise<TaskComment> => {
        commentCalls.push(cmd.body);
        return {
          id: 'cmt-1',
          taskId: cmd.taskId,
          ownerUserId: cmd.ownerUserId,
          body: cmd.body,
          actorKind: 'user',
          agentName: null,
          notifyMode: 'all',
          replyToCommentId: null,
          quotedText: null,
          createdAt: NOW,
          updatedAt: NOW,
        };
      },
    },
  });

  return {
    useCase,
    getTask: () => currentTask,
    mergeCalls,
    moveCalls,
    commentCalls,
  };
}

test('authorized approver merges PR, moves task to done and posts confirmation comment', async () => {
  const h = harness();
  const result = await h.useCase.execute({
    projectId: 'p1',
    taskId: 't1',
    actorUserId: 'lead',
  });

  assert.equal(result.task.status, 'done');
  assert.equal(result.pr.state, 'merged');
  assert.equal(result.pr.number, 88);
  assert.equal(result.mergeSha, '998877665544');
  assert.equal(h.mergeCalls.length, 1);
  assert.equal(h.mergeCalls[0]!.mergeMethod, 'squash');
  assert.equal(h.mergeCalls[0]!.pullNumber, 88);
  assert.deepEqual(h.moveCalls, [{ targetStatus: 'done', requirePendingApproval: true }]);
  assert.equal(h.commentCalls.length, 1);
  assert.match(h.commentCalls[0]!, /Принято и смержено: \[PR #88\]\(https:\/\/github\.com\/acme\/app\/pull\/88\) \(9988776\)/);
});

test('merge conflict or failing checks leave task in pending_approval with clear error', async () => {
  const conflicted = harness({
    pr: {
      number: 88,
      htmlUrl: 'https://github.com/acme/app/pull/88',
      state: 'open',
      mergeable: false,
      mergeableState: 'dirty',
      headRef: 'feat/enhanced-approval',
      headSha: 'deadbeef',
      title: 'Conflicted PR',
    },
  });

  await assert.rejects(
    () => conflicted.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    (err: unknown) => {
      assert.ok(err instanceof ApprovalPrMergeConflictError);
      assert.match(err.message, /конфликты слияния/i);
      return true;
    },
  );
  assert.equal(conflicted.getTask().status, 'pending_approval');
  assert.equal(conflicted.mergeCalls.length, 0);
  assert.equal(conflicted.moveCalls.length, 0);
  assert.equal(conflicted.commentCalls.length, 0);

  const githubRejected = harness({
    mergeError: new GithubApiError(405, 'Pull Request is not mergeable'),
  });
  await assert.rejects(
    () => githubRejected.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    ApprovalPrMergeConflictError,
  );
  assert.equal(githubRejected.getTask().status, 'pending_approval');
  assert.equal(githubRejected.moveCalls.length, 0);
  assert.equal(githubRejected.commentCalls.length, 0);
});

test('non-approver is rejected with NotTaskApproverError before touching GitHub', async () => {
  const h = harness({ canApprove: false });
  await assert.rejects(
    () => h.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'worker' }),
    NotTaskApproverError,
  );
  assert.equal(h.getTask().status, 'pending_approval');
  assert.equal(h.mergeCalls.length, 0);
  assert.equal(h.moveCalls.length, 0);
});

test('validates pending_approval state, token, PR existence and closed PR state', async () => {
  const notPending = harness({ taskStatus: 'in_progress' });
  await assert.rejects(
    () => notPending.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    TaskNotPendingApprovalError,
  );

  const noToken = harness({ hasToken: false });
  await assert.rejects(
    () => noToken.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    GithubNotConnectedError,
  );

  const noPr = harness({ cachedPrNumber: null });
  await assert.rejects(
    () => noPr.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    ApprovalPrNotFoundError,
  );

  const closedPr = harness({
    pr: {
      number: 88,
      htmlUrl: 'https://github.com/acme/app/pull/88',
      state: 'closed',
      mergeable: false,
      mergeableState: 'unknown',
      headRef: 'feat/enhanced-approval',
      headSha: 'deadbeef',
      title: 'Closed PR',
    },
  });
  await assert.rejects(
    () => closedPr.useCase.execute({ projectId: 'p1', taskId: 't1', actorUserId: 'lead' }),
    ApprovalPrAlreadyClosedError,
  );
});

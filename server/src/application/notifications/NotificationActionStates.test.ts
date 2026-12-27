import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Notification, NotificationPayload } from '../../domain/notifications/Notification.js';
import { NotificationActionStates } from './NotificationActionStates.js';

const NOW = new Date('2026-10-16T10:00:00Z');

function notice(id: string, payload: Record<string, unknown>): Notification {
  return { id, userId: 'owner', payload: payload as NotificationPayload, readAt: null, createdAt: NOW };
}

function make(opts: {
  open?: Notification[];
  requests?: Record<string, { status: 'pending' | 'accepted' | 'declined'; projectId: string; requesterUserId: string }>;
  invites?: Record<string, { acceptedAt: Date | null; expiresAt: Date }>;
  access?: string[];
}) {
  const marked: string[] = [];
  const states = new NotificationActionStates({
    repo: {
      listByUser: async () => opts.open ?? [],
      markRead: async (id) => { marked.push(id); return true; },
    },
    joinRequests: { getById: async (id) => opts.requests?.[id] ?? null },
    projectInvites: { getById: async (id) => opts.invites?.[id] ?? null },
    workspaceInvites: { getById: async (id) => opts.invites?.[id] ?? null },
    hasProjectAccess: async (projectId, userId) => (opts.access ?? []).includes(`${projectId}:${userId}`),
    isWorkspaceMember: async (workspaceId, userId) => (opts.access ?? []).includes(`${workspaceId}:${userId}`),
    now: () => NOW,
  });
  return { states, marked };
}

test('запрос доступа к удалённому проекту — «неактуально», кнопки не будет', async () => {
  // 16.10.2026: «Принять» на запросе Дениса к удалённому Magday Manager отвечало not_found.
  const { states } = make({});
  assert.equal(await states.stateOf(notice('n1', { type: 'join_request', joinRequestId: 'gone' })), 'expired');
});

test('доступ уже выдан — запрос и приглашение считаются принятыми', async () => {
  const { states } = make({
    requests: { jr: { status: 'pending', projectId: 'p1', requesterUserId: 'denis' } },
    invites: { inv: { acceptedAt: null, expiresAt: new Date('2026-11-01') } },
    access: ['p1:denis', 'ws1:owner'],
  });
  assert.equal(await states.stateOf(notice('n1', { type: 'join_request', joinRequestId: 'jr' })), 'accepted');
  assert.equal(
    await states.stateOf(notice('n2', { type: 'workspace_invite', inviteId: 'inv', workspaceId: 'ws1' })),
    'accepted',
  );
});

test('уборка гасит только то, на что отвечать уже не нужно', async () => {
  const open = [
    notice('stale', { type: 'join_request', joinRequestId: 'resolved' }),
    notice('live', { type: 'project_invite', inviteId: 'inv', projectId: 'p2' }),
    notice('expired', { type: 'project_invite', inviteId: 'old', projectId: 'p2' }),
  ];
  const { states, marked } = make({
    open,
    requests: { resolved: { status: 'declined', projectId: 'p1', requesterUserId: 'denis' } },
    invites: {
      inv: { acceptedAt: null, expiresAt: new Date('2026-11-01') },
      old: { acceptedAt: null, expiresAt: new Date('2026-10-01') },
    },
  });
  const resolved = await states.reconcile('owner', 'ws1');
  assert.deepEqual(marked, ['stale', 'expired']);
  const listed = await states.attach(open, resolved);
  assert.deepEqual(listed.map((n) => n.actionState), ['declined', 'pending', 'expired']);
});

test('reconcile + attach batches entity lookups and does not re-evaluate resolved states', async () => {
  const open = [
    notice('n1', { type: 'join_request', joinRequestId: 'jr1' }),
    notice('n2', { type: 'project_invite', inviteId: 'pi1', projectId: 'p1' }),
    notice('n3', { type: 'project_invite', inviteId: 'pi2', projectId: 'p1' }),
  ];
  let jrBatchCalls = 0;
  let piBatchCalls = 0;
  let accessCalls = 0;
  const states = new NotificationActionStates({
    repo: { listByUser: async () => open, markRead: async () => true },
    joinRequests: {
      getById: async () => { throw new Error('expected batch getByIds'); },
      getByIds: async (ids) => {
        jrBatchCalls += 1;
        assert.deepEqual(ids, ['jr1']);
        return new Map([['jr1', { status: 'declined', projectId: 'p1', requesterUserId: 'u2' }]]);
      },
    },
    projectInvites: {
      getById: async () => { throw new Error('expected batch getByIds'); },
      getByIds: async (ids) => {
        piBatchCalls += 1;
        assert.deepEqual(ids, ['pi1', 'pi2']);
        return new Map([
          ['pi1', { acceptedAt: null, expiresAt: new Date('2026-11-01') }],
          ['pi2', { acceptedAt: null, expiresAt: new Date('2026-10-01') }],
        ]);
      },
    },
    workspaceInvites: { getById: async () => null },
    hasProjectAccess: async () => {
      accessCalls += 1;
      return false;
    },
    isWorkspaceMember: async () => false,
    now: () => NOW,
  });

  const precomputed = await states.reconcile('owner', 'ws1');
  const attached = await states.attach(open, precomputed);
  assert.deepEqual(attached.map((n) => n.actionState), ['declined', 'pending', 'expired']);
  assert.equal(jrBatchCalls, 1);
  assert.equal(piBatchCalls, 1);
  assert.equal(accessCalls, 1);
});

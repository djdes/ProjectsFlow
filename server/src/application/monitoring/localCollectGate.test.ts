import assert from 'node:assert/strict';
import { test } from 'node:test';
import { platformDispatcherTrust } from '../project/platformDispatcherTrust.js';
import { localCollectGate } from './localCollectGate.js';

const owners: Record<string, string> = { ours: 'admin', team: 'member', outsiders: 'stranger' };

const trust = platformDispatcherTrust({
  users: {
    getById: async (id: string) => ({ id, isAdmin: id === 'admin' }),
    listAdmins: async () => [{ id: 'admin' }],
  },
  // `member` works in a workspace the admin created; `stranger` only in their own.
  workspaces: { listForUser: async (id: string) => [{ ownerUserId: id === 'member' ? 'admin' : id }] },
} as unknown as Parameters<typeof platformDispatcherTrust>[0]);

const gate = () =>
  localCollectGate({
    projects: {
      getById: async (id: string) => (owners[id] ? { id, ownerId: owners[id] } : null),
    } as unknown as Parameters<typeof localCollectGate>[0]['projects'],
    mayUsePlatformDispatcher: trust,
  });

test('the host is collected for admins and their teammates, not for others', async (t) => {
  const warn = t.mock.method(console, 'warn', () => undefined);
  const mayCollect = gate();
  assert.equal(await mayCollect({ id: 's1', projectId: 'ours' }), true);
  assert.equal(await mayCollect({ id: 's2', projectId: 'team' }), true);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(await mayCollect({ id: 's3', projectId: 'outsiders' }), false);
  assert.equal(await mayCollect({ id: 's4', projectId: 'gone' }), false);
  assert.equal(warn.mock.callCount(), 2);
  assert.deepEqual(warn.mock.calls[0]!.arguments[1], { serverId: 's3', projectId: 'outsiders' });
  // The next ticks stay quiet.
  assert.equal(await mayCollect({ id: 's3', projectId: 'outsiders' }), false);
  assert.equal(warn.mock.callCount(), 2);
});

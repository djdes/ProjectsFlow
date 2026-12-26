import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configureAdminBypass } from './projectAccess.js';
import { ListDispatcherCandidates } from './ListDispatcherCandidates.js';
import { platformDispatcherTrust } from './platformDispatcherTrust.js';
import { DispatcherCandidateInvalidError, SetProjectDispatcher } from './SetProjectDispatcher.js';

configureAdminBypass(async (userId) => userId === 'admin');

const users = {
  async getById(id: string) {
    return { id, isAdmin: id === 'admin', displayName: id, email: `${id}@test` };
  },
  async listAdmins() {
    return [{ id: 'admin', isAdmin: true, displayName: 'admin', email: 'admin@test' }];
  },
};
// team-member belongs to a workspace the admin created; stranger only to their own one, even
// though they added the admin to it.
const workspaces = {
  async listForUser(userId: string) {
    return userId === 'team-member'
      ? [{ id: 'own', ownerUserId: 'team-member' }, { id: 'company', ownerUserId: 'admin' }]
      : [{ id: 'own', ownerUserId: userId }];
  },
};

const trust = platformDispatcherTrust({ users, workspaces } as unknown as Parameters<typeof platformDispatcherTrust>[0]);

test('only admins and members of admin-created workspaces qualify', async () => {
  assert.equal(await trust('admin'), true);
  assert.equal(await trust('team-member'), true);
  assert.equal(await trust('stranger'), false);
  const everyone = platformDispatcherTrust({ users, workspaces, trustEveryone: true } as unknown as Parameters<typeof platformDispatcherTrust>[0]);
  assert.equal(await everyone('stranger'), true);
});

function deps(current: string | null = null) {
  const project = { id: 'p', ownerId: 'stranger', dispatcherUserId: current };
  const updates: unknown[] = [];
  return {
    updates,
    value: {
      projects: {
        async getById() {
          return project;
        },
        async update(_id: string, patch: unknown) {
          updates.push(patch);
          return { ...project, ...(patch as object) };
        },
      },
      members: {
        async findForProject(_projectId: string, userId: string) {
          return userId === 'stranger' || userId === 'team-member' ? { userId, role: 'owner' } : null;
        },
        async listByProject() {
          return [{ userId: 'stranger', role: 'owner', guest: false, user: { displayName: 'S', email: 's@test', isAdmin: false } }];
        },
      },
      agentTokens: {
        async countActiveByUser() {
          return 1;
        },
      },
      users,
      mayUsePlatformDispatcher: trust,
    } as unknown as ConstructorParameters<typeof SetProjectDispatcher>[0],
  };
}

test('an outsider cannot route their project to the platform dispatcher', async () => {
  const stranger = deps();
  await assert.rejects(
    new SetProjectDispatcher(stranger.value).execute('p', 'stranger', 'admin'),
    (e) => e instanceof DispatcherCandidateInvalidError && e.reason === 'admin_not_allowed',
  );
  assert.equal(stranger.updates.length, 0);

  const member = deps();
  await new SetProjectDispatcher(member.value).execute('p', 'team-member', 'admin');
  assert.deepEqual(member.updates, [{ dispatcherUserId: 'admin' }]);

  // An assignment that already exists can be saved again and removed.
  const kept = deps('admin');
  await new SetProjectDispatcher(kept.value).execute('p', 'stranger', 'admin');
  await new SetProjectDispatcher(kept.value).execute('p', 'stranger', null);
  assert.equal(kept.updates.length, 2);
});

test('admins are not offered as candidates to outsiders', async () => {
  const hidden = await new ListDispatcherCandidates(deps().value).execute('p', 'stranger');
  assert.deepEqual(hidden.map((c) => c.userId), ['stranger']);
  const current = await new ListDispatcherCandidates(deps('admin').value).execute('p', 'stranger');
  assert.deepEqual(current.map((c) => c.userId), ['stranger', 'admin']);
});

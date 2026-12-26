import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ManageServers } from './ManageServers.js';
import { configureAdminBypass } from '../project/projectAccess.js';
import { LocalServerAdminOnlyError, ServerNameInvalidError } from '../../domain/monitoring/errors.js';

configureAdminBypass(async (userId) => userId === 'admin');

function make(kind: 'local' | 'remote' = 'local') {
  const created: unknown[] = [];
  const collected: unknown[] = [];
  const server = { id: 's1', projectId: 'p1', name: 'x', kind };
  const manage = new ManageServers({
    projects: { getById: async () => ({ id: 'p1', ownerId: 'owner' }) },
    members: {
      findForProject: async (_p: string, userId: string) =>
        userId === 'owner' ? { projectId: 'p1', userId, role: 'owner' } : null,
    },
    servers: {
      getLocalForProject: async () => null,
      getById: async () => server,
      create: async (input: unknown) => {
        created.push(input);
        return server;
      },
      update: async () => server,
    },
    idGen: () => 'id',
    collectLocal: {
      collect: async (s: unknown) => {
        collected.push(s);
        return {};
      },
    },
    rateLimiter: { hit: () => true },
  } as unknown as ConstructorParameters<typeof ManageServers>[0]);
  return { manage, created, collected };
}

test('a project owner cannot create a local (platform host) server', async () => {
  const { manage, created } = make();
  await assert.rejects(manage.create('p1', 'owner', { name: 'x', kind: 'local' }), LocalServerAdminOnlyError);
  assert.equal(created.length, 0);
});

test('a project owner cannot update or collect an existing local server', async () => {
  const { manage, collected } = make();
  await assert.rejects(manage.update('p1', 's1', 'owner', { name: 'x', kind: 'local' }), LocalServerAdminOnlyError);
  await assert.rejects(manage.triggerLocalCollect('p1', 's1', 'owner'), LocalServerAdminOnlyError);
  assert.equal(collected.length, 0);
});

test('a platform admin can create and collect a local server', async () => {
  const { manage, created, collected } = make();
  await manage.create('p1', 'admin', {
    name: 'host',
    kind: 'local',
    nginxAccessLogPath: '/var/log/nginx/access.log',
  });
  await manage.triggerLocalCollect('p1', 's1', 'admin');
  assert.equal(created.length, 1);
  assert.equal(collected.length, 1);
});

test('log paths must point at log files, for any server kind', async () => {
  const { manage } = make('remote');
  for (const path of ['/var/www/app/.env', '/var/www/app/data.db', '/var/log/x.log.bak']) {
    await assert.rejects(
      manage.create('p1', 'owner', { name: 'x', kind: 'remote', nginxAccessLogPath: path }),
      ServerNameInvalidError,
    );
  }
});

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { InMemoryRateLimiter } from '../../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { requireAiGateway } from '../../presentation/middleware/requireAiGateway.js';
import { aiGatewayAccess } from './aiGatewayAccess.js';

const dispatchers: Record<string, string> = { team: 'teammate', solo: 'stranger' };

const access = aiGatewayAccess({
  users: {
    async getById(id: string) {
      return { id, isAdmin: id === 'admin' };
    },
  },
  projects: {
    async getById(id: string) {
      return dispatchers[id] ? { id, dispatcherUserId: dispatchers[id] } : null;
    },
  },
  isTeammate: async (userId: string) => userId === 'teammate',
  extraUserIds: new Set(['service']),
} as unknown as Parameters<typeof aiGatewayAccess>[0]);

test('the shared subscription is open to admins, listed accounts and trusted dispatchers', async () => {
  assert.equal(await access('admin'), true);
  assert.equal(await access('service'), true);
  assert.equal(await access('teammate', 'team'), true);
  assert.equal(await access('teammate'), false, 'no project named');
  assert.equal(await access('teammate', 'solo'), false, 'not the dispatcher');
  assert.equal(await access('stranger', 'solo'), false, 'own project, not a teammate');
  assert.equal(await access('stranger'), false);
});

test('the guard refuses outsiders and limits requests per account', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: req.get('x-user') ?? '' } as express.Request['user'];
    next();
  });
  const spend = { access, rateLimiter: new InMemoryRateLimiter() };
  app.post('/llm', requireAiGateway(spend, { bucket: 'test', perMinute: 2 }, true), (_req, res) => {
    res.json({ ok: true });
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const call = (user: string) =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/llm`, { method: 'POST', headers: { 'x-user': user } });
  try {
    const refused = await call('stranger');
    assert.equal(refused.status, 403);
    assert.equal(((await refused.json()) as { error: { type: string } }).error.type, 'ai_gateway_forbidden');
    assert.equal((await call('admin')).status, 200);
    assert.equal((await call('admin')).status, 200);
    const limited = await call('admin');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '60');
    assert.equal((await call('service')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

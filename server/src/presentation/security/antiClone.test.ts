import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { AntiCloneGuard } from '../../application/security/AntiCloneGuard.js';
import { HumanCheckDelivery } from '../../application/security/HumanCheckDelivery.js';
import type { SecurityEvent } from '../../application/security/SecurityLog.js';
import { InMemoryRateLimiter } from '../../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { antiCloneGuard, securityCheckRouter, type AntiCloneDeps } from './antiClone.js';

const HEADLESS = 'Mozilla/5.0 HeadlessChrome/141.0';
const BROWSER = 'Mozilla/5.0 Chrome/141.0';

function setup(opts: { mailFails?: boolean; noAddress?: boolean; mode?: 'enforce' | 'observe' } = {}) {
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const events: SecurityEvent[] = [];
  const users = {
    getById: async (id: string) => ({ id, email: id === 'boss' || !opts.noAddress ? `${id}@example.com` : '' }),
    getTelegramLink: async () => null,
    listAdmins: async () => [{ id: 'boss', email: 'boss@example.com' }],
  } as never;
  const email = {
    send: async (message: { to: string; subject: string; text: string }) => {
      if (opts.mailFails && message.to !== 'boss@example.com') throw new Error('smtp down');
      sent.push(message);
    },
  };
  const deps: AntiCloneDeps = {
    mode: opts.mode ?? 'enforce',
    allowUserIds: new Set(['robot']),
    guard: new AntiCloneGuard(),
    delivery: new HumanCheckDelivery({ users, email, telegram: null }),
    log: { record: (event) => events.push(event) },
    rateLimiter: new InMemoryRateLimiter(),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const id = String(req.headers['x-test-user'] ?? '');
    if (id) {
      req.user = { id, isAdmin: req.headers['x-test-admin'] === '1' } as never;
      // A token client (API key, MCP, worker) is signed in without a cookie session.
      if (!req.headers.authorization) req.sessionId = 's-' + id;
    }
    next();
  });
  app.use('/api', antiCloneGuard(deps));
  app.use('/api/security', securityCheckRouter(deps));
  app.all(/^\/api\/.*/, (_req, res) => {
    res.json({ ok: true });
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (path: string, headers: Record<string, string> = {}, body?: unknown) => {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'user-agent': BROWSER, 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { call, sent, events, close: () => server.close() };
}

const person = { 'x-test-user': 'u1' };
const headless = { ...person, 'user-agent': HEADLESS };

test('challenge, code by e-mail, wrong code, right code, then the request passes', async () => {
  const app = setup();
  try {
    const blocked = await app.call('/api/projects/p/tasks', headless);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body['code'], 'human_check_required');
    assert.equal(blocked.body['hint'], 'u***@example.com');
    // The person's own session check and signing out keep working.
    assert.equal((await app.call('/api/auth/me', headless)).status, 200);
    assert.equal((await app.call('/api/auth/logout', headless, {})).status, 200);
    assert.deepEqual((await app.call('/api/security/check', headless)).body, { required: true, channel: 'email', hint: 'u***@example.com' });

    const send = await app.call('/api/security/check/send', headless, {});
    assert.equal(send.body['required'], true);
    const code = /\b(\d{6})\b/.exec(app.sent.find((m) => m.to === 'u1@example.com')!.text)![1]!;
    assert.equal((await app.call('/api/security/check/send', headless, {})).status, 429);

    const wrong = await app.call('/api/security/check/verify', headless, { code: code === '000000' ? '111111' : '000000' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body['error'], 'code_invalid');
    assert.equal((await app.call('/api/security/check/verify', headless, { code })).status, 200);

    assert.equal((await app.call('/api/projects/p/tasks', person)).status, 200);
    assert.deepEqual(app.events.map((e) => e.event), ['challenge', 'verified']);
    assert.equal(app.events.some((e) => JSON.stringify(e).includes(code)), false);
    assert.equal(app.sent.some((m) => m.to === 'boss@example.com'), true);
  } finally {
    app.close();
  }
});

test('token clients, admins, allow-listed accounts and visitors are never challenged', async () => {
  const app = setup();
  try {
    const token = { ...headless, authorization: 'Bearer pfat_token' };
    for (const headers of [token, { ...headless, 'x-test-admin': '1' }, { 'x-test-user': 'robot', 'user-agent': HEADLESS }, { 'user-agent': HEADLESS }]) {
      assert.equal((await app.call('/api/projects/p/tasks', headers)).status, 200);
    }
    assert.equal(app.events.length, 0);
  } finally {
    app.close();
  }
});

test('when the code cannot be delivered the person is not locked out', async () => {
  const noAddress = setup({ noAddress: true });
  try {
    assert.equal((await noAddress.call('/api/projects/p/tasks', headless)).status, 200);
    assert.equal(noAddress.events.at(-1)?.event, 'undeliverable');
  } finally {
    noAddress.close();
  }
  const mailDown = setup({ mailFails: true });
  try {
    assert.equal((await mailDown.call('/api/projects/p/tasks', headless)).status, 403);
    assert.deepEqual((await mailDown.call('/api/security/check/send', headless, {})).body, { required: false });
    assert.equal((await mailDown.call('/api/projects/p/tasks', headless)).status, 200);
  } finally {
    mailDown.close();
  }
});

test('the hidden link asks for the code; observe mode only records', async () => {
  const app = setup();
  try {
    assert.equal((await app.call('/api/security/full-export', person)).status, 404);
    assert.equal((await app.call('/api/projects/p/tasks', person)).status, 403);
  } finally {
    app.close();
  }
  const observe = setup({ mode: 'observe' });
  try {
    assert.equal((await observe.call('/api/projects/p/tasks', headless)).status, 200);
    assert.equal(observe.events.at(-1)?.event, 'challenge');
    assert.equal(observe.sent.length, 0);
  } finally {
    observe.close();
  }
});

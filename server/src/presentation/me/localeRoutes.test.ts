import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { meLocaleRouter } from './localeRoutes.js';
import { authRouter } from '../auth/routes.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { toUser } from '../../infrastructure/repositories/DrizzleUserRepository.js';
import type { UserRepository } from '../../application/user/UserRepository.js';
import type { User } from '../../domain/user/User.js';

const row = (locale: string | null) => ({
  id: 'u1', email: 'u1@example.test', displayName: 'Юзер', avatarUrl: null, isAdmin: false,
  createdAt: new Date('2026-12-01T00:00:00Z'), locale,
});

test('users.locale maps to User.locale; NULL and unknown codes come back as null', () => {
  assert.equal(toUser(row(null) as never).locale, null);
  assert.equal(toUser(row('xx') as never).locale, null);
  assert.equal(toUser(row('en') as never).locale, 'en');
});

test('PUT /api/me/locale: saves valid code for the session user, rejects invalid, requires auth', async () => {
  const saved: Array<[string, string]> = [];
  const users = { setLocale: async (id: string, locale: string) => { saved.push([id, locale]); } } as unknown as UserRepository;
  let authenticated = true;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (authenticated) req.user = { id: 'u1', locale: null } as unknown as User;
    next();
  });
  app.use('/api/me/locale', meLocaleRouter({ users }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/me/locale`;
  const put = (body: unknown) => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    authenticated = false;
    assert.equal((await put({ locale: 'en' })).status, 401);
    assert.equal(saved.length, 0);
    authenticated = true;

    const ok = await put({ locale: 'en' });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { locale: 'en' });
    assert.deepEqual(saved, [['u1', 'en']]);

    // id в теле игнорируется: писать можно только в свою запись.
    assert.equal((await put({ locale: 'de', userId: 'other' })).status, 200);
    assert.deepEqual(saved[saved.length - 1], ['u1', 'de']);

    for (const body of [{ locale: 'xx' }, { locale: 'EN' }, { locale: null }, { locale: 'zh' }, {}]) {
      assert.equal((await put(body)).status, 400, JSON.stringify(body));
    }
    assert.equal(saved.length, 2);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('GET /api/auth/me returns locale in user, null when never chosen', async () => {
  const app = express();
  let current: User = toUser(row(null) as never);
  app.use((req, _res, next) => { req.user = current; next(); });
  // Остальные зависимости authRouter нужны только для своих эндпоинтов.
  app.use('/api/auth', authRouter({} as never));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth/me`;
  try {
    assert.equal((await (await fetch(url)).json()).user.locale, null);
    current = toUser(row('be') as never);
    assert.equal((await (await fetch(url)).json()).user.locale, 'be');
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});

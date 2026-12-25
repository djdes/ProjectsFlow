import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';

// config reads NODE_ENV once, so it is set before the module is loaded.
process.env['NODE_ENV'] = 'production';

test('the host-bound cookie is written in production and wins over a planted plain one', async () => {
  const { readSessionCookie, setSessionCookie } = await import('./sessionCookie.js');
  const set: Array<[string, string, Record<string, unknown>]> = [];
  const cleared: string[] = [];
  const res = {
    cookie: (name: string, value: string, opts: Record<string, unknown>) => { set.push([name, value, opts]); },
    clearCookie: (name: string) => { cleared.push(name); },
  } as unknown as Response;

  setSessionCookie(res, 's1');
  assert.equal(set[0]?.[0], '__Host-pf_session');
  assert.equal(set[0]?.[2]['secure'], true);
  assert.equal(set[0]?.[2]['path'], '/');
  assert.equal(set[0]?.[2]['domain'], undefined);
  assert.deepEqual(cleared, ['pf_session']);

  const req = (cookies: Record<string, string>) => ({ cookies }) as unknown as Request;
  assert.equal(readSessionCookie(req({ pf_session: 'planted', '__Host-pf_session': 'real' })), 'real');
  assert.equal(readSessionCookie(req({ pf_session: 'older' })), 'older');
  assert.equal(readSessionCookie(req({})), undefined);
});

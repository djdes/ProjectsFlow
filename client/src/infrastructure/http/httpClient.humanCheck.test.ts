import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { httpClient } = await import('./httpClient');
const { READ_REFRESHED_EVENT } = await import('@/lib/readRefreshed');

const CHECK = { error: 'human_check_required', channel: 'email', hint: 'a***@example.com' };

// Reads a kept list, lets it go stale, then answers 403 with `refusal` while a screen re-reads
// on every refresh announcement, as useReadRefreshed does.
async function refusedRead(t: import('node:test').TestContext, path: string, refusal: object) {
  const realNow = Date.now;
  let offset = 0;
  t.mock.method(Date, 'now', () => realNow() + offset);
  let blocked = false;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response(JSON.stringify(blocked ? refusal : { members: ['a'] }), {
      status: blocked ? 403 : 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  let checks = 0;
  const onCheck = (): void => { checks += 1; };
  const reread = (): void => {
    if (calls < 6) void httpClient.get(path).catch(() => undefined);
  };
  window.addEventListener('pf:human-check', onCheck);
  window.addEventListener(READ_REFRESHED_EVENT, reread);
  t.after(() => {
    window.removeEventListener('pf:human-check', onCheck);
    window.removeEventListener(READ_REFRESHED_EVENT, reread);
  });

  await httpClient.get(path);
  blocked = true;
  offset += 61_000; // past the fresh window: the next read goes to the server
  await assert.rejects(httpClient.get(path), { status: 403 });
  // Announcements are coalesced for 40 ms: give a loop time to show itself.
  await new Promise((resolve) => setTimeout(resolve, 300));
  return { calls, checks, kept: httpClient.peek(path) };
}

test('a pending account check is not re-read in a loop, and the kept answer stays', async (t) => {
  const result = await refusedRead(t, '/projects/p1/members', CHECK);
  assert.equal(result.calls, 2, 'the first read and one refused one');
  assert.equal(result.checks, 1, 'the dialog is still asked for');
  assert.deepEqual(result.kept, { members: ['a'] });
});

test('any other refusal still drops the kept answer and tells the screens', async (t) => {
  const result = await refusedRead(t, '/projects/p2/members', { error: 'forbidden' });
  assert.ok(result.calls > 2, 'screens re-read after the announcement');
  assert.equal(result.checks, 0);
  assert.equal(result.kept, undefined);
});

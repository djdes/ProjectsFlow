import assert from 'node:assert/strict';
import test from 'node:test';
import { FetchGithubApiClient } from './FetchGithubApiClient.js';

test('a pinned KB read is bounded, bypasses branch discovery and rejects invalid trees', async t => {
  const ref = 'f'.repeat(40);
  const api = new FetchGithubApiClient(null);
  const signal = AbortSignal.timeout(10_000);
  const responses = [
    new Response('[]'),
    Response.json({ truncated: false, tree: [{ path: 'a.md', sha: 'a'.repeat(40), type: 'blob' }] }),
    Response.json({ truncated: false }),
    new Response('', { status: 409 }),
  ];
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    urls.push(input);
    assert.equal(init.signal, signal);
    return responses.shift()!;
  });
  await api.listRecentCommits('fixture', { owner: 'demo', repo: 'kb', limit: 1, signal });
  const read = () => api.listRepoTreeRecursive('fixture', 'demo/kb', { ref, signal });
  assert.equal((await read()).entries[0]?.path, 'a.md');
  await assert.rejects(read());
  await assert.rejects(read());
  assert.equal(urls.length, 4);
  assert.match(urls[0]!, /\/demo\/kb\/commits\?per_page=1$/);
  for (const url of urls.slice(1)) assert.ok(url.endsWith('/git/trees/' + ref + '?recursive=1'));
});

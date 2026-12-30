import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '../../domain/project/Project.js';
import { GithubDispatchChanges } from './GithubDispatchChanges.js';

test('a pinned GitHub tree is reused only after a fresh access and HEAD check', async () => {
  let commits = 0;
  let trees = 0;
  let auth = true;
  let head = 'a'.repeat(40);
  let truncated = false;
  const signal = AbortSignal.timeout(10_000);
  const updated = new Date('2026-12-29T11:22:33Z');
  const service = new GithubDispatchChanges({
    api: {
      listRecentCommits: async (token: string, input: { signal: AbortSignal; limit: number }) => {
        commits++;
        assert.equal(input.limit, 1);
        assert.equal(input.signal, signal);
        assert.equal(token, 'fixture');
        return [{ sha: head, committedAt: updated }];
      },
      listRepoTreeRecursive: async (token: string, name: string, opts: { ref: string; signal: AbortSignal }) => {
        trees++;
        assert.equal(token, 'fixture');
        assert.equal(name, 'test/fixture');
        assert.equal(opts.ref, head);
        assert.equal(opts.signal, signal);
        return { truncated, entries: ['README.md','folder/Readme.md','notes.md','skip.bin']
          .map(path => ({ type: 'file', path, sha: 'c'.repeat(40) })) };
      },
    },
    tokens: { getWithTokenByUserId: async () => auth ? { accessToken:'fixture' } : null },
    projects: { getById: async () => null },
    delegations: { listByProject: async () => [] },
  } as unknown as ConstructorParameters<typeof GithubDispatchChanges>[0]);
  const p = { id: 'p', kbRepoFullName: 'test/fixture' } as Project;
  const first = await service.read(p, 'actor', signal);
  assert.deepEqual(first, {
    updatedAt: updated.toISOString(),
    files: [{ path: 'notes.md', sha: 'c'.repeat(40), updatedAt: null }],
  });
  assert.deepEqual(await service.read(p, 'actor', signal), first);
  assert.equal(commits, 2);
  assert.equal(trees, 1);
  head = 'b'.repeat(40);
  truncated = true;
  assert.equal(await service.read(p, 'actor', signal), null);
  truncated = false;
  assert.deepEqual(await service.read(p, 'actor', signal), first);
  assert.equal(trees, 3);
  assert.equal(await service.read(p, 'actor', AbortSignal.abort()), null);
  auth = false;
  assert.equal(await service.read(p, 'actor', signal), null);
  assert.equal(commits, 4);
  assert.equal(trees, 3);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { drizzle } from 'drizzle-orm/mysql-proxy';
import type { Database } from '../db/index.js';
import { DrizzleDispatchChangeReader } from './DrizzleDispatchChangeReader.js';

test('change probes batch assigned IDs, exclude trashed tasks and never select the KB body', async () => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [] };
  });
  const reader = new DrizzleDispatchChangeReader(db as unknown as Database);
  await reader.tasks([]);
  await reader.comments([]);
  await reader.localKb([]);
  assert.equal(calls.length, 0);
  await reader.tasks(['a', 'b']);
  await reader.comments(['t1', 't2']);
  await reader.localKb(['a', 'b']);
  assert.deepEqual(calls.map(c => c.params), [['a', 'b'], ['t1', 't2'], ['a', 'b']]);
  assert.match(calls[0]!.sql, /`project_id` in \(\?, \?\).*`deleted_at` is null/is);
  assert.match(calls[0]!.sql, /SHA2\(JSON_ARRAY\(.*`description`.*`ralph_cancel_requested_at`.*256\)/is);
  assert.match(calls[0]!.sql, /FROM task_attachments.*FROM task_commits.*FROM task_comments/is);
  assert.match(calls[1]!.sql, /SHA2\(JSON_ARRAY\(.*`body`.*256\).*`task_id` in \(\?, \?\)/is);
  assert.match(calls[2]!.sql, /`path`.*`sha`.*`updated_at`.*`project_id` in \(\?, \?\)/is);
  assert.doesNotMatch(calls[2]!.sql, /`content`/);
});

test('missing SQL fingerprints fail the probe instead of reporting unchanged data', async () => {
  const db = drizzle(async () => ({ rows: [['id', 'id', '2026-01-01 01:02:03', null]] }));
  const reader = new DrizzleDispatchChangeReader(db as unknown as Database);
  await assert.rejects(reader.comments(['id']), /incomplete dispatcher revision/);
});

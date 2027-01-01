import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MySqlDialect } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { AiPromptJobNotInRunningStateError } from '../../domain/ai-prompt/errors.js';
import { DrizzleAiPromptJobRepository } from './DrizzleAiPromptJobRepository.js';

function harness(affectedRows = 1) {
  const patches: Record<string, unknown>[] = [];
  const conditions: { sql: string; params: unknown[] }[] = [];
  const chain = {
    set: (patch: Record<string, unknown>) => { patches.push(patch); return chain; },
    where: async (condition: SQL) => {
      conditions.push(new MySqlDialect().sqlToQuery(condition));
      return [{ affectedRows }];
    },
  };
  const repository = new DrizzleAiPromptJobRepository({ update: () => chain } as unknown as Database);
  repository.findById = async () => null;
  return { repository, patches, conditions };
}

const run = 'a'.repeat(32);
const result = { id: 'key', status: 'succeeded', improvedText: 'result', error: null, tokensIn: 100 } as const;

test('claim assigns the attempt in the same update as the queued-to-running transition', async () => {
  const h = harness();
  await h.repository.claimById('key', run);
  assert.deepEqual(h.conditions[0]!.params, ['key', 'queued']);
  assert.equal(h.patches[0]?.runId, run);
  assert.equal(h.patches[0]?.status, 'running');
  await h.repository.claimById('key');
  assert.equal(h.patches[1]?.runId, null);
});

test('dispatcher completion compares the running state and exact attempt, including legacy NULL', async () => {
  const h = harness();
  await h.repository.complete({ ...result, expectedRunId: run });
  assert.match(h.conditions[0]!.sql, /status.*run_id/);
  assert.deepEqual(h.conditions[0]!.params, ['key', 'running', run]);
  assert.equal(h.patches[0]?.tokensIn, 100);
  await h.repository.complete({ ...result, expectedRunId: null });
  assert.match(h.conditions[1]!.sql, /run_id.*is null/);
  assert.deepEqual(h.conditions[1]!.params, ['key', 'running']);
});

test('a concurrent cancellation or earlier completion cannot be overwritten by a second write', async () => {
  const h = harness(0);
  await assert.rejects(h.repository.complete({ ...result, expectedRunId: run }), AiPromptJobNotInRunningStateError);
  assert.equal(h.patches.length, 1);
});

test('only opt-in Ralph uses priority with age promotion and totals before LIMIT', async () => {
  const { drizzle } = await import('drizzle-orm/mysql2');
  const sent: { sql: string; args: unknown[] }[] = [];
  const db = drizzle({ client: {
    query: async (q: {sql:string}, args: unknown[]) => {
      sent.push({sql: q.sql, args});
      return [[],[]];
    },
  } as never });
  const repository = new DrizzleAiPromptJobRepository(db as unknown as Database);
  await repository.listPendingForDispatcher('target',3,{excludeModes:['assistant'],fair:true});
  await repository.listPendingForDispatcher('target',2);
  assert.match(sent[0]!.sql,/COUNT\(\*\) OVER/i);
  assert.match(sent[0]!.sql,/order by CASE[\s\S]*TIMESTAMPDIFF[\s\S]*operation[\s\S]*END[\s\S]*limit/i);
  assert.ok(sent[0]!.args.includes('target') && sent[0]!.args.includes('assistant'));
  assert.ok(sent[0]!.args.includes('review') && sent[0]!.args.includes('analytics') && sent[0]!.args.includes(60));
  assert.doesNotMatch(sent[0]!.sql,/input_text|improved_text/);
  assert.doesNotMatch(sent[1]!.sql,/over|timestampdiff|case/i);
});

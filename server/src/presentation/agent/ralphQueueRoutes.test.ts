import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { InMemoryDispatchSignals } from '../../infrastructure/realtime/InMemoryDispatchSignals.js';
import { agentApiRouter } from './apiRoutes.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { AiPromptJob } from '../../domain/ai-prompt/AiPromptJob.js';
import type { AiPromptJobRepository } from '../../application/ai-prompt/AiPromptJobRepository.js';
import { ClaimAiPromptJob } from '../../application/ai-prompt/ClaimAiPromptJob.js';
import { CompleteAiPromptJob } from '../../application/ai-prompt/CompleteAiPromptJob.js';
import { ListPendingAiPromptJobs } from '../../application/ai-prompt/ListPendingAiPromptJobs.js';

const id = '97ea9967-02a5-43c6-bc66-55dfba98ac5b';
const run = 'a'.repeat(32);
const initial: AiPromptJob = {
  id, status: 'queued', mode: 'text', dispatcherUserId: 'dispatcher', createdBy: 'creator',
  projectId: null, sourceId: 'example.test', operation: 'review', inputText: 'private-input',
  improvedText: null, kbContext: null, error: null, createdAt: new Date(), updatedAt: new Date(),
  claimedAt: null, finishedAt: null,
};

test('Ralph API filters before LIMIT, verifies claim ownership and returns only a receipt', async () => {
  let job = initial;
  let writes = 0;
  let priority = false;
  const signals = new InMemoryDispatchSignals(100);
  let excluded: readonly string[] = [];
  const repo = {
    async listPendingForDispatcher(_, limit, opts) {
      excluded = opts?.excludeModes ?? [];
      priority = !!opts?.fair;
      return [{ ...job, projectName: null }].slice(0, limit);
    },
    async findById(key) { return key === id ? job : null; },
    async claimById(key, runId) {
      if (key !== id || job.status !== 'queued') return null;
      job = { ...job, status: 'running', claimedAt: new Date(), runId: runId ?? null };
      return job;
    },
    async complete(input) {
      assert.equal(input.expectedRunId, job.runId);
      assert.equal(job.status, 'running');
      job = { ...job, status: input.status, improvedText: input.improvedText, error: input.error };
      writes++;
    },
  } satisfies Pick<AiPromptJobRepository, 'listPendingForDispatcher' | 'findById' | 'claimById' | 'complete'>;
  const deps = { aiPromptJobs: repo as AiPromptJobRepository };
  const app = express();
  app.use(express.json());
  app.use('/api/agent', agentApiRouter({
    authenticate: { async execute(key: string) {
      return {
        user: { id: key === 'wrong' ? 'other' : 'dispatcher' },
        token: { id: 'key', scopeKind: key === 'scoped' ? 'project' : 'account' },
      };
    } },
    dispatchSignals: signals,
    listPendingAiPromptJobs: new ListPendingAiPromptJobs({ ...deps, serverHandledModes: async () => ['compose'] }),
    claimAiPromptJob: new ClaimAiPromptJob(deps),
    completeAiPromptJob: new CompleteAiPromptJob(deps),
    maxAttachmentBytes: 1024,
  } as unknown as Parameters<typeof agentApiRouter>[0]));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/agent`;
  const route = `/ai-prompt-jobs/${id}`;
  const get = (url: string, key = 'good') => fetch(base + url, { headers: { Authorization: 'Bearer ' + key } });
  const post = (action: string, runId?: string, payload: object = {}) =>
    fetch(base + route + '/' + action, {
      method: 'POST', body: JSON.stringify(payload),
      headers: { Authorization: 'Bearer good', 'Content-Type': 'application/json',
        ...(runId ? { 'X-Ralph-Run': runId } : {}) },
    });
  try {
    const normal = await get('/pending-ai-prompt-jobs?limit=1');
    assert.equal(normal.status, 200);
    assert.deepEqual([...excluded].sort(), ['compose', 'merge']);
    assert.equal((await normal.json()).consumer, undefined);
    const pending = await (await get('/pending-ai-prompt-jobs?limit=1&consumer=ralph')).json();
    assert.deepEqual([...excluded].sort(), ['assistant', 'compose', 'merge']);
    assert.equal(pending.consumer, 'ralph');
    assert.equal(pending.jobs[0].sourceId, job.sourceId);
    assert.equal(pending.jobs[0].inputText, undefined);
    assert.equal(priority, false);
    const v2 = await (await get('/pending-ai-prompt-jobs?protocol=2&consumer=ralph')).json();
    assert.equal(v2.protocol, 2);
    assert.equal(v2.signals, true);
    assert.equal(v2.queued, 1);
    assert.equal(priority, true);
    const path = '/me/dispatch-signals';
    assert.equal((await get(path, 'scoped')).status, 403);
    const first = await get(path);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    const { cursor } = await first.json();
    signals.notify('dispatcher', 'kb');
    const next = await (await get(path + '?cursor=' + cursor)).json();
    assert.deepEqual(next.changed, ['kb']);
    assert.deepEqual(Object.keys(next).sort(), ['changed', 'cursor']);
    assert.equal((await get(path + '?cursor=garbage')).status, 400);
    assert.equal((await post('claim', 'invalid')).status, 400);
    assert.equal((await post('claim', run)).status, 200);
    assert.equal(job.runId, run);
    const resume = (key: string, attempt: string) => fetch(base + route + '/claimed', {
      headers: { Authorization: 'Bearer ' + key, 'X-Ralph-Run': attempt },
    });
    assert.equal((await resume('scoped', run)).status, 403);
    assert.equal((await resume('wrong', run)).status, 403);
    assert.equal((await resume('good', 'b'.repeat(32))).status, 409);
    const resumed = await resume('good', run);
    assert.equal(resumed.headers.get('cache-control'), 'no-store');
    const payload = await resumed.json();
    assert.equal(payload.job.id, id);
    assert.equal(payload.runId, run);
    assert.ok(payload.remainingMs <= 900_000 && payload.remainingMs > 0);
    assert.equal((await post('claim', run)).status, 409);
    const ok = { ok: true, improvedText: 'private-result', tokensIn: 100, tokensOut: 2 };
    assert.equal((await post('complete', 'b'.repeat(32), ok)).status, 409);
    assert.equal((await post('complete', undefined, ok)).status, 409);
    assert.equal((await post('complete', run, ok)).status, 204);
    assert.equal((await post('complete', run, ok)).status, 409);
    assert.equal(writes, 1);
    assert.equal((await resume('good', run)).status, 409);
    const receipt = route + '/receipt';
    assert.equal((await get(receipt, 'wrong')).status, 403);
    assert.equal((await get(receipt, 'scoped')).status, 403);
    const response = await get(receipt);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { id, status: 'succeeded', runId: run });
    job = { ...initial, mode: 'merge' };
    assert.equal((await get(receipt)).status, 403);
    job = { ...initial, mode: 'assistant', sourceId: null, operation: null };
    assert.equal((await post('claim')).status, 200);
    assert.equal((await post('complete', undefined, { ok: false, error: 'failed' })).status, 204);
    assert.deepEqual(await (await get(receipt)).json(), { id, status: 'failed', runId: null });
    assert.equal(writes, 2);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

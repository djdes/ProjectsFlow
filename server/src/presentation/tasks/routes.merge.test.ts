import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { tasksRouter } from './routes.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { TaskMergeWorkerBusyError } from '../../domain/task/errors.js';

const SOURCE_ID = '11111111-1111-4111-8111-111111111111';
const SOURCE_PROJECT = '33333333-3333-4333-8333-333333333333';

test('merge API: prepare → jobId, commit → task + refresh of both projects, merge errors → status + message', async () => {
  const calls: unknown[] = [];
  const refreshed: string[] = [];
  const merged = {
    id: 'B', projectId: 'p1', description: 'T\n\nD', assignee: { userId: 'u1' },
    createdAt: new Date(), updatedAt: new Date(), ralphCancelRequestedAt: null,
  };
  let busy = false;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.user = { id: 'u1' } as never; next(); });
  app.use('/api/projects/:projectId/tasks', tasksRouter({
    prepareTaskMerge: { execute: async (i: unknown) => { calls.push(i); if (busy) throw new TaskMergeWorkerBusyError(); return { jobId: 'job-1' }; } },
    commitTaskMerge: { execute: async (i: unknown) => { calls.push(i); return merged; } },
    notifyTaskChanged: (id: string) => refreshed.push(id),
    maxAttachmentBytes: 1024,
  } as never));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects/p1/tasks/B/merge`;
  const post = (path: string, body: unknown) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const prep = await post('prepare', { sourceProjectId: SOURCE_PROJECT, sourceTaskId: SOURCE_ID });
    assert.equal(prep.status, 200);
    assert.deepEqual(await prep.json(), { jobId: 'job-1' });
    assert.deepEqual(calls[0], { userId: 'u1', targetProjectId: 'p1', targetTaskId: 'B', sourceProjectId: SOURCE_PROJECT, sourceTaskId: SOURCE_ID });

    assert.equal((await post('prepare', { sourceTaskId: SOURCE_ID })).status, 400);

    const commit = await post('commit', { sourceProjectId: SOURCE_PROJECT, sourceTaskId: SOURCE_ID, jobId: 'job-1' });
    assert.equal(commit.status, 200);
    const body = await commit.json() as { task: { id: string; description: string } };
    assert.equal(body.task.id, 'B');
    assert.deepEqual(refreshed.sort(), [SOURCE_PROJECT, 'p1'].sort());

    busy = true;
    const conflict = await post('prepare', { sourceProjectId: SOURCE_PROJECT, sourceTaskId: SOURCE_ID });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: 'task_busy_worker', message: 'Задача сейчас в работе у воркера' });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

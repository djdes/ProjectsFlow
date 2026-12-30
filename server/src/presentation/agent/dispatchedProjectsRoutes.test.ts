import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { AiPromptJobRepository } from '../../application/ai-prompt/AiPromptJobRepository.js';
import type { AutomationRepository } from '../../application/automation/AutomationRepository.js';
import type { ProjectRepository } from '../../application/project/ProjectRepository.js';
import type { TaskRepository } from '../../application/task/TaskRepository.js';
import { GetDispatchedProjectsSignature } from '../../application/agent/GetDispatchedProjectsSignature.js';
import { ListMyDispatchedProjects } from '../../application/agent/ListMyDispatchedProjects.js';
import { agentApiRouter } from './apiRoutes.js';
import { errorHandler } from '../middleware/errorHandler.js';

function sampleProject(id: string, name: string): Project {
  return {
    id,
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    name,
    icon: null,
    status: 'active',
    gitRepoUrl: `https://github.com/org/${name.toLowerCase()}`,
    kbRepoFullName: null,
    kbKind: 'local',
    financeVisibility: 'owner',
    dispatcherUserId: 'dispatcher-1',
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    updatedAt: new Date('2026-06-02T12:00:00.000Z'),
  };
}

test('GET /api/agent/me/dispatched-projects/signature enforces agent auth and matches full endpoint signature', async () => {
  const projectList = [sampleProject('p-b', 'Beta'), sampleProject('p-a', 'Alpha')];
  let taskRepoTouched = 0;
  let taskChecks = 0;
  let kbChecks = 0;

  const projects = {
    listDispatchedByUser: async () => projectList,
  } as unknown as ProjectRepository;

  const tasks = {
    countOpenByProjectIds: async () => {
      taskRepoTouched++;
      return new Map([['p-a', 2]]);
    },
  } as unknown as TaskRepository;

  const aiPromptJobs = {
    countPendingByProjectForDispatcher: async () => [],
  } as unknown as AiPromptJobRepository;

  const automation = {
    listEnabledProjectIds: async () => [],
  } as unknown as AutomationRepository;

  const app = express();
  app.use(express.json());
  app.use(
    '/api/agent',
    agentApiRouter({
      authenticate: {
        async execute(token: string) {
          if (token === 'pfat_account') {
            return { user: { id: 'dispatcher-1' }, token: { id: 'tok-1', scopeKind: 'account' } };
          }
          if (token === 'pfat_worker') {
            return {
              user: { id: 'dispatcher-1' },
              token: { id: 'tok-2', scopeKind: 'project', projectId: 'p-a', taskId: null },
            };
          }
          return null;
        },
      },
      listMyDispatchedProjects: new ListMyDispatchedProjects({
        projects,
        tasks,
        aiPromptJobs,
        automation,
      }),
      getDispatchChanges: {
        tasks: async (user: string, input: Project[]) => {
          taskChecks++;
          assert.equal(user, 'dispatcher-1');
          assert.deepEqual(input, taskChecks === 2 ? projectList.filter(p => p.id === 'p-a') : projectList);
          if (taskChecks > 2) throw new Error('test outage');
          return new Map([['p-a', { revision: 't' }]]);
        },
        kb: async () => {
          kbChecks++;
          return new Map([['p-b', { revision: 'k' }]]);
        },
      },
      getDispatchedProjectsSignature: new GetDispatchedProjectsSignature({ projects }),
      maxAttachmentBytes: 1024 * 1024,
    } as unknown as Parameters<typeof agentApiRouter>[0]),
  );
  app.use(errorHandler);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/agent`;

  try {
    // Missing token -> 401
    const unauth = await fetch(`${base}/me/dispatched-projects/signature`);
    assert.equal(unauth.status, 401);

    // Project-scoped worker capability -> 403
    const scoped = await fetch(`${base}/me/dispatched-projects/signature`, {
      headers: { Authorization: 'Bearer pfat_worker' },
    });
    assert.equal(scoped.status, 403);

    // Account token -> 200 and zero task queries
    const sigRes = await fetch(`${base}/me/dispatched-projects/signature`, {
      headers: { Authorization: 'Bearer pfat_account' },
    });
    assert.equal(sigRes.status, 200);
    const sigBody = (await sigRes.json()) as {
      signature: string;
      count: number;
      projects: Array<{ id: string; name: string; updatedAt: string; gitRepoUrl: string | null; hasKb: boolean }>;
    };
    assert.equal(taskRepoTouched, 0, 'signature endpoint must not touch TaskRepository');
    assert.match(sigBody.signature, /^[a-f0-9]{64}$/);
    assert.equal(sigBody.count, 2);
    assert.deepEqual(
      sigBody.projects.map((p) => p.id),
      ['p-a', 'p-b'],
    );

    // Full endpoint returns the exact same SHA-256 signature and touches tasks once
    const fullRes = await fetch(`${base}/me/dispatched-projects`, {
      headers: { Authorization: 'Bearer pfat_account' },
    });
    assert.equal(fullRes.status, 200);
    const fullBody = (await fullRes.json()) as {
      signature: string;
      projects: Array<{ id: string; openTaskCount: number }>;
    };
    assert.equal(fullBody.signature, sigBody.signature);
    assert.equal(taskRepoTouched, 1);
    assert.equal(fullBody.projects.find((p) => p.id === 'p-a')?.openTaskCount, 2);
    assert.equal(fullBody.projects.find((p) => p.id === 'p-b')?.openTaskCount, 0);
    assert.equal('indexVersion' in fullBody, false);
    assert.equal(taskChecks + kbChecks, 0);

    const get = (kind: string, token = 'pfat_account') => fetch(`${base}/me/dispatched-projects?changes=${kind}`,
      { headers: { Authorization: `Bearer ${token}` } });
    for (const kind of ['kb', 'tasks', 'active']) assert.equal((await get(kind, 'pfat_worker')).status, 403);
    assert.equal(taskChecks + kbChecks, 0);
    const tasksRes = await get('tasks');
    assert.equal(tasksRes.status, 200);
    assert.match(tasksRes.headers.get('cache-control') ?? '', /no-store/);
    const board = JSON.stringify(await tasksRes.json());
    assert.match(board, /"indexVersion":1/);
    assert.match(board, /"taskIndex":\{"revision":"t"\}/);
    assert.doesNotMatch(board, /kbIndex/);
    assert.equal(taskChecks, 1);
    const active = await get('active');
    assert.match(JSON.stringify(await active.json()), /"taskIndex":\{"revision":"t"\}/);
    assert.equal(taskChecks, 2);
    const kbRes = await get('kb');
    const kb = JSON.stringify(await kbRes.json());
    assert.match(kb, /"kbIndex":\{"revision":"k"\}/);
    assert.doesNotMatch(kb, /taskIndex/);
    assert.equal(kbChecks, 1);
    const degraded = await get('tasks');
    assert.equal(degraded.status, 200);
    assert.deepEqual(await degraded.json(), fullBody);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

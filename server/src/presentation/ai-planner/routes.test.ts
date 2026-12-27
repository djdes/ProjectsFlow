import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import express from 'express';
import { ApplyIdeaPlan } from '../../application/ai-planner/ApplyIdeaPlan.js';
import { PlanIdeaIntoGraph } from '../../application/ai-planner/PlanIdeaIntoGraph.js';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { ProjectRole } from '../../domain/project/ProjectMembership.js';
import type { Task } from '../../domain/task/Task.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { aiPlannerRouter } from './routes.js';

const PROJECT: Project = {
  id: 'p1',
  workspaceId: 'w1',
  ownerId: 'owner-1',
  name: 'Demo',
  icon: null,
  status: 'active',
  gitRepoUrl: null,
  kbRepoFullName: null,
  kbKind: 'none',
  financeVisibility: 'owner',
  dispatcherUserId: null,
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
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const roles: Record<string, ProjectRole> = {
    editor: 'editor',
    viewer: 'viewer',
  };
  const projects = { getById: async (id: string) => (id === 'p1' ? PROJECT : null) } as never;
  const members = {
    findForProject: async (pid: string, uid: string) =>
      pid === 'p1' && roles[uid]
        ? { projectId: pid, userId: uid, role: roles[uid], joinedAt: new Date() }
        : null,
  } as never;

  let seq = 0;
  const planIdea = new PlanIdeaIntoGraph({
    projects,
    members,
    llm: {
      generate: async () => ({
        text: JSON.stringify({
          summary: 'План фичи',
          nodes: [
            {
              tempId: 't1',
              title: 'Слой домена',
              description: 'Добавить модель',
              acceptanceCriteria: ['Тесты проходят'],
              taskType: 'feature',
              priority: 1,
              runMode: 'quick',
              dependsOnTempIds: [],
              estimatedMinutes: 30,
              estimatedCostUsd: 0.5,
            },
          ],
        }),
        model: 'gpt-5',
        usage: null,
        costUsd: 0.01,
      }),
    },
  });

  const applyPlan = new ApplyIdeaPlan({
    projects,
    members,
    createTask: {
      execute: async (cmd): Promise<Task> => {
        seq += 1;
        return {
          id: `00000000-0000-0000-0000-00000000000${seq}`,
          projectId: cmd.projectId,
          createdBy: cmd.ownerUserId,
          assignee: { userId: cmd.ownerUserId, displayName: 'Editor', email: 'e@example.com' },
          description: cmd.description,
          icon: null,
          cover: null,
          coverPosition: 50,
          status: cmd.status,
          statusBeforeDone: null,
          position: 1024,
          ralphMode: 'normal',
          runMode: cmd.runMode ?? 'quick',
          ralphCancelRequestedAt: null,
          ralphCancelRequestedBy: null,
          ralphCancelRequestedByDisplayName: null,
          deadline: null,
          startDate: null,
          parentTaskId: null,
          priority: cmd.priority ?? null,
          taskType: cmd.taskType ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    },
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-user']) req.user = { id: req.headers['x-test-user'] } as never;
    next();
  });
  app.use('/api/projects', aiPlannerRouter({ planIdea, applyPlan }));
  app.use(errorHandler);

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/projects`;
  try {
    await run(base);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

describe('aiPlannerRouter HTTP endpoints', () => {
  it('enforces auth and editor role on plan-idea and apply', async () => {
    await withServer(async (base) => {
      const anon = await fetch(`${base}/p1/ai/plan-idea`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ideaText: 'Add chart' }),
      });
      assert.equal(anon.status, 401);

      const viewer = await fetch(`${base}/p1/ai/plan-idea`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'viewer' },
        body: JSON.stringify({ ideaText: 'Add chart' }),
      });
      assert.equal(viewer.status, 403);

      const outsider = await fetch(`${base}/p1/ai/plan-idea`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'stranger' },
        body: JSON.stringify({ ideaText: 'Add chart' }),
      });
      assert.equal(outsider.status, 404);
    });
  });

  it('plans an idea and applies the DAG, rejecting cycles with 422', async () => {
    await withServer(async (base) => {
      const emptyRes = await fetch(`${base}/p1/ai/plan-idea`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'editor' },
        body: JSON.stringify({ ideaText: '   ' }),
      });
      assert.equal(emptyRes.status, 400);

      const planRes = await fetch(`${base}/p1/ai/plan-idea`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'editor' },
        body: JSON.stringify({ ideaText: 'Новая аналитика' }),
      });
      assert.equal(planRes.status, 200);
      const plan = (await planRes.json()) as { nodes: unknown[]; summary: string };
      assert.equal(plan.summary, 'План фичи');
      assert.equal(plan.nodes.length, 1);

      const applyRes = await fetch(`${base}/p1/ai/plan-idea/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'editor' },
        body: JSON.stringify({
          summary: plan.summary,
          nodes: plan.nodes,
          autoStartRoots: true,
        }),
      });
      assert.equal(applyRes.status, 201);
      const applied = (await applyRes.json()) as { totalCreated: number; startedRootsCount: number };
      assert.equal(applied.totalCreated, 1);
      assert.equal(applied.startedRootsCount, 1);

      const cycleRes = await fetch(`${base}/p1/ai/plan-idea/apply`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': 'editor' },
        body: JSON.stringify({
          autoStartRoots: false,
          nodes: [
            {
              tempId: 'a',
              title: 'A',
              description: '',
              acceptanceCriteria: [],
              taskType: 'feature',
              priority: 2,
              runMode: 'quick',
              dependsOnTempIds: ['b'],
              estimatedMinutes: 15,
              estimatedCostUsd: 0.3,
            },
            {
              tempId: 'b',
              title: 'B',
              description: '',
              acceptanceCriteria: [],
              taskType: 'feature',
              priority: 2,
              runMode: 'quick',
              dependsOnTempIds: ['a'],
              estimatedMinutes: 15,
              estimatedCostUsd: 0.3,
            },
          ],
        }),
      });
      assert.equal(cycleRes.status, 422);
    });
  });
});

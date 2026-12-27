import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MilestoneNotFoundError,
  MilestoneValidationError,
  type Milestone,
} from '../../domain/milestone/Milestone.js';
import { InsufficientProjectRoleError, ProjectNotFoundError } from '../../domain/project/errors.js';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { ProjectMembership, ProjectRole } from '../../domain/project/ProjectMembership.js';
import type { Task } from '../../domain/task/Task.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type {
  CreateMilestoneRecord,
  MilestoneRepository,
  UpdateMilestoneRecord,
} from './MilestoneRepository.js';
import { ManageMilestones } from './ManageMilestones.js';
import { GetPublicRoadmap } from './GetPublicRoadmap.js';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    workspaceId: 'ws1',
    ownerId: 'owner-1',
    name: 'ProjectsFlow',
    icon: null,
    status: 'active',
    gitRepoUrl: null,
    kbRepoFullName: null,
    kbKind: 'none',
    isInbox: false,
    financeVisibility: 'owner',
    dispatcherUserId: null,
    multiTaskWorker: false,
    kanbanSettings: null,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    isPublic: true,
    publicSlug: 'pf-demo',
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    siteSlug: null,
    aliases: null,
    shortDescription: null,
    groupFullRunDefault: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    projectId: 'p1',
    createdBy: 'owner-1',
    assignee: { userId: 'owner-1', displayName: 'Owner', avatarUrl: null },
    description: `Task ${id}`,
    icon: null,
    cover: null,
    coverPosition: 50,
    status: 'todo',
    statusBeforeDone: null,
    position: 1,
    ralphMode: 'normal',
    runMode: 'quick',
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    ralphCancelRequestedByDisplayName: null,
    deadline: '2026-05-10',
    startDate: '2026-05-01',
    parentTaskId: null,
    milestoneId: null,
    priority: 2,
    taskType: 'feature',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeHarness(options?: {
  project?: Project | null;
  roles?: Record<string, ProjectRole>;
  initialTasks?: Task[];
}) {
  const project = options?.project === undefined ? makeProject() : options.project;
  const roles = options?.roles ?? { 'owner-1': 'owner', 'editor-1': 'editor', 'viewer-1': 'viewer' };
  const store = new Map<string, Milestone>();
  const tasks: Task[] = [...(options?.initialTasks ?? [])];
  let seq = 0;

  const milestones: MilestoneRepository = {
    async listByProject(projectId) {
      return [...store.values()]
        .filter((m) => m.projectId === projectId)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async listPublicByProject(projectId) {
      return [...store.values()]
        .filter((m) => m.projectId === projectId && m.isPublic)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async getById(id) {
      return store.get(id) ?? null;
    },
    async create(input: CreateMilestoneRecord) {
      const now = new Date('2026-05-01T10:00:00Z');
      const m: Milestone = {
        id: input.id,
        projectId: input.projectId,
        title: input.title,
        description: input.description,
        kind: input.kind,
        status: input.status,
        startDate: input.startDate,
        dueDate: input.dueDate,
        isPublic: input.isPublic,
        sortOrder: input.sortOrder ?? store.size + 1,
        createdAt: now,
        updatedAt: now,
      };
      store.set(m.id, m);
      return m;
    },
    async update(id: string, patch: UpdateMilestoneRecord) {
      const prev = store.get(id);
      if (!prev) return null;
      const next: Milestone = {
        ...prev,
        ...patch,
        updatedAt: new Date('2026-05-02T10:00:00Z'),
      };
      store.set(id, next);
      return next;
    },
    async delete(id: string) {
      return store.delete(id);
    },
    async clearTaskMilestone(projectId: string, milestoneId: string) {
      for (let i = 0; i < tasks.length; i += 1) {
        const t = tasks[i]!;
        if (t.projectId === projectId && t.milestoneId === milestoneId) {
          tasks[i] = { ...t, milestoneId: null };
        }
      }
    },
  };

  const projects = {
    async getById(id: string) {
      return project && project.id === id ? project : null;
    },
    async getBySlug(slug: string) {
      return project && project.publicSlug === slug ? project : null;
    },
  } as unknown as ProjectRepository;

  const members = {
    async findForProject(projectId: string, userId: string): Promise<ProjectMembership | null> {
      const role = roles[userId];
      if (!role || !project || project.id !== projectId) return null;
      return { projectId, userId, role, joinedAt: new Date('2026-01-01T00:00:00Z') };
    },
  } as unknown as ProjectMemberRepository;

  const taskRepo = {
    async listByProject(projectId: string) {
      return tasks.filter((t) => t.projectId === projectId);
    },
  };

  const manage = new ManageMilestones({
    projects,
    members,
    milestones,
    tasks: taskRepo,
    idGen: () => `m-${++seq}`,
  });

  const getPublicRoadmap = new GetPublicRoadmap({
    projects,
    milestones,
    tasks: taskRepo,
  });

  return { manage, getPublicRoadmap, tasks, store };
}

describe('ManageMilestones & GetPublicRoadmap', () => {
  it('enforces read_project for listing and update_project for mutations', async () => {
    const { manage } = makeHarness();

    // Non-member gets 404 (ProjectNotFoundError)
    await assert.rejects(
      () => manage.list('p1', 'outsider'),
      ProjectNotFoundError,
    );

    // Viewer can list, cannot create
    const listed = await manage.list('p1', 'viewer-1');
    assert.deepEqual(listed, []);
    await assert.rejects(
      () => manage.create('p1', 'viewer-1', { title: 'Sprint 1' }),
      InsufficientProjectRoleError,
    );

    // Editor can create, update, delete
    const created = await manage.create('p1', 'editor-1', {
      title: '  Спринт 1  ',
      kind: 'sprint',
      status: 'active',
      startDate: '2026-05-01',
      dueDate: '2026-05-14',
      isPublic: true,
    });
    assert.equal(created.title, 'Спринт 1');
    assert.equal(created.kind, 'sprint');
    assert.equal(created.isPublic, true);

    // Viewer still cannot update or delete
    await assert.rejects(
      () => manage.update('p1', 'viewer-1', created.id, { title: 'Hack' }),
      InsufficientProjectRoleError,
    );
    await assert.rejects(
      () => manage.delete('p1', 'viewer-1', created.id),
      InsufficientProjectRoleError,
    );
  });

  it('rejects invalid titles and inverted date ranges', async () => {
    const { manage } = makeHarness();

    await assert.rejects(
      () => manage.create('p1', 'editor-1', { title: '   ' }),
      MilestoneValidationError,
    );
    await assert.rejects(
      () =>
        manage.create('p1', 'editor-1', {
          title: 'Release 1',
          startDate: '2026-06-15',
          dueDate: '2026-06-01',
        }),
      MilestoneValidationError,
    );

    const m = await manage.create('p1', 'editor-1', {
      title: 'Release 1',
      startDate: '2026-06-01',
      dueDate: '2026-06-15',
    });
    await assert.rejects(
      () => manage.update('p1', 'editor-1', m.id, { dueDate: '2026-05-20' }),
      MilestoneValidationError,
    );
  });

  it('computes progress on list and clears task milestone_id on delete', async () => {
    const t1 = makeTask('t1', { milestoneId: 'm-1', status: 'done', statusBeforeDone: 'in_progress' });
    const t2 = makeTask('t2', { milestoneId: 'm-1', status: 'in_progress', statusBeforeDone: null });
    const t3 = makeTask('t3', { milestoneId: 'm-2', status: 'done', statusBeforeDone: 'manual' });
    const { manage, tasks } = makeHarness({ initialTasks: [t1, t2, t3] });

    const m1 = await manage.create('p1', 'owner-1', { title: 'Release 1.0' });
    const m2 = await manage.create('p1', 'owner-1', { title: 'Release 2.0' });

    const list = await manage.list('p1', 'viewer-1');
    assert.equal(list.length, 2);
    assert.deepEqual(list[0]!.progress, {
      total: 2,
      done: 1,
      inProgress: 1,
      progressPercent: 50,
      aiCompletedCount: 1,
      humanCompletedCount: 0,
    });
    assert.deepEqual(list[1]!.progress, {
      total: 1,
      done: 1,
      inProgress: 0,
      progressPercent: 100,
      aiCompletedCount: 0,
      humanCompletedCount: 1,
    });

    await manage.delete('p1', 'owner-1', m1.id);
    assert.equal(tasks.find((t) => t.id === 't1')?.milestoneId, null);
    assert.equal(tasks.find((t) => t.id === 't2')?.milestoneId, null);
    assert.equal(tasks.find((t) => t.id === 't3')?.milestoneId, m2.id);

    await assert.rejects(
      () => manage.delete('p1', 'owner-1', m1.id),
      MilestoneNotFoundError,
    );
  });

  it('returns only public milestones with whitelisted public tasks in GetPublicRoadmap', async () => {
    const tPublic = makeTask('t-pub', {
      milestoneId: 'm-1',
      status: 'done',
      statusBeforeDone: 'in_progress',
      description: 'Public feature\nDetails',
    });
    const tPrivate = makeTask('t-priv', {
      milestoneId: 'm-2',
      status: 'todo',
      description: 'Internal refactor',
    });
    const { manage, getPublicRoadmap } = makeHarness({ initialTasks: [tPublic, tPrivate] });

    await manage.create('p1', 'owner-1', {
      title: 'Q2 Launch',
      isPublic: true,
      dueDate: '2026-06-30',
    });
    await manage.create('p1', 'owner-1', {
      title: 'Internal Tech Debt',
      isPublic: false,
    });

    const roadmap = await getPublicRoadmap.execute('pf-demo');
    assert.ok(roadmap);
    assert.equal(roadmap.slug, 'pf-demo');
    assert.equal(roadmap.milestones.length, 1);
    assert.equal(roadmap.milestones[0]!.title, 'Q2 Launch');
    assert.equal(roadmap.milestones[0]!.progress.progressPercent, 100);
    assert.equal(roadmap.milestones[0]!.tasks.length, 1);
    assert.equal(roadmap.milestones[0]!.tasks[0]!.id, 't-pub');
    // Privacy boundary: assignee/createdBy/ralphMode must NOT leak
    assert.equal('assignee' in roadmap.milestones[0]!.tasks[0]!, false);
    assert.equal('createdBy' in roadmap.milestones[0]!.tasks[0]!, false);

    // Unpublished project returns null
    const hidden = makeHarness({ project: makeProject({ isPublic: false }) });
    assert.equal(await hidden.getPublicRoadmap.execute('pf-demo'), null);
  });
});

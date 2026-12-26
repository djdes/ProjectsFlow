import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configureAdminBypass } from '../project/projectAccess.js';
import { InsufficientProjectRoleError, ProjectNotFoundError } from '../../domain/project/errors.js';
import { GetTask } from './GetTask.js';
import { ListTasks } from './ListTasks.js';
import {
  requireTaskModifyAccess, requireTaskDeleteAccess, type TaskAccessDeps,
} from './taskAuthorization.js';

function deps(assignee = 'worker'): TaskAccessDeps {
  return {
    projects: { getById: async () => ({ id: 'p', ownerId: 'owner', isInbox: false }) } as never,
    tasks: {
      getById: async () => ({ id: 't', projectId: 'p', createdBy: 'creator', assignee: { userId: assignee } }),
      getByIdIncludingDeleted: async () => ({ id: 't', projectId: 'p', createdBy: 'creator', assignee: { userId: assignee } }),
    } as never,
    members: {
      findForProject: async (_id: string, userId: string) => {
        if (userId === 'outsider' || userId === 'admin') return null;
        return { role: userId === 'owner' ? 'owner' : userId === 'viewer' ? 'viewer' : 'editor' };
      },
    } as never,
  };
}

test('editor and creator can read a colleague task but cannot manage it', async () => {
  for (const userId of ['editor', 'creator', 'viewer']) {
    const result = await new GetTask(deps()).execute('p', userId, 't');
    assert.equal(result.canEdit, false);
    assert.equal(result.canTransferProject, false);
    for (const action of ['update_task', 'move_task', 'assign_task', 'delegate_task_to_agent'] as const) {
      await assert.rejects(() => requireTaskModifyAccess(deps(), 'p', 't', userId, action), InsufficientProjectRoleError);
    }
    for (const includeDeleted of [false, true]) {
      await assert.rejects(() => requireTaskDeleteAccess(deps(), 'p', 't', userId, 'delete_task', { includeDeleted }), InsufficientProjectRoleError);
    }
  }
});

// Остановить воркера может любой редактор, который видит задачу; управлять задачей он по-прежнему не может.
test('any editor who sees the task can stop its worker, but viewers and outsiders cannot', async () => {
  for (const userId of ['editor', 'creator']) {
    const result = await new GetTask(deps()).execute('p', userId, 't');
    assert.equal(result.canEdit, false);
    assert.equal(result.canCancelWork, true);
    await requireTaskModifyAccess(deps(), 'p', 't', userId, 'cancel_agent_job');
  }
  const viewer = await new GetTask(deps()).execute('p', 'viewer', 't');
  assert.equal(viewer.canCancelWork, false);
  await assert.rejects(() => requireTaskModifyAccess(deps(), 'p', 't', 'viewer', 'cancel_agent_job'), InsufficientProjectRoleError);
  await assert.rejects(() => requireTaskModifyAccess(deps(), 'p', 't', 'outsider', 'cancel_agent_job'), ProjectNotFoundError);
});

test('a project-hidden editor cannot stop a worker', async () => {
  const dependencies = { ...deps(), members: { ...deps().members, isProjectHidden: async () => true } } as TaskAccessDeps;
  await assert.rejects(() => requireTaskModifyAccess(dependencies, 'p', 't', 'editor', 'cancel_agent_job'), ProjectNotFoundError);
});

test('current assignee and project owner retain management, including assigned viewer', async () => {
  for (const userId of ['worker', 'owner', 'viewer']) {
    const dependencies = deps(userId === 'viewer' ? 'viewer' : 'worker');
    assert.equal((await new GetTask(dependencies).execute('p', userId, 't')).canEdit, true);
    await requireTaskModifyAccess(dependencies, 'p', 't', userId, 'move_task');
    await requireTaskDeleteAccess(dependencies, 'p', 't', userId, 'delete_task');
  }
});

test('assignment does not bypass removed membership and administrator retains access', async () => {
  await assert.rejects(() => requireTaskModifyAccess(deps('outsider'), 'p', 't', 'outsider', 'move_task'), ProjectNotFoundError);
  configureAdminBypass(async (id) => id === 'admin');
  try {
    const result = await new GetTask(deps()).execute('p', 'admin', 't');
    assert.equal(result.canEdit, true);
    await requireTaskDeleteAccess(deps(), 'p', 't', 'admin', 'delete_task');
  } finally {
    configureAdminBypass(async () => false);
  }
});

test('board capabilities lock colleague tasks while keeping assigned and owner controls', async () => {
  const dependencies = deps();
  const base = await dependencies.tasks.getById('t');
  const list = new ListTasks({
    ...dependencies,
    tasks: { ...dependencies.tasks, listByProject: async () => [
      { ...base!, id: 'mine', assignee: { userId: 'editor' } },
      { ...base!, id: 'foreign', assignee: { userId: 'worker' } },
    ] } as never,
    taskCommits: { countsByTasks: async () => new Map() } as never,
    attachments: { countsByTasks: async () => new Map() } as never,
    comments: { countsByTasks: async () => new Map() } as never,
  });
  assert.deepEqual((await list.execute('p', 'editor')).map((task) => task.canEdit), [true, false]);
  assert.deepEqual((await list.execute('p', 'owner')).map((task) => task.canEdit), [true, true]);
  // Редактор останавливает чужую работу, но не редактирует её; рядовой viewer не может ни того, ни другого.
  assert.deepEqual((await list.execute('p', 'editor')).map((task) => task.canCancelWork), [true, true]);
  assert.deepEqual((await list.execute('p', 'viewer')).map((task) => task.canCancelWork), [false, false]);
});

// Общий проект (db/182): задачу из подключённого пространства ведёт и принимает его
// руководитель, хотя в проекте он гость с ролью не выше editor.
function sharedDeps(origin: string | null): TaskAccessDeps {
  const task = { id: 't', projectId: 'p', createdBy: 'office-worker', assignee: { userId: 'office-worker' }, originWorkspaceId: origin };
  return {
    projects: { getById: async () => ({ id: 'p', ownerId: 'owner', isInbox: false }) } as never,
    tasks: { getById: async () => task, getByIdIncludingDeleted: async () => task } as never,
    members: {
      findForProject: async (_id: string, userId: string) =>
        userId === 'office-lead' || userId === 'office-editor' ? { role: 'editor', guest: true } : { role: 'editor' },
      canSeeTask: async () => true,
      listApproverUserIdsForProject: async (_id: string, originWorkspaceId?: string | null) =>
        originWorkspaceId === 'office' ? ['home-lead', 'office-lead'] : ['home-lead'],
    } as never,
  };
}

test('a lead of the workspace the task came from manages it as a guest; other guests do not', async () => {
  await requireTaskModifyAccess(sharedDeps('office'), 'p', 't', 'office-lead', 'move_task');
  await assert.rejects(
    () => requireTaskModifyAccess(sharedDeps('office'), 'p', 't', 'office-editor', 'move_task'),
    InsufficientProjectRoleError,
  );
  // Задача основного пространства — не его: руководитель «Офиса» её не ведёт.
  await assert.rejects(
    () => requireTaskModifyAccess(sharedDeps(null), 'p', 't', 'office-lead', 'move_task'),
    InsufficientProjectRoleError,
  );
});

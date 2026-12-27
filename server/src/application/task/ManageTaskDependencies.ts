import {
  computeBlockedState,
  wouldCreateDependencyCycle,
  type BlockedState,
  type TaskDependencySummary,
} from '../../domain/task/TaskDependency.js';
import {
  TaskDependencyCrossProjectError,
  TaskDependencyCycleError,
  TaskDependencySelfError,
  TaskDependencyTargetNotFoundError,
  TaskNotFoundError,
} from '../../domain/task/errors.js';
import type { Task } from '../../domain/task/Task.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { TaskRepository } from './TaskRepository.js';
import type { TaskDependencyRepository } from './TaskDependencyRepository.js';
import {
  isTaskHiddenByRules,
  requireTaskModifyAccess,
  requireTaskReadAccess,
} from './taskAuthorization.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly dependencies: TaskDependencyRepository;
};

export type TaskDependenciesView = {
  readonly taskId: string;
  readonly autoStartOnUnblock: boolean;
  readonly blocked: BlockedState;
  readonly dependencies: TaskDependencySummary[];
  readonly dependents: TaskDependencySummary[];
};

export type ProjectDependenciesView = {
  readonly edges: ReadonlyArray<{
    readonly taskId: string;
    readonly dependsOnTaskId: string;
  }>;
  readonly blockedByTaskId: Readonly<Record<string, BlockedState>>;
};

function toSummary(task: Task): TaskDependencySummary {
  return {
    id: task.id,
    description: task.description,
    status: task.status,
  };
}

export class ManageTaskDependencies {
  constructor(private readonly deps: Deps) {}

  async listForTask(
    projectId: string,
    taskId: string,
    actorUserId: string,
  ): Promise<TaskDependenciesView> {
    const { project } = await requireTaskReadAccess(this.deps, projectId, taskId, actorUserId);
    const task = await this.deps.tasks.getById(taskId);
    if (!task || task.projectId !== projectId) throw new TaskNotFoundError(taskId);

    const [upEdges, downEdges] = await Promise.all([
      this.deps.dependencies.listDependencies(taskId),
      this.deps.dependencies.listDependents(taskId),
    ]);

    const refIds = [
      ...new Set([
        ...upEdges.map((e) => e.dependsOnTaskId),
        ...downEdges.map((e) => e.taskId),
      ]),
    ];
    const refTasks = refIds.length > 0 ? await this.deps.tasks.listByIds(refIds) : [];
    const byId = new Map<string, Task>();
    for (const ref of refTasks) {
      if (ref.projectId !== projectId) continue;
      if (await isTaskHiddenByRules(this.deps, project, ref, actorUserId)) continue;
      byId.set(ref.id, ref);
    }

    const dependencies: TaskDependencySummary[] = [];
    for (const edge of upEdges) {
      const target = byId.get(edge.dependsOnTaskId);
      if (target) dependencies.push(toSummary(target));
    }

    const dependents: TaskDependencySummary[] = [];
    for (const edge of downEdges) {
      const target = byId.get(edge.taskId);
      if (target) dependents.push(toSummary(target));
    }

    return {
      taskId: task.id,
      autoStartOnUnblock: Boolean(task.autoStartOnUnblock),
      blocked: computeBlockedState(dependencies),
      dependencies,
      dependents,
    };
  }

  async listForProject(
    projectId: string,
    actorUserId: string,
  ): Promise<ProjectDependenciesView> {
    const { project } = await requireProjectAccess(
      this.deps,
      projectId,
      actorUserId,
      'read_project',
    );
    const [allEdges, projectTasks] = await Promise.all([
      this.deps.dependencies.listByProject(projectId),
      this.deps.tasks.listByProject(projectId),
    ]);

    const taskById = new Map<string, Task>();
    for (const t of projectTasks) {
      if (await isTaskHiddenByRules(this.deps, project, t, actorUserId)) continue;
      taskById.set(t.id, t);
    }

    const visibleEdges: Array<{ readonly taskId: string; readonly dependsOnTaskId: string }> = [];
    const upstreamByTask = new Map<string, Task[]>();

    for (const edge of allEdges) {
      const child = taskById.get(edge.taskId);
      const blocker = taskById.get(edge.dependsOnTaskId);
      if (!child || !blocker) continue;
      visibleEdges.push({ taskId: edge.taskId, dependsOnTaskId: edge.dependsOnTaskId });
      const list = upstreamByTask.get(edge.taskId);
      if (list) list.push(blocker);
      else upstreamByTask.set(edge.taskId, [blocker]);
    }

    const blockedByTaskId: Record<string, BlockedState> = {};
    for (const [tId, blockers] of upstreamByTask.entries()) {
      blockedByTaskId[tId] = computeBlockedState(blockers);
    }

    return { edges: visibleEdges, blockedByTaskId };
  }

  async addDependency(input: {
    readonly projectId: string;
    readonly taskId: string;
    readonly dependsOnTaskId: string;
    readonly actorUserId: string;
  }): Promise<TaskDependenciesView> {
    const { project } = await requireTaskModifyAccess(
      this.deps,
      input.projectId,
      input.taskId,
      input.actorUserId,
      'update_task',
    );

    if (input.taskId === input.dependsOnTaskId) {
      throw new TaskDependencySelfError();
    }

    const target = await this.deps.tasks.getById(input.dependsOnTaskId);
    if (!target) {
      throw new TaskDependencyTargetNotFoundError(input.dependsOnTaskId);
    }
    if (target.projectId !== input.projectId) {
      throw new TaskDependencyCrossProjectError();
    }
    if (await isTaskHiddenByRules(this.deps, project, target, input.actorUserId)) {
      throw new TaskDependencyTargetNotFoundError(input.dependsOnTaskId);
    }

    const projectEdges = await this.deps.dependencies.listByProject(input.projectId);
    if (wouldCreateDependencyCycle(projectEdges, input.taskId, input.dependsOnTaskId)) {
      throw new TaskDependencyCycleError();
    }

    await this.deps.dependencies.add({
      taskId: input.taskId,
      dependsOnTaskId: input.dependsOnTaskId,
      createdBy: input.actorUserId,
    });

    return this.listForTask(input.projectId, input.taskId, input.actorUserId);
  }

  async removeDependency(input: {
    readonly projectId: string;
    readonly taskId: string;
    readonly dependsOnTaskId: string;
    readonly actorUserId: string;
  }): Promise<TaskDependenciesView> {
    await requireTaskModifyAccess(
      this.deps,
      input.projectId,
      input.taskId,
      input.actorUserId,
      'update_task',
    );

    await this.deps.dependencies.remove(input.taskId, input.dependsOnTaskId);
    return this.listForTask(input.projectId, input.taskId, input.actorUserId);
  }

  async setAutoStartOnUnblock(input: {
    readonly projectId: string;
    readonly taskId: string;
    readonly enabled: boolean;
    readonly actorUserId: string;
  }): Promise<{ readonly task: Task; readonly autoStartOnUnblock: boolean }> {
    await requireTaskModifyAccess(
      this.deps,
      input.projectId,
      input.taskId,
      input.actorUserId,
      'update_task',
    );

    const updated = await this.deps.tasks.update(
      input.taskId,
      { autoStartOnUnblock: input.enabled },
      input.actorUserId,
    );
    if (!updated) throw new TaskNotFoundError(input.taskId);

    return {
      task: updated,
      autoStartOnUnblock: Boolean(updated.autoStartOnUnblock),
    };
  }
}

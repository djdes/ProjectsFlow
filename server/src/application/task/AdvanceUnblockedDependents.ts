import { computeBlockedState } from '../../domain/task/TaskDependency.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { TaskCommit } from '../../domain/task/TaskCommit.js';
import { taskExcerpt, taskTitleExcerpt } from '../../domain/task/taskExcerpt.js';
import type { ActivityRecorder } from '../activity/ActivityRecorder.js';
import type { WorkerPolicy } from '../workspace/WorkerPolicy.js';
import type { TaskCommentRepository } from './TaskCommentRepository.js';
import type { TaskCommitRepository } from './TaskCommitRepository.js';
import type { TaskDependencyRepository } from './TaskDependencyRepository.js';
import type { TaskRepository } from './TaskRepository.js';

const POSITION_STEP = 1024;
const ELIGIBLE_WAITING_STATUSES: readonly TaskStatus[] = ['backlog', 'manual'];

type Deps = {
  readonly dependencies: TaskDependencyRepository;
  readonly tasks: TaskRepository;
  readonly taskCommits: TaskCommitRepository;
  readonly comments: TaskCommentRepository;
  readonly idGen: () => string;
  readonly workerPolicy?: Pick<WorkerPolicy, 'isEnabledForProject'>;
  readonly activityRecorder?: ActivityRecorder;
  readonly onTaskChanged?: (projectId: string, extraUserIds?: readonly string[]) => void;
  readonly onStatusChanged?: (
    projectId: string,
    taskId: string,
    oldStatus: string,
    newStatus: string,
    actorUserId: string,
  ) => void;
  readonly onCommentAdded?: (
    projectId: string,
    taskId: string,
    commentId: string,
    ownerUserId: string,
    actorKind?: 'user' | 'agent' | 'system',
    agentName?: string | null,
  ) => void;
};

export type AdvanceUnblockedInput = {
  readonly projectId: string;
  readonly completedTask: Task;
  readonly actorUserId: string;
};

export type AdvancedDependent = {
  readonly task: Task;
  readonly previousStatus: TaskStatus;
  readonly commentId: string;
  readonly upstreamTaskIds: readonly string[];
};

function firstLine(text: string): string {
  return (text.split('\n')[0] ?? '').trim();
}

function buildHandoffComment(
  upstreamTasks: readonly Task[],
  commitsByTaskId: ReadonlyMap<string, readonly TaskCommit[]>,
): string {
  const lines: string[] = [
    '**Автозапуск по зависимостям (DAG)**',
    '',
    'Все блокирующие задачи выполнены — задача автоматически переведена в очередь воркера.',
    '',
    '**Завершённые предшествующие задачи:**',
  ];

  for (const upstream of upstreamTasks) {
    const title = taskTitleExcerpt(upstream.description) || 'Без названия';
    lines.push(`- **${title}** (статус: \`${upstream.status}\`)`);
    const commits = commitsByTaskId.get(upstream.id) ?? [];
    for (const commit of commits.slice(0, 5)) {
      const shortSha = commit.sha.slice(0, 7);
      const summary = firstLine(commit.message);
      lines.push(`  - Коммит \`${shortSha}\`: ${summary}`);
    }
  }

  return lines.join('\n');
}

export class AdvanceUnblockedDependents {
  constructor(private readonly deps: Deps) {}

  async execute(input: AdvanceUnblockedInput): Promise<AdvancedDependent[]> {
    const { projectId, completedTask, actorUserId } = input;
    if (completedTask.status !== 'done') return [];

    // Respect workspace worker policy: if worker column ('todo') is disabled, do not auto-start.
    if (this.deps.workerPolicy) {
      const workerEnabled = await this.deps.workerPolicy.isEnabledForProject(projectId);
      if (!workerEnabled) return [];
    }

    const dependentEdges = await this.deps.dependencies.listDependents(completedTask.id);
    if (dependentEdges.length === 0) return [];

    const candidateIds = [...new Set(dependentEdges.map((e) => e.taskId))];
    const candidateTasks = await this.deps.tasks.listByIds(candidateIds);
    const eligible = candidateTasks.filter(
      (task) =>
        task.projectId === projectId &&
        Boolean(task.autoStartOnUnblock) &&
        ELIGIBLE_WAITING_STATUSES.includes(task.status),
    );
    if (eligible.length === 0) return [];

    const advanced: AdvancedDependent[] = [];

    for (const dependent of eligible) {
      const upstreamEdges = await this.deps.dependencies.listDependencies(dependent.id);
      if (upstreamEdges.length === 0) continue;

      const upstreamIds = [...new Set(upstreamEdges.map((e) => e.dependsOnTaskId))];
      const upstreamTasks = (await this.deps.tasks.listByIds(upstreamIds)).filter(
        (t) => t.projectId === projectId,
      );
      if (upstreamTasks.length === 0) continue;

      const blocked = computeBlockedState(upstreamTasks);
      if (blocked.isBlocked) continue;

      const bounds = await this.deps.tasks.getPositionBounds(projectId, 'todo');
      const nextPosition = bounds ? bounds.max + POSITION_STEP : POSITION_STEP;

      const previousStatus = dependent.status;
      const transitioned = await this.deps.tasks.update(
        dependent.id,
        { status: 'todo', position: nextPosition },
        actorUserId,
        { projectId, status: previousStatus },
      );
      if (!transitioned) continue;

      const commits = await this.deps.taskCommits.listByTasks(upstreamTasks.map((t) => t.id));
      const commitsByTaskId = new Map<string, TaskCommit[]>();
      for (const commit of commits) {
        const list = commitsByTaskId.get(commit.taskId);
        if (list) list.push(commit);
        else commitsByTaskId.set(commit.taskId, [commit]);
      }

      // Put the task that just triggered the unblock first for clarity.
      const orderedUpstream = [
        ...upstreamTasks.filter((t) => t.id === completedTask.id),
        ...upstreamTasks.filter((t) => t.id !== completedTask.id),
      ];
      const body = buildHandoffComment(orderedUpstream, commitsByTaskId);

      const comment = await this.deps.comments.create({
        id: this.deps.idGen(),
        taskId: transitioned.id,
        ownerUserId: actorUserId,
        body,
        actorKind: 'system',
        notifyMode: 'none',
      });

      void this.deps.activityRecorder?.record({
        projectId,
        actorUserId,
        kind: 'task_status_changed',
        payload: {
          taskId: transitioned.id,
          taskExcerpt: taskExcerpt(transitioned.description),
          oldStatus: previousStatus,
          newStatus: transitioned.status,
        },
      });

      this.deps.onStatusChanged?.(
        projectId,
        transitioned.id,
        previousStatus,
        transitioned.status,
        actorUserId,
      );
      this.deps.onCommentAdded?.(
        projectId,
        transitioned.id,
        comment.id,
        actorUserId,
        'system',
        null,
      );
      this.deps.onTaskChanged?.(projectId, [transitioned.assignee.userId]);

      advanced.push({
        task: transitioned,
        previousStatus,
        commentId: comment.id,
        upstreamTaskIds: orderedUpstream.map((t) => t.id),
      });
    }

    return advanced;
  }
}

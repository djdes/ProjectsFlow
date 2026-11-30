import { buildMergeJobInput, buildMergeTextEnvelope, isWorkerBusy, type MergeTaskSnapshot } from '../../domain/task/merge.js';
import { MERGE_INSTRUCTIONS } from '../ai-prompt/prompts/mergePrompt.js';
import { AiPromptDispatcherNotConfiguredError, AiPromptProjectHasNoDispatcherError } from '../../domain/ai-prompt/errors.js';
import type { AiPromptJobMode } from '../../domain/ai-prompt/AiPromptJob.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import {
  TaskMergeDispatcherUnavailableError,
  TaskMergeSameTaskError,
  TaskMergeWorkerBusyError,
} from '../../domain/task/errors.js';
import type { EnqueueAiPromptJob } from '../ai-prompt/EnqueueAiPromptJob.js';
import type { LiveRepository } from '../live/LiveRepository.js';
import type { TaskCommentRepository } from './TaskCommentRepository.js';
import type { TaskMergeAccess } from './taskMergeAccess.js';

// Шаг 1 слияния задач-дублей (вариант «сначала ИИ»): проверить права и занятость воркером,
// поставить серверному ИИ job 'merge'. Данные задач здесь НЕ меняются — это делает
// CommitTaskMerge по готовому результату.

type Deps = {
  readonly access: TaskMergeAccess;
  readonly comments: Pick<TaskCommentRepository, 'listByTask'>;
  readonly authorNames: (userIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  readonly live: Pick<LiveRepository, 'listRunningTaskIds'>;
  readonly enqueue: Pick<EnqueueAiPromptJob, 'execute'>;
  readonly serverHandlesMode: (mode: AiPromptJobMode) => Promise<boolean>;
};

export type TaskMergePair = {
  readonly userId: string;
  readonly targetProjectId: string;
  readonly targetTaskId: string;
  readonly sourceProjectId: string;
  readonly sourceTaskId: string;
};

export class PrepareTaskMerge {
  constructor(private readonly deps: Deps) {}

  async execute(input: TaskMergePair): Promise<{ jobId: string }> {
    if (input.targetTaskId === input.sourceTaskId) throw new TaskMergeSameTaskError();
    const target = await this.deps.access({ userId: input.userId, projectId: input.targetProjectId, taskId: input.targetTaskId, role: 'target' });
    const source = await this.deps.access({ userId: input.userId, projectId: input.sourceProjectId, taskId: input.sourceTaskId, role: 'source' });
    await assertNotWorkerBusy(this.deps.live, [target, source]);
    const [targetSnap, sourceSnap] = await Promise.all([this.snapshot(target), this.snapshot(source)]);
    const mergeInput = buildMergeJobInput(targetSnap, sourceSnap);
    // Тот же путь, что у переформулировки ботом: серверная очередь ИИ включена — пишет сервер
    // (mode=merge), выключена — диспетчер Ralph (mode=text, конверт с инструкцией).
    const onServer = await this.deps.serverHandlesMode('merge');
    try {
      const job = await this.deps.enqueue.execute({
        userId: input.userId,
        projectId: target.projectId,
        mode: onServer ? 'merge' : 'text',
        text: onServer ? mergeInput : buildMergeTextEnvelope(MERGE_INSTRUCTIONS, mergeInput),
      });
      return { jobId: job.id };
    } catch (e) {
      if (e instanceof AiPromptProjectHasNoDispatcherError || e instanceof AiPromptDispatcherNotConfiguredError) {
        throw new TaskMergeDispatcherUnavailableError();
      }
      throw e;
    }
  }

  private async snapshot(task: Task): Promise<MergeTaskSnapshot> {
    const comments = (await this.deps.comments.listByTask(task.id)).filter((c) => c.actorKind !== 'system');
    const names = await this.deps.authorNames([...new Set(comments.map((c) => c.ownerUserId))]);
    return {
      taskId: task.id,
      projectId: task.projectId,
      description: task.description ?? '',
      comments: comments.map((c) => ({ author: authorOf(c, names), body: c.body, createdAt: c.createdAt.toISOString() })),
    };
  }
}

export async function assertNotWorkerBusy(
  live: Pick<LiveRepository, 'listRunningTaskIds'>,
  tasks: readonly Task[],
): Promise<void> {
  const projectIds = [...new Set(tasks.map((t) => t.projectId))];
  const running = new Set((await Promise.all(projectIds.map((p) => live.listRunningTaskIds(p)))).flat());
  if (tasks.some((t) => isWorkerBusy(t.status, running.has(t.id)))) throw new TaskMergeWorkerBusyError();
}

function authorOf(c: TaskComment, names: ReadonlyMap<string, string>): string {
  if (c.actorKind === 'agent') return c.agentName ?? 'Агент';
  return names.get(c.ownerUserId) ?? 'Участник';
}

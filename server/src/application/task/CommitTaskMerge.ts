import {
  appendMissingChecklistItems,
  composeMergedDescription,
  mergeLabelOf,
  mergeScalarFields,
  parseMergeJobInput,
  parseMergeOutput,
} from '../../domain/task/merge.js';
import type { Task, TaskPriority } from '../../domain/task/Task.js';
import {
  TaskMergeBadOutputError,
  TaskMergeJobMismatchError,
  TaskMergeNotReadyError,
  TaskMergeSameTaskError,
  TaskNotFoundError,
} from '../../domain/task/errors.js';
import type { AiPromptJobRepository } from '../ai-prompt/AiPromptJobRepository.js';
import type { LiveRepository } from '../live/LiveRepository.js';
import type { TaskRepository } from './TaskRepository.js';
import type { TaskMergeRepository } from './TaskMergeRepository.js';
import type { TaskMergeAccess } from './taskMergeAccess.js';
import { assertNotWorkerBusy, type TaskMergePair } from './PrepareTaskMerge.js';

// Шаг 2 слияния: результат диспетчера готов — переносим всё из A в B одной транзакцией.
// Текст берём ТОЛЬКО из job'а (от клиента не принимаем) и проверяем, что job — этого
// пользователя и именно для этой пары задач.

type Deps = {
  readonly access: TaskMergeAccess;
  readonly jobs: Pick<AiPromptJobRepository, 'findById'>;
  readonly live: Pick<LiveRepository, 'listRunningTaskIds'>;
  readonly merges: TaskMergeRepository;
  readonly tasks: Pick<TaskRepository, 'getById'>;
  readonly newId: () => string;
};

export class CommitTaskMerge {
  constructor(private readonly deps: Deps) {}

  async execute(input: TaskMergePair & { readonly jobId: string }): Promise<Task> {
    if (input.targetTaskId === input.sourceTaskId) throw new TaskMergeSameTaskError();
    const job = await this.deps.jobs.findById(input.jobId);
    const pair = job ? parseMergeJobInput(job.inputText) : null;
    if (
      !job ||
      (job.mode !== 'merge' && job.mode !== 'text') ||
      job.createdBy !== input.userId ||
      pair?.targetTaskId !== input.targetTaskId ||
      pair.sourceTaskId !== input.sourceTaskId
    ) {
      throw new TaskMergeJobMismatchError();
    }
    if (job.status === 'queued' || job.status === 'running') throw new TaskMergeNotReadyError();
    if (job.status !== 'succeeded') throw new TaskMergeBadOutputError(job.error ?? job.status);
    const output = parseMergeOutput(job.improvedText ?? '');
    if (!output) throw new TaskMergeBadOutputError('ответ не разобран');

    // Права и состояние — заново: пока ждали диспетчера, задачи могли удалить или отдать воркеру.
    const target = await this.deps.access({ userId: input.userId, projectId: input.targetProjectId, taskId: input.targetTaskId, role: 'target' });
    const source = await this.deps.access({ userId: input.userId, projectId: input.sourceProjectId, taskId: input.sourceTaskId, role: 'source' });
    await assertNotWorkerBusy(this.deps.live, [target, source]);

    const scalars = mergeScalarFields(target, source);
    await this.deps.merges.apply({
      targetTaskId: target.id,
      sourceTaskId: source.id,
      actorUserId: input.userId,
      description: appendMissingChecklistItems(composeMergedDescription(output), [
        target.description ?? '',
        source.description ?? '',
      ]),
      deadline: scalars.deadline,
      priority: scalars.priority as TaskPriority | null,
      sourceLabel: mergeLabelOf(source.description ?? ''),
      systemCommentId: this.deps.newId(),
    });
    const merged = await this.deps.tasks.getById(target.id);
    if (!merged) throw new TaskNotFoundError(target.id);
    return merged;
  }
}

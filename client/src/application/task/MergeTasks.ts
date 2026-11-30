import type { Task } from '@/domain/task/Task';
import type { AiPromptRepository } from '../ai/AiPromptRepository';
import type { TaskMergeRepository, TaskRef } from './TaskMergeRepository';

// Этап, который карточка показывает под «Диспетчер объединяет…».
export type MergeStage = 'queued' | 'running' | 'saving';

// Диспетчер Ralph забирает job опросом и даёт модели до 300 с (ai-job-worker.ps1 Do-Text).
const MAX_WAIT_MS = 300_000;
// Короткий long-poll: этап «В очереди» → «Диспетчер пишет текст» обновляется без задержки.
const POLL_SECONDS = 10;

// Вариант «сначала ИИ, потом слияние»: prepare → ждём job → commit. Пока job не готов,
// данные задач не меняются; закрыли вкладку — слияния просто не будет.
export class MergeTasks {
  constructor(
    private readonly merges: TaskMergeRepository,
    private readonly ai: Pick<AiPromptRepository, 'waitFor'>,
    private readonly now: () => number = Date.now,
  ) {}

  async execute(input: { target: TaskRef; source: TaskRef }, onStage: (stage: MergeStage) => void): Promise<Task> {
    const { target, source } = input;
    onStage('queued');
    let stage: MergeStage = 'queued';
    const { jobId } = await this.merges.prepare(target.projectId, target.taskId, source);
    const deadline = this.now() + MAX_WAIT_MS;
    for (;;) {
      const job = await this.ai.waitFor(jobId, POLL_SECONDS);
      if (job.status === 'succeeded') break;
      if (job.status === 'failed' || job.status === 'cancelled') {
        throw new Error(job.error?.trim() || 'Диспетчер не справился');
      }
      if (job.status === 'running' && stage !== 'running') {
        stage = 'running';
        onStage(stage);
      }
      if (this.now() >= deadline) throw new Error('Диспетчер не ответил вовремя');
    }
    onStage('saving');
    return this.merges.commit(target.projectId, target.taskId, source, jobId);
  }
}

import type { AiPromptJob } from '../../domain/ai-prompt/AiPromptJob.js';
import {
  AiPromptJobAlreadyClaimedError,
  AiPromptJobNotFoundError,
  NotDispatcherForAiPromptJobError,
} from '../../domain/ai-prompt/errors.js';
import type { AiPromptJobRepository } from './AiPromptJobRepository.js';
import { SERVER_ONLY_AI_PROMPT_MODES } from './aiPromptServerQueue.js';

type Deps = {
  readonly aiPromptJobs: AiPromptJobRepository;
};

export class ClaimAiPromptJob {
  constructor(private readonly deps: Deps) {}

  // A dropped HTTP response can leave the row running. Recover only the same
  // account and exact attempt, without changing its state or claiming again.
  async resume(input: { userId: string; jobId: string; runId: string }): Promise<AiPromptJob> {
    const job = await this.deps.aiPromptJobs.findById(input.jobId);
    if (!job) throw new AiPromptJobNotFoundError(input.jobId);
    if (job.dispatcherUserId !== input.userId || SERVER_ONLY_AI_PROMPT_MODES.includes(job.mode)
      || job.mode === 'assistant') throw new NotDispatcherForAiPromptJobError(input.jobId);
    if (!input.runId || job.runId !== input.runId || job.status !== 'running') {
      throw new AiPromptJobAlreadyClaimedError(input.jobId);
    }
    return job;
  }

  async execute(input: { userId: string; jobId: string; runId?: string }): Promise<AiPromptJob> {
    const job = await this.deps.aiPromptJobs.findById(input.jobId);
    if (!job) throw new AiPromptJobNotFoundError(input.jobId);
    // Слияние задач исполняет только сервер — диспетчеру такой job не отдаём.
    if (job.dispatcherUserId !== input.userId || SERVER_ONLY_AI_PROMPT_MODES.includes(job.mode)) {
      throw new NotDispatcherForAiPromptJobError(input.jobId);
    }
    // AI-переработка бесплатна для всех — гейта плана/бюджета инициатора тут нет (см. EnqueueAiPromptJob).
    const claimed = await this.deps.aiPromptJobs.claimById(input.jobId, input.runId);
    if (!claimed) throw new AiPromptJobAlreadyClaimedError(input.jobId);
    return claimed;
  }
}

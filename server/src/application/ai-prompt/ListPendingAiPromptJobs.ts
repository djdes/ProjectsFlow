import { SERVER_ONLY_AI_PROMPT_MODES } from './aiPromptServerQueue.js';
import type { AiPromptJobMode } from '../../domain/ai-prompt/AiPromptJob.js';
import type {
  AiPromptJobRepository,
  PendingAiPromptJob,
} from './AiPromptJobRepository.js';

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;

type Deps = {
  readonly aiPromptJobs: AiPromptJobRepository;
  // Режимы, которые сейчас исполняет сам сервер (подписка ChatGPT) — диспетчер их не видит.
  readonly serverHandledModes?: () => Promise<readonly AiPromptJobMode[]>;
};

export class ListPendingAiPromptJobs {
  constructor(private readonly deps: Deps) {}

  async execute(input: { userId: string; limit?: number; consumer?: 'ralph'; fair?: boolean }): Promise<PendingAiPromptJob[]> {
    const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const serverModes = this.deps.serverHandledModes ? await this.deps.serverHandledModes() : [];
    const excludeModes = [...new Set([...serverModes, ...SERVER_ONLY_AI_PROMPT_MODES])];
    // Apply before LIMIT so an assistant backlog cannot hide pending texts.
    if (input.consumer === 'ralph' && !excludeModes.includes('assistant')) excludeModes.push('assistant');
    return this.deps.aiPromptJobs.listPendingForDispatcher(input.userId, limit, {
      excludeModes,
      ...(input.consumer === 'ralph' && input.fair ? { fair: true } : {}),
    });
  }
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ListPendingAiPromptJobs } from './ListPendingAiPromptJobs.js';
import { ClaimAiPromptJob } from './ClaimAiPromptJob.js';
import { SERVER_AI_PROMPT_MODES } from './aiPromptServerQueue.js';
import { NotDispatcherForAiPromptJobError } from '../../domain/ai-prompt/errors.js';
import type { AiPromptJobRepository } from './AiPromptJobRepository.js';
import type { AiPromptJob } from '../../domain/ai-prompt/AiPromptJob.js';

// Режим 'merge' (слияние задач) исполняет только сервер: диспетчер Ralph его не видит и не забирает.

test('merge входит в режимы, которые исполняет сервер', () => {
  assert.ok(SERVER_AI_PROMPT_MODES.includes('merge'));
});

test('ListPendingAiPromptJobs всегда прячет merge от диспетчера, даже без серверной очереди', async () => {
  let seen: readonly string[] = [];
  const repo = {
    listPendingForDispatcher: async (_u: string, _l: number, opts: { excludeModes: readonly string[] }) => {
      seen = opts.excludeModes;
      return [];
    },
  } as unknown as AiPromptJobRepository;
  await new ListPendingAiPromptJobs({ aiPromptJobs: repo, serverHandledModes: async () => [] }).execute({ userId: 'd1' });
  assert.ok(seen.includes('merge'));
});

test('ClaimAiPromptJob не отдаёт merge-job диспетчеру', async () => {
  let claimed = false;
  const repo = {
    findById: async () => ({ id: 'j1', dispatcherUserId: 'd1', mode: 'merge' }) as AiPromptJob,
    claimById: async () => {
      claimed = true;
      return null;
    },
  } as unknown as AiPromptJobRepository;
  await assert.rejects(
    new ClaimAiPromptJob({ aiPromptJobs: repo }).execute({ userId: 'd1', jobId: 'j1' }),
    NotDispatcherForAiPromptJobError,
  );
  assert.equal(claimed, false);
});

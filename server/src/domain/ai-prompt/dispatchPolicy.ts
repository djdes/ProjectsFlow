import type { AiPromptJobMode } from './AiPromptJob.js';

export const interactiveLifetimeMs = 5 * 60_000;
export const machineLifetimeMs = 15 * 60_000;
export const maxPriorityWaitSec = 60;

// Only server-mapped operations can earn priority. An untrusted caller's
// text or optional site name must never be used in the scheduling decision.
export const replyOperations = ['review', 'reviews', 'review-reply', 'mail-reply', 'auto-reply', 'support-reply'] as const;
export const backgroundOperations = ['analysis', 'analytics', 'import', 'batch', 'report', 'summary'] as const;

export function remainingMs(mode: AiPromptJobMode, created: Date, now: number): number {
  const lifetime = mode === 'text' || mode === 'assistant' ? machineLifetimeMs : interactiveLifetimeMs;
  return Math.min(lifetime, Math.max(0, created.getTime() + lifetime - now));
}

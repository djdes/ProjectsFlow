// Wake-up hints only. Real reads always re-check dispatcher and project permissions.
export const topics = ['queue', 'tasks', 'kb'] as const;
export type DispatchTopic = typeof topics[number];
export type DispatchHint = {
  readonly cursor: string;
  readonly changed: readonly DispatchTopic[];
};
export interface DispatchSignals {
  readonly wait: (userId: string, cursor: string, stop: AbortSignal) => Promise<DispatchHint | null>;
  readonly notify: (userId: string, topic: DispatchTopic) => void;
}

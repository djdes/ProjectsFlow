import type { LiveEvent } from '../../domain/live/LiveEvent.js';
import type { LiveSessionFinalStatus } from '../../domain/live/LiveSession.js';

// Порт доставки событий LIVE-сессии подписчикам SSE (реализация — infrastructure/realtime/LiveEventHub).
export interface LiveEventPublisher {
  publish(sessionId: string, events: readonly LiveEvent[]): void;
  publishEnd(sessionId: string, status: LiveSessionFinalStatus): void;
}

export interface LiveEventSubscriber {
  subscribe(sessionId: string, fn: (events: readonly LiveEvent[]) => void): () => void;
  subscribeEnd(sessionId: string, fn: (status: LiveSessionFinalStatus) => void): () => void;
}

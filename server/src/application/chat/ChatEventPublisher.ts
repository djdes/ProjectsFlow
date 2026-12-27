import type { ChatStreamEvent } from '../../domain/chat/ChatEvent.js';

// Порт доставки событий чата пространства подписчикам SSE (реализация — infrastructure/realtime/ChatEventHub).
export interface ChatEventPublisher {
  publish(workspaceId: string, event: ChatStreamEvent): void;
}

export interface ChatEventSubscriber {
  subscribe(workspaceId: string, fn: (event: ChatStreamEvent) => void): () => void;
}

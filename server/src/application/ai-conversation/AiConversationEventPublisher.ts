import type { AiConversationEvent } from '../../domain/ai-conversation/AiConversationEvent.js';

// Порт доставки событий ИИ-разговора подписчикам SSE (реализация — infrastructure/realtime/AiConversationEventHub).
export interface AiConversationEventPublisher {
  publish(conversationId: string, event: AiConversationEvent): void;
}

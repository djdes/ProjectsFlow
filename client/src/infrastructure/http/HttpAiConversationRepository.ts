import type {
  AiConversationListQuery,
  AiConversationListResult,
  AiConversationRepository,
  AiMessageListResult,
} from '@/application/ai-chat/AiConversationRepository';
import type {
  AiConversation,
  AiConversationKind,
  SendAiMessageResult,
} from '@/domain/ai-chat/AiConversation';
import type { AiKnowledgeSource } from '@/domain/ai-chat/AiKnowledgeSource';
import { httpClient, type HttpClient } from './httpClient';

function queryString(values: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const value = params.toString();
  return value ? `?${value}` : '';
}

function unwrapItems<T>(value: { items?: T[]; conversations?: T[]; messages?: T[]; nextCursor?: string | null } | T[]): { items: T[]; nextCursor: string | null } {
  if (Array.isArray(value)) return { items: value, nextCursor: null };
  return {
    items: value.items ?? value.conversations ?? value.messages ?? [],
    nextCursor: value.nextCursor ?? null,
  };
}

export class HttpAiConversationRepository implements AiConversationRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async list(query: AiConversationListQuery = {}): Promise<AiConversationListResult> {
    const value = await this.client.get<AiConversationListResult | { conversations: AiConversation[]; nextCursor?: string | null } | AiConversation[]>(
      `/ai/conversations${queryString(query)}`,
    );
    return unwrapItems(value);
  }

  async create(input: { kind: AiConversationKind; projectId?: string; title?: string }): Promise<AiConversation> {
    const value = await this.client.post<AiConversation | { conversation: AiConversation }>('/ai/conversations', input);
    return 'conversation' in value ? value.conversation : value;
  }

  async get(conversationId: string): Promise<AiConversation> {
    const value = await this.client.get<AiConversation | { conversation: AiConversation }>(`/ai/conversations/${encodeURIComponent(conversationId)}`);
    return 'conversation' in value ? value.conversation : value;
  }

  async update(conversationId: string, input: { title?: string; archived?: boolean; expectedVersion?: number }): Promise<AiConversation> {
    const path = `/ai/conversations/${encodeURIComponent(conversationId)}`;
    const value = input.archived === true
      ? await this.client.delete<AiConversation | { conversation: AiConversation }>(path)
      : input.archived === false
        ? await this.client.post<AiConversation | { conversation: AiConversation }>(`${path}/restore`, { expectedVersion: input.expectedVersion })
        : await this.client.patch<AiConversation | { conversation: AiConversation }>(path, { title: input.title, expectedVersion: input.expectedVersion });
    return 'conversation' in value ? value.conversation : value;
  }

  remove(conversationId: string): Promise<void> {
    return this.client.delete(`/ai/conversations/${encodeURIComponent(conversationId)}`);
  }

  async getOrCreateProjectStudio(projectId: string): Promise<AiConversation> {
    const path = `/projects/${encodeURIComponent(projectId)}/studio/conversations`;
    const value = await this.client.post<AiConversation | { conversation: AiConversation }>(path);
    return 'conversation' in value ? value.conversation : value;
  }

  async listMessages(conversationId: string, query: { beforeSeq?: string; afterSeq?: string; limit?: number } = {}): Promise<AiMessageListResult> {
    const value = await this.client.get<AiMessageListResult | { messages: AiMessageListResult['items']; nextCursor?: string | null } | AiMessageListResult['items']>(
      `/ai/conversations/${encodeURIComponent(conversationId)}/messages${queryString(query)}`,
    );
    return unwrapItems(value);
  }

  sendMessage(conversationId: string, input: { body: string; clientRequestId: string; mode?: 'chat' | 'studio_plan'; expectedConversationVersion?: number }): Promise<SendAiMessageResult> {
    return this.client.post(`/ai/conversations/${encodeURIComponent(conversationId)}/messages`, input);
  }

  cancelRun(conversationId: string, runId: string): Promise<void> {
    return this.client.post(`/ai/conversations/${encodeURIComponent(conversationId)}/runs/${encodeURIComponent(runId)}/cancel`);
  }

  async listKnowledge(conversationId: string): Promise<AiKnowledgeSource[]> {
    const result = await this.client.get<{ sources: AiKnowledgeSource[] }>(
      `/ai/conversations/${encodeURIComponent(conversationId)}/knowledge`,
    );
    return result.sources;
  }

  streamUrl(conversationId: string, afterEventId?: string | null): string {
    const suffix = afterEventId ? queryString({ after: afterEventId }) : '';
    return `/api/ai/conversations/${encodeURIComponent(conversationId)}/stream${suffix}`;
  }
}

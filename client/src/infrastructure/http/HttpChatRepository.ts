import type {
  ChatRepository,
  ListChatMessagesQuery,
  SendChatMessageInput,
} from '@/application/chat/ChatRepository';
import type {
  ChatMessage,
  ChatAttachment,
  ChatReactionAggregate,
  ChatReplyPreview,
} from '@/domain/chat/ChatMessage';
import type { ChatParticipant } from '@/domain/chat/ChatParticipant';
import type { ChatRoom } from '@/domain/chat/ChatRoom';
import { httpClient, type HttpClient } from './httpClient';

// Wire-DTO (даты — ISO-строки; у вложений нет url — добавляем на клиенте).
type AttachmentDto = Omit<ChatAttachment, 'url'>;
type MessageDto = Omit<ChatMessage, 'createdAt' | 'editedAt' | 'attachments'> & {
  createdAt: string;
  editedAt: string | null;
  attachments: AttachmentDto[];
};

export class HttpChatRepository implements ChatRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  private fromDto(workspaceId: string, dto: MessageDto): ChatMessage {
    return {
      id: dto.id,
      seq: dto.seq,
      workspaceId: dto.workspaceId,
      authorUserId: dto.authorUserId,
      authorDisplayName: dto.authorDisplayName,
      authorAvatarUrl: dto.authorAvatarUrl,
      body: dto.body,
      createdAt: new Date(dto.createdAt),
      editedAt: dto.editedAt ? new Date(dto.editedAt) : null,
      deleted: dto.deleted,
      replyTo: dto.replyTo as ChatReplyPreview | null,
      reactions: dto.reactions as ChatReactionAggregate[],
      attachments: dto.attachments.map((a) => ({
        ...a,
        url: this.attachmentUrl(workspaceId, a.id),
      })),
    };
  }

  async listRooms(): Promise<ChatRoom[]> {
    const { rooms } = await this.client.get<{ rooms: ChatRoom[] }>('/workspaces/chat/rooms');
    return rooms;
  }

  async listRoomParticipants(workspaceId: string): Promise<ChatParticipant[]> {
    const { participants } = await this.client.get<{ participants: ChatParticipant[] }>(
      `/workspaces/${workspaceId}/chat/participants`,
    );
    return participants;
  }

  async listMessages(workspaceId: string, query: ListChatMessagesQuery = {}): Promise<ChatMessage[]> {
    const qs = new URLSearchParams();
    if (query.beforeSeq !== undefined) qs.set('beforeSeq', String(query.beforeSeq));
    if (query.afterSeq !== undefined) qs.set('afterSeq', String(query.afterSeq));
    if (query.limit !== undefined) qs.set('limit', String(query.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const { messages } = await this.client.get<{ messages: MessageDto[] }>(
      `/workspaces/${workspaceId}/chat/messages${suffix}`,
    );
    return messages.map((m) => this.fromDto(workspaceId, m));
  }

  async sendMessage(workspaceId: string, input: SendChatMessageInput): Promise<ChatMessage> {
    const form = new FormData();
    form.set('body', input.body);
    if (input.replyToId) form.set('replyToId', input.replyToId);
    for (const f of input.files ?? []) form.append('files', f);

    const { message } = await this.client.postFormData<{ message: MessageDto }>(
      `/workspaces/${workspaceId}/chat/messages`,
      form,
    );
    return this.fromDto(workspaceId, message);
  }

  async editMessage(workspaceId: string, messageId: string, body: string): Promise<ChatMessage> {
    const { message } = await this.client.patch<{ message: MessageDto }>(
      `/workspaces/${workspaceId}/chat/messages/${messageId}`,
      { body },
    );
    return this.fromDto(workspaceId, message);
  }

  async deleteMessage(workspaceId: string, messageId: string): Promise<void> {
    await this.client.delete(`/workspaces/${workspaceId}/chat/messages/${messageId}`);
  }

  async addReaction(workspaceId: string, messageId: string, emoji: string): Promise<void> {
    await this.client.post(`/workspaces/${workspaceId}/chat/messages/${messageId}/reactions`, { emoji });
  }

  async removeReaction(workspaceId: string, messageId: string, emoji: string): Promise<void> {
    await this.client.delete(
      `/workspaces/${workspaceId}/chat/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    );
  }

  async markRead(workspaceId: string, lastReadSeq: number): Promise<void> {
    await this.client.post(`/workspaces/${workspaceId}/chat/read`, { lastReadSeq });
  }

  async getUnreadCount(workspaceId: string): Promise<number> {
    const { count } = await this.client.get<{ count: number }>(
      `/workspaces/${workspaceId}/chat/unread`,
    );
    return count;
  }

  streamUrl(workspaceId: string, afterSeq: number): string {
    return `/api/workspaces/${workspaceId}/chat/stream?afterSeq=${afterSeq}`;
  }

  attachmentUrl(workspaceId: string, attachmentId: string): string {
    return `/api/workspaces/${workspaceId}/chat/attachments/${attachmentId}`;
  }
}

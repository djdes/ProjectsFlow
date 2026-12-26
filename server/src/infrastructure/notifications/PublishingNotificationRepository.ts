import type { Notification } from '../../domain/notifications/Notification.js';
import type {
  CreateNotificationInput,
  NotificationRepository,
} from '../../application/notifications/NotificationRepository.js';
import type { NotificationPublisher } from '../../application/notifications/NotificationPublisher.js';

// Декоратор: после персиста уведомления публикует его в хаб (SSE). Так любой источник
// уведомлений (mentions, invites, join-requests) получает real-time-доставку бесплатно —
// никто не зовёт publisher напрямую.
export class PublishingNotificationRepository implements NotificationRepository {
  constructor(
    private readonly inner: NotificationRepository,
    private readonly publisher: NotificationPublisher,
  ) {}

  async create(input: CreateNotificationInput): Promise<Notification> {
    const created = await this.inner.create(input);
    this.publisher.publish(created);
    return created;
  }

  listByUser(
    userId: string,
    opts: {
      limit: number;
      unreadOnly: boolean;
      before?: Date;
      workspaceId?: string;
      actionableOnly?: boolean;
      mineOnly?: boolean;
    },
  ): Promise<Notification[]> {
    return this.inner.listByUser(userId, opts);
  }

  countUnread(userId: string, workspaceId?: string, opts?: { since?: Date; mineOnly?: boolean }): Promise<number> {
    return this.inner.countUnread(userId, workspaceId, opts);
  }

  countUnreadMineByWorkspace(userId: string): Promise<ReadonlyMap<string, number>> {
    return this.inner.countUnreadMineByWorkspace(userId);
  }

  countActionableUnread(userId: string, workspaceId?: string): Promise<number> {
    return this.inner.countActionableUnread(userId, workspaceId);
  }

  markRead(id: string, userId: string, readAt: Date, workspaceId?: string): Promise<boolean> {
    return this.inner.markRead(id, userId, readAt, workspaceId);
  }

  markAllRead(userId: string, readAt: Date, workspaceId?: string): Promise<number> {
    return this.inner.markAllRead(userId, readAt, workspaceId);
  }
}

import { PERSONAL_NOTIFICATION_TYPES, type Notification } from '../../domain/notifications/Notification.js';
import type { WorkspaceRepository } from '../workspace/WorkspaceRepository.js';
import type { NotificationRepository } from './NotificationRepository.js';

// Toasts belong to the recipient's account; workspace lists and realtime caches
// remain scoped to the open workspace. Never deliver another recipient's record
// or a former workspace member's retained task notification.
export class NotificationAlerts {
  constructor(private readonly deps: {
    repo: Pick<NotificationRepository, 'listByUser'>;
    workspaces: Pick<WorkspaceRepository, 'getMembership'>;
  }) {}

  async canReceive(userId: string, notification: Notification): Promise<boolean> {
    if (notification.userId !== userId) return false;
    if (PERSONAL_NOTIFICATION_TYPES.includes(notification.payload.type)) return true;
    return !!notification.workspaceId && !!(await this.deps.workspaces.getMembership(notification.workspaceId, userId));
  }

  async listSince(userId: string, since: Date): Promise<Notification[]> {
    const recent = await this.deps.repo.listByUser(userId, { unreadOnly: true, limit: 200 });
    const candidates = recent.filter((notification) => notification.createdAt >= since);
    // Deduplicate workspace membership checks across replayed alerts instead of up to 200 parallel queries.
    const workspaceIds = [
      ...new Set(
        candidates
          .filter(
            (n) =>
              n.userId === userId &&
              !PERSONAL_NOTIFICATION_TYPES.includes(n.payload.type) &&
              typeof n.workspaceId === 'string' &&
              n.workspaceId.length > 0,
          )
          .map((n) => n.workspaceId as string),
      ),
    ];
    const membershipByWorkspace = new Map<string, boolean>(
      await Promise.all(
        workspaceIds.map(async (workspaceId) => [
          workspaceId,
          Boolean(await this.deps.workspaces.getMembership(workspaceId, userId)),
        ] as const),
      ),
    );
    return candidates.filter((notification) => {
      if (notification.userId !== userId) return false;
      if (PERSONAL_NOTIFICATION_TYPES.includes(notification.payload.type)) return true;
      return !!notification.workspaceId && membershipByWorkspace.get(notification.workspaceId) === true;
    });
  }
}

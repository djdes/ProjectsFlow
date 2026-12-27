import {
  ACTIONABLE_NOTIFICATION_TYPES,
  type Notification,
  type NotificationActionState,
} from '../../domain/notifications/Notification.js';
import type { JoinRequestStatus } from '../../domain/project/ProjectJoinRequest.js';
import type { NotificationRepository } from './NotificationRepository.js';

type JoinRequestState = { readonly status: JoinRequestStatus; readonly projectId: string; readonly requesterUserId: string };
type InviteState = { readonly acceptedAt: Date | null; readonly expiresAt: Date };

type Deps = {
  readonly repo: Pick<NotificationRepository, 'listByUser' | 'markRead'>;
  readonly joinRequests: {
    getById(id: string): Promise<JoinRequestState | null>;
    getByIds?(ids: readonly string[]): Promise<ReadonlyMap<string, JoinRequestState>>;
  };
  readonly projectInvites: {
    getById(id: string): Promise<InviteState | null>;
    getByIds?(ids: readonly string[]): Promise<ReadonlyMap<string, InviteState>>;
  };
  readonly workspaceInvites: {
    getById(id: string): Promise<InviteState | null>;
    getByIds?(ids: readonly string[]): Promise<ReadonlyMap<string, InviteState>>;
  };
  readonly hasProjectAccess: (projectId: string, userId: string) => Promise<boolean>;
  readonly isWorkspaceMember: (workspaceId: string, userId: string) => Promise<boolean>;
  readonly now: () => Date;
};

const ACTIONABLE: ReadonlySet<string> = new Set(ACTIONABLE_NOTIFICATION_TYPES);
const RECONCILE_LIMIT = 50;

// Приглашения и запросы доступа устаревают без участия получателя: запрос принял другой
// админ, по приглашению вошли из письма, проект удалили. Кнопка «Принять» на таком
// уведомлении вела в ошибку (not_found), поэтому её судьбу решают живые данные, а не readAt.
export class NotificationActionStates {
  constructor(private readonly deps: Deps) {}

  async stateOf(n: Notification): Promise<NotificationActionState | null> {
    const p = n.payload;
    switch (p.type) {
      case 'join_request': {
        const request = await this.deps.joinRequests.getById(p.joinRequestId);
        if (!request) return 'expired';
        if (request.status !== 'pending') return request.status;
        // Доступ уже выдали в обход запроса — отвечать незачем.
        return (await this.deps.hasProjectAccess(request.projectId, request.requesterUserId)) ? 'accepted' : 'pending';
      }
      case 'project_invite': {
        const invite = await this.deps.projectInvites.getById(p.inviteId);
        if (invite?.acceptedAt || (await this.deps.hasProjectAccess(p.projectId, n.userId))) return 'accepted';
        return invite && invite.expiresAt > this.deps.now() ? 'pending' : 'expired';
      }
      case 'workspace_invite': {
        const invite = await this.deps.workspaceInvites.getById(p.inviteId);
        if (invite?.acceptedAt || (await this.deps.isWorkspaceMember(p.workspaceId, n.userId))) return 'accepted';
        return invite && invite.expiresAt > this.deps.now() ? 'pending' : 'expired';
      }
      default:
        return null;
    }
  }

  private async resolveBatch(
    list: readonly Notification[],
    precomputed?: ReadonlyMap<string, NotificationActionState | null>,
    fallbackOnError?: NotificationActionState | null,
  ): Promise<Map<string, NotificationActionState | null>> {
    const states = new Map<string, NotificationActionState | null>();
    const toResolve: Notification[] = [];
    for (const n of list) {
      if (!ACTIONABLE.has(n.payload.type)) continue;
      if (precomputed?.has(n.id)) {
        states.set(n.id, precomputed.get(n.id) ?? null);
      } else {
        toResolve.push(n);
      }
    }
    if (toResolve.length === 0) return states;

    const joinRequestIds = new Set<string>();
    const projectInviteIds = new Set<string>();
    const workspaceInviteIds = new Set<string>();
    for (const n of toResolve) {
      if (n.payload.type === 'join_request') joinRequestIds.add(n.payload.joinRequestId);
      else if (n.payload.type === 'project_invite') projectInviteIds.add(n.payload.inviteId);
      else if (n.payload.type === 'workspace_invite') workspaceInviteIds.add(n.payload.inviteId);
    }

    const loadMap = async <T>(
      ids: ReadonlySet<string>,
      getById: (id: string) => Promise<T | null>,
      getByIds?: (ids: readonly string[]) => Promise<ReadonlyMap<string, T>>,
    ): Promise<Map<string, T | null> | null> => {
      if (ids.size === 0) return new Map();
      const arr = [...ids];
      try {
        if (getByIds) {
          const found = await getByIds(arr);
          return new Map(arr.map((id) => [id, found.get(id) ?? null] as const));
        }
        const entries = await Promise.all(arr.map(async (id) => [id, await getById(id)] as const));
        return new Map(entries);
      } catch {
        return null;
      }
    };

    const [joinRequestMap, projectInviteMap, workspaceInviteMap] = await Promise.all([
      loadMap(joinRequestIds, (id) => this.deps.joinRequests.getById(id), this.deps.joinRequests.getByIds?.bind(this.deps.joinRequests)),
      loadMap(projectInviteIds, (id) => this.deps.projectInvites.getById(id), this.deps.projectInvites.getByIds?.bind(this.deps.projectInvites)),
      loadMap(workspaceInviteIds, (id) => this.deps.workspaceInvites.getById(id), this.deps.workspaceInvites.getByIds?.bind(this.deps.workspaceInvites)),
    ]);

    const projectAccessCache = new Map<string, Promise<boolean>>();
    const checkProjectAccess = (projectId: string, userId: string): Promise<boolean> => {
      const key = `${projectId}:${userId}`;
      let p = projectAccessCache.get(key);
      if (!p) {
        p = this.deps.hasProjectAccess(projectId, userId);
        projectAccessCache.set(key, p);
      }
      return p;
    };
    const workspaceMemberCache = new Map<string, Promise<boolean>>();
    const checkWorkspaceMember = (workspaceId: string, userId: string): Promise<boolean> => {
      const key = `${workspaceId}:${userId}`;
      let p = workspaceMemberCache.get(key);
      if (!p) {
        p = this.deps.isWorkspaceMember(workspaceId, userId);
        workspaceMemberCache.set(key, p);
      }
      return p;
    };

    const now = this.deps.now();
    await Promise.all(
      toResolve.map(async (n) => {
        const p = n.payload;
        try {
          let state: NotificationActionState | null = null;
          if (p.type === 'join_request') {
            if (!joinRequestMap) throw new Error('join_requests_batch_failed');
            const request = joinRequestMap.get(p.joinRequestId) ?? null;
            if (!request) state = 'expired';
            else if (request.status !== 'pending') state = request.status;
            else state = (await checkProjectAccess(request.projectId, request.requesterUserId)) ? 'accepted' : 'pending';
          } else if (p.type === 'project_invite') {
            if (!projectInviteMap) throw new Error('project_invites_batch_failed');
            const invite = projectInviteMap.get(p.inviteId) ?? null;
            if (invite?.acceptedAt || (await checkProjectAccess(p.projectId, n.userId))) state = 'accepted';
            else state = invite && invite.expiresAt > now ? 'pending' : 'expired';
          } else if (p.type === 'workspace_invite') {
            if (!workspaceInviteMap) throw new Error('workspace_invites_batch_failed');
            const invite = workspaceInviteMap.get(p.inviteId) ?? null;
            if (invite?.acceptedAt || (await checkWorkspaceMember(p.workspaceId, n.userId))) state = 'accepted';
            else state = invite && invite.expiresAt > now ? 'pending' : 'expired';
          }
          states.set(n.id, state);
        } catch {
          if (fallbackOnError !== undefined) states.set(n.id, fallbackOnError);
        }
      }),
    );
    return states;
  }

  // Состояние каждому уведомлению с действием — строка решает, показывать ли кнопки.
  // Сбой проверки не прячет кнопку: пусть лучше ответит сам сервер действия.
  async attach(
    list: readonly Notification[],
    precomputed?: ReadonlyMap<string, NotificationActionState | null> | void,
  ): Promise<Notification[]> {
    const states = await this.resolveBatch(list, precomputed ?? undefined, 'pending');
    return list.map((n) => {
      if (!ACTIONABLE.has(n.payload.type)) return n;
      const actionState = states.get(n.id);
      return actionState ? { ...n, actionState } : n;
    });
  }

  // Непрочитанные приглашения и запросы, на которые отвечать уже не нужно, помечаем
  // прочитанными — иначе они держат «Ждут ответа», бейдж колокольчика и вкладку «Действие».
  // Уборка попутная: её сбой не должен ронять список или счётчик. Возвращает вычисленные
  // состояния, чтобы attach() не пересчитывал их повторно в рамках того же запроса.
  async reconcile(
    userId: string,
    workspaceId: string,
  ): Promise<ReadonlyMap<string, NotificationActionState | null>> {
    try {
      const open = await this.deps.repo.listByUser(userId, {
        limit: RECONCILE_LIMIT,
        unreadOnly: true,
        workspaceId,
        actionableOnly: true,
      });
      const states = await this.resolveBatch(open, undefined, null);
      const stale = open.filter((n) => {
        const state = states.get(n.id);
        return Boolean(state && state !== 'pending');
      });
      if (stale.length > 0) {
        const readAt = this.deps.now();
        await Promise.all(stale.map((n) => this.deps.repo.markRead(n.id, userId, readAt, workspaceId)));
      }
      return states;
    } catch {
      /* следующий запрос попробует снова */
      return new Map();
    }
  }
}

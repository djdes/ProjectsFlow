import type { User } from '../../domain/user/User.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { SessionRepository } from '../session/SessionRepository.js';
import type { LastSeenTracker } from './LastSeenTracker.js';

type Deps = {
  readonly users: UserRepository;
  readonly sessions: SessionRepository;
  readonly now: () => Date;
  // Marks the user as active (admin users console). A session «от имени» does not count.
  readonly lastSeen?: LastSeenTracker;
  // Optional per-request memo seeder (e.g. users.isAdmin + currentWorkspaceId on GET/HEAD).
  readonly onUserResolved?: (user: User, currentWorkspaceId?: string | null) => void;
};

export class GetCurrentUser {
  constructor(private readonly deps: Deps) {}

  // Возвращает {user, session} если session-id валиден и не истёк, иначе null.
  // null означает «нужно перелогиниться» — presentation решает что делать (401 для API).
  // impersonatedBy — администратор, вошедший от имени пользователя (см. Impersonation).
  async execute(
    sessionId: string,
  ): Promise<{ user: User; sessionId: string; impersonatedBy: { id: string; displayName: string } | null } | null> {
    let session;
    let user: User | null;
    let currentWorkspaceId: string | null | undefined;
    if (this.deps.sessions.getWithUserById) {
      const joined = await this.deps.sessions.getWithUserById(sessionId);
      if (!joined) return null;
      session = joined.session;
      user = joined.user;
      currentWorkspaceId = joined.currentWorkspaceId;
    } else {
      session = await this.deps.sessions.getById(sessionId);
      if (!session) return null;
      user = undefined as unknown as User | null;
    }
    if (session.expiresAt.getTime() <= this.deps.now().getTime()) {
      // Истёкшую сессию подчищаем
      await this.deps.sessions.delete(session.id);
      return null;
    }
    if (user === undefined) {
      user = await this.deps.users.getById(session.userId);
    }
    if (!user) {
      // Юзер удалён, сессия осиротела — чистим
      await this.deps.sessions.delete(session.id);
      return null;
    }
    if (!session.impersonatorSessionId) {
      this.deps.lastSeen?.touch(user.id, this.deps.now());
      this.deps.onUserResolved?.(user, currentWorkspaceId);
      return { user, sessionId: session.id, impersonatedBy: null };
    }
    // Вход «от имени» живёт, только пока жива сессия администратора и он всё ещё администратор:
    // иначе по забытой вкладке можно было бы остаться в чужой учётной записи.
    let admin: User | null = null;
    if (this.deps.sessions.getWithUserById) {
      const adminJoined = await this.deps.sessions.getWithUserById(session.impersonatorSessionId);
      if (adminJoined && adminJoined.session.expiresAt.getTime() > this.deps.now().getTime()) {
        admin = adminJoined.user;
      }
    } else {
      const adminSession = await this.deps.sessions.getById(session.impersonatorSessionId);
      if (adminSession && adminSession.expiresAt.getTime() > this.deps.now().getTime()) {
        admin = await this.deps.users.getById(adminSession.userId);
      }
    }
    if (!admin?.isAdmin) {
      await this.deps.sessions.delete(session.id);
      return null;
    }
    this.deps.onUserResolved?.(user, currentWorkspaceId);
    return { user, sessionId: session.id, impersonatedBy: { id: admin.id, displayName: admin.displayName } };
  }
}

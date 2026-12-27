import type { Session } from '../../domain/session/Session.js';
import type { User } from '../../domain/user/User.js';

export type CreateSessionInput = {
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
  readonly impersonatorSessionId?: string | null;
};

export type SessionWithUser = {
  readonly session: Session;
  readonly user: User | null;
  readonly currentWorkspaceId: string | null;
};

export interface SessionRepository {
  create(input: CreateSessionInput): Promise<Session>;
  getById(id: string): Promise<Session | null>;
  getWithUserById?(id: string): Promise<SessionWithUser | null>;
  delete(id: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
  deleteExpired(): Promise<number>;
}

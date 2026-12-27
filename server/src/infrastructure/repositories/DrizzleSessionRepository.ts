import { and, eq, isNull, lte } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { sessions, users, type SessionRow } from '../db/schema.js';
import type { Session } from '../../domain/session/Session.js';
import type {
  CreateSessionInput,
  SessionRepository,
  SessionWithUser,
} from '../../application/session/SessionRepository.js';
import { toUser, USER_PUBLIC_COLUMNS } from './DrizzleUserRepository.js';

function toSession(row: SessionRow): Session {
  return {
    id: row.id,
    userId: row.userId,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    impersonatorSessionId: row.impersonatorSessionId ?? null,
  };
}

export class DrizzleSessionRepository implements SessionRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateSessionInput): Promise<Session> {
    await this.db.insert(sessions).values({
      id: input.id,
      userId: input.userId,
      expiresAt: input.expiresAt,
      impersonatorSessionId: input.impersonatorSessionId ?? null,
    });
    const rows = await this.db.select().from(sessions).where(eq(sessions.id, input.id)).limit(1);
    const row = rows[0];
    if (!row) throw new Error('Failed to read back session after insert');
    return toSession(row);
  }

  async getById(id: string): Promise<Session | null> {
    const rows = await this.db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
    const row = rows[0];
    return row ? toSession(row) : null;
  }

  async getWithUserById(id: string): Promise<SessionWithUser | null> {
    const rows = await this.db
      .select({
        session: sessions,
        user: {
          ...USER_PUBLIC_COLUMNS,
          currentWorkspaceId: users.currentWorkspaceId,
        },
      })
      .from(sessions)
      .leftJoin(users, and(eq(users.id, sessions.userId), isNull(users.deletedAt)))
      .where(eq(sessions.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const userRow = row.user?.id ? row.user : null;
    return {
      session: toSession(row.session),
      user: userRow ? toUser(userRow) : null,
      currentWorkspaceId: userRow?.currentWorkspaceId ?? null,
    };
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.id, id));
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async deleteExpired(): Promise<number> {
    const now = new Date();
    const result = await this.db.delete(sessions).where(lte(sessions.expiresAt, now));
    // drizzle для mysql2 возвращает { affectedRows } в первом элементе
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected;
  }
}

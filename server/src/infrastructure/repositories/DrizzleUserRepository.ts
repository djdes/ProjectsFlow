import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { users, type UserRow } from '../db/schema.js';
import type { User, UserWithSecrets } from '../../domain/user/User.js';
import type {
  CreateUserInput,
  TelegramLinkInput,
  UpdateProfileInput,
  UserRepository,
} from '../../application/user/UserRepository.js';
import type { TelegramLink } from '../../domain/telegram/TelegramLink.js';
import type { TelegramNotificationPrefs } from '../../domain/telegram/TelegramNotificationPrefs.js';
import type { NotificationPrefs } from '../../domain/notifications/NotificationPrefs.js';
import type { UiPrefs } from '../../domain/user/UiPrefs.js';
import type { Subscription } from '../../domain/usage/Subscription.js';
import type { PlanId } from '../../domain/usage/Plan.js';
import { isLocale, type Locale } from '../../domain/user/locales.js';
import { memoKey, type RequestMemo } from '../request/RequestMemo.js';
import { parseJsonCol } from './jsonCol.js';

export const USER_PUBLIC_COLUMNS = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  avatarUrl: users.avatarUrl,
  locale: users.locale,
  isAdmin: users.isAdmin,
  createdAt: users.createdAt,
} as const;

type UserPublicRow = Pick<
  UserRow,
  'id' | 'email' | 'displayName' | 'avatarUrl' | 'locale' | 'isAdmin' | 'createdAt'
>;

// Экспорт для тестов маппинга. Неизвестный код языка в БД отдаём как null.
export function toUser(row: UserPublicRow): User {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl ?? null,
    locale: isLocale(row.locale) ? row.locale : null,
    isAdmin: row.isAdmin,
    createdAt: row.createdAt,
  };
}

function toUserWithSecrets(row: UserPublicRow & { passwordHash: string }): UserWithSecrets {
  return {
    ...toUser(row),
    passwordHash: row.passwordHash,
  };
}

export class DrizzleUserRepository implements UserRepository {
  constructor(
    private readonly db: Database,
    private readonly memo?: Pick<RequestMemo, 'memoize'>,
  ) {}

  async getById(id: string): Promise<User | null> {
    const load = async (): Promise<User | null> => {
      const rows = await this.db
        .select(USER_PUBLIC_COLUMNS)
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .limit(1);
      const row = rows[0];
      return row ? toUser(row) : null;
    };
    return this.memo ? this.memo.memoize(memoKey('users.getById', id), load) : load();
  }

  async getByEmail(email: string): Promise<UserWithSecrets | null> {
    const rows = await this.db
      .select({ ...USER_PUBLIC_COLUMNS, passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.email, email.toLowerCase()), isNull(users.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? toUserWithSecrets(row) : null;
  }

  async create(input: CreateUserInput): Promise<User> {
    await this.db.insert(users).values({
      id: input.id,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      displayName: input.displayName,
      avatarUrl: null,
    });
    // Читаем обратно, чтобы взять реальный createdAt из БД
    const fresh = await this.getById(input.id);
    if (!fresh) throw new Error('Failed to read back user after insert');
    return fresh;
  }

  async updateProfile(id: string, input: UpdateProfileInput): Promise<User> {
    await this.db
      .update(users)
      .set({
        displayName: input.displayName,
        email: input.email.toLowerCase(),
      })
      .where(eq(users.id, id));
    const updated = await this.getById(id);
    if (!updated) throw new Error('User disappeared during updateProfile');
    return updated;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    await this.db.update(users).set({ locale }).where(eq(users.id, id));
  }

  async setAvatarUrl(id: string, avatarUrl: string | null): Promise<User> {
    await this.db.update(users).set({ avatarUrl }).where(eq(users.id, id));
    const updated = await this.getById(id);
    if (!updated) throw new Error('User disappeared during setAvatarUrl');
    return updated;
  }

  // Deleted accounts are included on purpose: this is a display lookup (activity authors,
  // dispatchers, granters), and the anonymized row renders as «Удалённый пользователь».
  async getManyByIds(ids: readonly string[]): Promise<User[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select(USER_PUBLIC_COLUMNS)
      .from(users)
      .where(inArray(users.id, [...ids]));
    return rows.map(toUser);
  }

  async listAdmins(): Promise<User[]> {
    const rows = await this.db
      .select(USER_PUBLIC_COLUMNS)
      .from(users)
      .where(and(eq(users.isAdmin, true), isNull(users.deletedAt)));
    return rows.map(toUser);
  }

  // ===== Telegram =====

  async getTelegramLink(userId: string): Promise<TelegramLink | null> {
    const rows = await this.db
      .select({
        telegramUserId: users.telegramUserId,
        telegramUsername: users.telegramUsername,
        telegramFirstName: users.telegramFirstName,
        telegramPhotoUrl: users.telegramPhotoUrl,
        telegramAuthDate: users.telegramAuthDate,
        tgChatId: users.tgChatId,
        tgStartedAt: users.tgStartedAt,
        tgPairedAt: users.tgPairedAt,
        tgNotificationPrefs: users.tgNotificationPrefs,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const r = rows[0];
    if (!r || r.telegramUserId === null) return null;
    return {
      telegramUserId: r.telegramUserId,
      telegramUsername: r.telegramUsername ?? null,
      telegramFirstName: r.telegramFirstName ?? null,
      telegramPhotoUrl: r.telegramPhotoUrl ?? null,
      telegramAuthDate: r.telegramAuthDate ?? null,
      tgChatId: r.tgChatId ?? null,
      tgStartedAt: r.tgStartedAt ?? null,
      tgPairedAt: r.tgPairedAt ?? null,
      prefs: parseJsonCol<TelegramNotificationPrefs | null>(r.tgNotificationPrefs, null),
    };
  }

  async findUsersWithTelegram(userIds: readonly string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, [...userIds]), isNotNull(users.telegramUserId)));
    return new Set(rows.map((r) => r.id));
  }

  async findUserIdByTelegramUserId(telegramUserId: number): Promise<string | null> {
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.telegramUserId, telegramUserId))
      .limit(1);
    return rows[0]?.id ?? null;
  }

  async findUserIdByTelegramUsername(username: string): Promise<string | null> {
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    if (clean.length === 0) return null;
    const rows = await this.db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.telegramUsername}) = ${clean}`)
      .limit(1);
    return rows[0]?.id ?? null;
  }

  async saveTelegramLink(userId: string, input: TelegramLinkInput): Promise<void> {
    await this.db
      .update(users)
      .set({
        telegramUserId: input.telegramUserId,
        telegramUsername: input.telegramUsername,
        telegramFirstName: input.telegramFirstName,
        telegramPhotoUrl: input.telegramPhotoUrl,
        telegramAuthDate: input.telegramAuthDate,
        tgPairedAt: new Date(),
        // tg_chat_id и tg_started_at НЕ трогаем — приходят из webhook /start.
      })
      .where(eq(users.id, userId));
  }

  async clearTelegramLink(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({
        telegramUserId: null,
        telegramUsername: null,
        telegramFirstName: null,
        telegramPhotoUrl: null,
        telegramAuthDate: null,
        tgChatId: null,
        tgStartedAt: null,
        tgPairedAt: null,
        tgNotificationPrefs: null,
      })
      .where(eq(users.id, userId));
  }

  async updateTelegramPrefs(
    userId: string,
    prefs: TelegramNotificationPrefs,
  ): Promise<void> {
    // Merge с существующими через read-then-write. Атомарность не критична — это user-
    // preferences, конкурентный write такой же юзер делает только из одной вкладки.
    const current = await this.getTelegramLink(userId);
    const merged = { ...(current?.prefs ?? {}), ...prefs };
    await this.db
      .update(users)
      .set({ tgNotificationPrefs: merged })
      .where(eq(users.id, userId));
  }

  async markTelegramStarted(userId: string, chatId: number): Promise<void> {
    await this.db
      .update(users)
      .set({ tgChatId: chatId, tgStartedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async clearTelegramStarted(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({ tgStartedAt: null })
      .where(eq(users.id, userId));
  }

  async getDefaultNotificationPrefs(userId: string): Promise<import('../../domain/notifications/NotificationPrefs.js').NotificationPrefs | null> {
    const rows = await this.db
      .select({ prefs: users.defaultNotificationPrefs })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return parseJsonCol<NotificationPrefs | null>(rows[0]?.prefs, null);
  }

  async setDefaultNotificationPrefs(userId: string, prefs: import('../../domain/notifications/NotificationPrefs.js').NotificationPrefs): Promise<void> {
    await this.db
      .update(users)
      .set({ defaultNotificationPrefs: prefs })
      .where(eq(users.id, userId));
  }

  async getDefaultKanbanColors(userId: string): Promise<import('../../domain/kanban/KanbanSettings.js').KanbanDefaultColors | null> {
    const rows = await this.db
      .select({ colors: users.defaultKanbanColors })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return parseJsonCol<import('../../domain/kanban/KanbanSettings.js').KanbanDefaultColors | null>(
      rows[0]?.colors,
      null,
    );
  }

  async setDefaultKanbanColors(userId: string, colors: import('../../domain/kanban/KanbanSettings.js').KanbanDefaultColors): Promise<void> {
    await this.db
      .update(users)
      .set({ defaultKanbanColors: colors })
      .where(eq(users.id, userId));
  }

  async getUiPrefs(userId: string): Promise<UiPrefs | null> {
    const rows = await this.db
      .select({ prefs: users.uiPrefs })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return parseJsonCol<UiPrefs | null>(rows[0]?.prefs, null);
  }

  // Read-merge-write: bag расширяемый, частичный set не должен затирать чужие ключи.
  // Конкуренция не критична — это per-user preferences, пишутся из одной вкладки.
  async setUiPrefs(userId: string, prefs: UiPrefs): Promise<void> {
    const current = await this.getUiPrefs(userId);
    const merged = { ...(current ?? {}), ...prefs };
    await this.db.update(users).set({ uiPrefs: merged }).where(eq(users.id, userId));
  }

  async getSubscription(userId: string): Promise<Subscription | null> {
    const rows = await this.db
      .select({
        plan: users.plan,
        startedAt: users.subscriptionStartedAt,
        expiresAt: users.subscriptionExpiresAt,
      })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);
    const r = rows[0];
    if (!r) return null;
    return { plan: r.plan, startedAt: r.startedAt ?? null, expiresAt: r.expiresAt ?? null };
  }

  async setPlan(
    userId: string,
    plan: PlanId,
    startedAt: Date | null,
    expiresAt: Date | null,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({ plan, subscriptionStartedAt: startedAt, subscriptionExpiresAt: expiresAt })
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  }

  async getPrimeTrialUsedAt(userId: string): Promise<Date | null> {
    const rows = await this.db
      .select({ at: users.primeTrialUsedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return rows[0]?.at ?? null;
  }

  async markPrimeTrialUsed(userId: string, at: Date): Promise<void> {
    await this.db.update(users).set({ primeTrialUsedAt: at }).where(eq(users.id, userId));
  }
}

import type { User } from '@/domain/user/User';
import type { NotificationPrefs } from '@/domain/notifications/NotificationPrefs';
import type { KanbanDefaultColors } from '@/domain/kanban/KanbanSettings';
import type { UiPrefs } from '@/domain/user/UiPrefs';
import type {
  UpdateProfileInput,
  UserRepository,
} from '@/application/user/UserRepository';
import { HttpError, httpClient, type HttpClient } from './httpClient';

type UserDto = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  isAdmin?: boolean;
  locale?: string | null;
  createdAt: string;
};

function fromDto(dto: UserDto): User {
  return {
    id: dto.id,
    email: dto.email,
    displayName: dto.displayName,
    avatarUrl: dto.avatarUrl,
    isAdmin: dto.isAdmin ?? false,
    locale: dto.locale ?? null,
  };
}

function uiPrefsFromDto({ prefs }: { prefs?: unknown }): UiPrefs {
  // Защита от строкового JSON-значения колонки (старый сервер) — нормализуем в объект.
  let val: unknown = prefs;
  if (typeof val === 'string') {
    try {
      val = JSON.parse(val);
    } catch {
      return {};
    }
  }
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as UiPrefs) : {};
}

export class HttpUserRepository implements UserRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getCurrent(): Promise<User> {
    const { user } = await this.client.get<{ user: UserDto }>('/auth/me');
    return fromDto(user);
  }

  async updateProfile(input: UpdateProfileInput): Promise<User> {
    const { user } = await this.client.patch<{ user: UserDto }>('/auth/me', input);
    return fromDto(user);
  }

  async setLocale(locale: string): Promise<void> {
    await this.client.put<{ locale: string }>('/me/locale', { locale });
  }

  async uploadAvatar(file: File): Promise<User> {
    const form = new FormData();
    form.append('file', file);
    const data = await this.client.postFormData<{ user?: UserDto }>('/auth/me/avatar', form);
    if (!data?.user) {
      throw new Error('Не удалось загрузить аватар');
    }
    return fromDto(data.user);
  }

  async getDefaultNotificationPrefs(): Promise<NotificationPrefs> {
    const { prefs } = await this.client.get<{ prefs: NotificationPrefs }>('/me/notification-prefs');
    return prefs;
  }

  async setDefaultNotificationPrefs(prefs: NotificationPrefs): Promise<NotificationPrefs> {
    const { prefs: saved } = await this.client.put<{ prefs: NotificationPrefs }>('/me/notification-prefs', { prefs });
    return saved;
  }

  async applyDefaultNotificationPrefsToAll(): Promise<number> {
    const { applied } = await this.client.post<{ applied: number }>('/me/notification-prefs/apply-all', {});
    return applied;
  }

  async getDefaultKanbanColors(): Promise<KanbanDefaultColors> {
    const { colors } = await this.client.get<{ colors?: unknown }>('/me/kanban-colors');
    // Защита от строкового значения JSON-колонки (старый сервер): нормализуем в объект.
    let val: unknown = colors;
    if (typeof val === 'string') {
      try {
        val = JSON.parse(val);
      } catch {
        return {};
      }
    }
    return val && typeof val === 'object' && !Array.isArray(val) ? (val as KanbanDefaultColors) : {};
  }

  async setDefaultKanbanColors(colors: KanbanDefaultColors): Promise<KanbanDefaultColors> {
    const { colors: saved } = await this.client.put<{ colors?: KanbanDefaultColors }>(
      '/me/kanban-colors',
      { colors },
    );
    return saved ?? {};
  }

  async getUiPrefs(): Promise<UiPrefs> {
    // Own edits drop the cached prefs at once; a kept copy (another device changed them) is
    // replaced as soon as the fresh one arrives.
    const dto = await this.client.get<{ prefs?: unknown }>('/me/ui-prefs', { swr: true });
    return uiPrefsFromDto(dto);
  }

  peekUiPrefs(): UiPrefs | null {
    const dto = this.client.peek<{ prefs?: unknown }>('/me/ui-prefs');
    return dto ? uiPrefsFromDto(dto) : null;
  }

  async setUiPrefs(prefs: UiPrefs): Promise<UiPrefs> {
    const { prefs: saved } = await this.client.put<{ prefs?: UiPrefs }>('/me/ui-prefs', { prefs });
    return saved ?? {};
  }
}

// Утилита экспортируется чтобы AuthProvider мог достучаться к 401 без двойного дублирования
export { HttpError };

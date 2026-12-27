import type { User } from '@/domain/user/User';
import {
  InvalidCredentialsError,
  UserEmailAlreadyExistsError,
} from '@/domain/user/errors';
import type {
  AuthRepository,
  LoginInput,
  RegisterInput,
} from '@/application/auth/AuthRepository';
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

export class HttpAuthRepository implements AuthRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async register(input: RegisterInput): Promise<User> {
    try {
      const { user } = await this.client.post<{ user: UserDto }>('/auth/register', input);
      return fromDto(user);
    } catch (err) {
      if (err instanceof HttpError && err.status === 409) {
        throw new UserEmailAlreadyExistsError(input.email);
      }
      throw err;
    }
  }

  async login(input: LoginInput): Promise<User> {
    try {
      const { user } = await this.client.post<{ user: UserDto }>('/auth/login', input);
      return fromDto(user);
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) {
        throw new InvalidCredentialsError();
      }
      throw err;
    }
  }

  async logout(): Promise<void> {
    await this.client.post<void>('/auth/logout');
  }

  async startImpersonation(userId: string): Promise<void> {
    await this.client.post<void>(`/auth/impersonate/${encodeURIComponent(userId)}`);
  }

  async stopImpersonation(): Promise<void> {
    await this.client.post<void>('/auth/impersonation/stop');
  }

  async requestPasswordReset(email: string): Promise<void> {
    // Сервер отвечает 202 без тела и для существующего, и для отсутствующего email.
    await this.client.post<void>('/auth/password-reset/request', { email });
  }

  async resetPassword(token: string, password: string): Promise<void> {
    await this.client.post<void>('/auth/password-reset/confirm', { token, password });
  }

  async getCurrentOrNull(): Promise<User | null> {
    try {
      const { user, impersonatedBy } = await this.client.get<{
        user: UserDto;
        impersonatedBy?: { id: string; displayName: string } | null;
      }>('/auth/me', { timeoutMs: 12000 });
      return { ...fromDto(user), impersonatedBy: impersonatedBy ?? null };
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) return null;
      throw err;
    }
  }
}

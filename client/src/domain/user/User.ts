export type User = {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  // Системный admin/root: открывает раздел /admin и глобальный доступ.
  readonly isAdmin: boolean;
  // Язык интерфейса, выбранный пользователем (код из lib/i18n/locales); null — ещё не выбирал.
  readonly locale: string | null;
  // Администратор вошёл от имени этого пользователя (админка → «Войти как»). Только в /auth/me.
  readonly impersonatedBy?: { readonly id: string; readonly displayName: string } | null;
};

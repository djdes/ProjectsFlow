import { isLocale, LOCALE_STORAGE_KEY, type Locale } from './locales';

// The choice lives in localStorage, because the page head needs it before the app starts, and in
// the account (users.locale). `pending`: chosen in this tab before signing in, so it wins over the
// account once.
const PENDING_KEY = 'pf-locale-pending';

/** The language this browser asks for; differs from LOCALE when its catalog did not load. */
export function storedLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Remember the language and restart the page in it. Returns false when it cannot be remembered. */
export function applyLocale(locale: Locale): boolean {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    if (localStorage.getItem(LOCALE_STORAGE_KEY) !== locale) return false;
  } catch {
    return false;
  }
  location.reload();
  return true;
}

export function markPending(locale: Locale): void {
  try {
    sessionStorage.setItem(PENDING_KEY, locale);
  } catch { /* the choice then lives until the page is closed */ }
}

export function pendingLocale(): Locale | null {
  try {
    const value = sessionStorage.getItem(PENDING_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearPending(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch { /* nothing was stored */ }
}

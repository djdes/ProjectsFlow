import { DEFAULT_LOCALE, isLocale, LOCALE_STORAGE_KEY, type Locale } from './locales';

// The choice lives in localStorage, because the page head needs it before the app starts, and in
// the account (users.locale). `pending`: chosen in this tab before signing in, so it wins over the
// account once.
const PENDING_KEY = 'pf-locale-pending';

/**
 * Pure helper matching browser language preferences (`navigator.languages || [navigator.language]`)
 * against the locales offered in this build (matching exact tag or primary subtag, e.g. `en-US` → `en`).
 * Stops at Russian (`DEFAULT_LOCALE`) when encountered first so Russian browsers never fall through
 * to a secondary language when `offered` omits `'ru'` (as `window.__PF_LOCALES__` does).
 */
export function detectBrowserLocale(
  languages: readonly (string | null | undefined)[] | null | undefined,
  offered: readonly string[],
): Locale | null {
  if (!languages || languages.length === 0 || offered.length === 0) return null;
  const offeredSet = new Set(offered.map((code) => code.trim().toLowerCase()));
  for (const entry of languages) {
    if (typeof entry !== 'string') continue;
    const clean = entry.trim().toLowerCase().replace(/_/g, '-');
    if (!clean) continue;
    const primary = clean.split('-')[0] ?? '';
    if (clean === DEFAULT_LOCALE || primary === DEFAULT_LOCALE) {
      return offeredSet.has(DEFAULT_LOCALE) ? DEFAULT_LOCALE : null;
    }
    if (offeredSet.has(clean) && isLocale(clean)) return clean;
    if (offeredSet.has(primary) && isLocale(primary)) return primary;
  }
  return null;
}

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

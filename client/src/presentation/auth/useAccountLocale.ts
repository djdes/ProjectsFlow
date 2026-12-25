import { useEffect } from 'react';
import type { User } from '@/domain/user/User';
import { useContainer } from '@/infrastructure/di/container';
import { applyLocale, clearPending, pendingLocale, storedLocale } from '@/lib/i18n/choice';
import { isLocale } from '@/lib/i18n/locales';
import { LOCALE, OFFERED_LOCALES } from '@/lib/i18n/runtime';

/**
 * Language of the signed-in user. A choice made on the sign-in screen goes to the account; otherwise
 * the account's language comes to this device. An administrator inside someone else's account keeps
 * their own language and changes nothing there.
 */
export function useAccountLocale(user: User | null): void {
  const { userRepository } = useContainer();
  const id = user?.id;
  const saved = user?.locale;
  const foreign = Boolean(user?.impersonatedBy);
  useEffect(() => {
    if (!id || foreign) return;
    const chosen = pendingLocale();
    if (chosen) {
      // Not saved (no network) — it stays pending until the next load of this tab.
      if (chosen === saved) clearPending();
      else void userRepository.setLocale(chosen).then(clearPending, () => undefined);
      return;
    }
    // Already asked for but not applied: the catalog did not load, another reload would not help.
    if (isLocale(saved) && saved !== LOCALE && saved !== storedLocale() && OFFERED_LOCALES.includes(saved)) applyLocale(saved);
  }, [id, saved, foreign, userRepository]);
}

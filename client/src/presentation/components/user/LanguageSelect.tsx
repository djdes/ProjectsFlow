import { useState } from 'react';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import { useAuth } from '@/presentation/auth/AuthProvider';
import { applyLocale, markPending } from '@/lib/i18n/choice';
import { LOCALE_NAMES, type Locale } from '@/lib/i18n/locales';
import { LOCALE, OFFERED_LOCALES } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';

/** Interface language: a native list — type-ahead on desktop, the system picker on a phone. */
export function LanguageSelect({ className }: { className?: string }): React.ReactElement | null {
  const { userRepository } = useContainer();
  const { user } = useAuth();
  const [value, setValue] = useState<Locale>(LOCALE);
  if (OFFERED_LOCALES.length < 2) return null;

  const choose = async (next: Locale): Promise<void> => {
    setValue(next);
    try {
      if (!user) markPending(next);
      else if (!user.impersonatedBy) await userRepository.setLocale(next);
      if (applyLocale(next)) return;
      toast.error('Браузер не даёт сохранить выбор языка');
    } catch {
      toast.error('Не удалось сохранить язык');
    }
    setValue(LOCALE);
  };

  return (
    <select
      aria-label="Язык интерфейса"
      value={value}
      onChange={(event) => void choose(event.target.value as Locale)}
      className={cn(
        'h-11 max-w-48 cursor-pointer rounded-lg bg-transparent px-2 text-sm text-foreground hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8',
        className,
      )}
    >
      {OFFERED_LOCALES.map((locale) => (
        <option key={locale} value={locale} lang={locale} className="bg-background text-foreground">
          {LOCALE_NAMES[locale]}
        </option>
      ))}
    </select>
  );
}

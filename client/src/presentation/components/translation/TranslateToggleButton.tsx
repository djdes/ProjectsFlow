import { useEffect, useRef, useState } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import type { TranslationResult } from '@/application/translation/TranslationRepository';
import { toast } from '@/components/ui/sonner';
import { LOCALE } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';

type Props = {
  /** Source text used as the local cache key alongside targetLocale. */
  sourceText: string;
  /** Target locale code; defaults to the active interface language. */
  targetLocale?: string;
  /** Calls the server translation endpoint on cache miss. */
  onTranslate: (targetLocale: string) => Promise<TranslationResult>;
  /** Receives translated markdown when toggled on, or null when showing original. */
  onTranslatedChange: (translatedText: string | null) => void;
  /** Controlled active flag (optional) — keeps external "Оригинал" controls in sync. */
  showingTranslated?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
};

/**
 * 1-click translate toggle button with local per-(text, locale) memoization
 * so switching between original and translated text is instant.
 */
export function TranslateToggleButton({
  sourceText,
  targetLocale = LOCALE,
  onTranslate,
  onTranslatedChange,
  showingTranslated: controlledShowing,
  disabled = false,
  compact = false,
  className,
}: Props): React.ReactElement | null {
  const trimmed = sourceText.trim();
  const cacheKey = `${targetLocale}\0${trimmed}`;
  const [cache, setCache] = useState<Readonly<Record<string, string>>>({});
  const [internalShowing, setInternalShowing] = useState(false);
  const [loading, setLoading] = useState(false);

  const showing = controlledShowing ?? internalShowing;
  const onTranslatedChangeRef = useRef(onTranslatedChange);
  const prevCacheKeyRef = useRef(cacheKey);

  useEffect(() => {
    onTranslatedChangeRef.current = onTranslatedChange;
  }, [onTranslatedChange]);

  // Reset active translation view whenever the underlying text or target locale changes.
  useEffect(() => {
    if (prevCacheKeyRef.current === cacheKey) return;
    prevCacheKeyRef.current = cacheKey;
    setInternalShowing(false);
    onTranslatedChangeRef.current(null);
  }, [cacheKey]);

  if (trimmed.length === 0) return null;

  const handleClick = async (): Promise<void> => {
    if (loading || disabled) return;

    if (showing) {
      setInternalShowing(false);
      onTranslatedChange(null);
      return;
    }

    const cached = cache[cacheKey];
    if (cached !== undefined) {
      setInternalShowing(true);
      onTranslatedChange(cached);
      return;
    }

    setLoading(true);
    try {
      const result = await onTranslate(targetLocale);
      setCache((prev) => ({ ...prev, [cacheKey]: result.translatedText }));
      setInternalShowing(true);
      onTranslatedChange(result.translatedText);
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : 'Попробуйте позже';
      toast.error(`Не удалось перевести: ${detail}`);
    } finally {
      setLoading(false);
    }
  };

  const label = loading ? 'Перевод…' : showing ? 'Показать оригинал' : 'Перевести';

  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={() => void handleClick()}
      aria-busy={loading}
      aria-pressed={showing}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:opacity-40',
        compact ? 'px-1.5 py-0.5 text-2xs' : 'h-8 px-2 text-xs',
        showing && 'text-foreground',
        className,
      )}
    >
      {loading ? (
        <Loader2 className={cn('shrink-0 motion-safe:animate-spin', compact ? 'size-3' : 'size-3.5')} />
      ) : (
        <Languages className={cn('shrink-0', compact ? 'size-3' : 'size-3.5')} />
      )}
      <span>{label}</span>
    </button>
  );
}

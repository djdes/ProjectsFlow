// Языки интерфейса (users.locale, db/197). Порядок списка фиксирован; NULL в БД = язык не выбран.
export const LOCALES = [
  'ru', 'en', 'be', 'kk', 'ky', 'uz', 'tg', 'tk', 'hy', 'az', 'ka', 'uk', 'ro', 'bg', 'hr', 'cs',
  'da', 'nl', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'ga', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'sk',
  'sl', 'es', 'sv', 'nb', 'is', 'sr', 'bs', 'mk', 'sq',
] as const;

export type Locale = (typeof LOCALES)[number];

const LOCALE_SET: ReadonlySet<string> = new Set<string>(LOCALES);

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && LOCALE_SET.has(value);
}

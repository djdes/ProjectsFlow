/** Interface languages: CIS, Europe and English. The same list lives in server/src/domain/user/locales.ts. */
export const LOCALE_NAMES = {
  ru: 'Русский', en: 'English', be: 'Беларуская', kk: 'Қазақша', ky: 'Кыргызча', uz: 'Oʻzbekcha', tg: 'Тоҷикӣ',
  tk: 'Türkmençe', hy: 'Հայերեն', az: 'Azərbaycanca', ka: 'ქართული', uk: 'Українська', ro: 'Română',
  bg: 'Български', hr: 'Hrvatski', cs: 'Čeština', da: 'Dansk', nl: 'Nederlands', et: 'Eesti', fi: 'Suomi',
  fr: 'Français', de: 'Deutsch', el: 'Ελληνικά', hu: 'Magyar', ga: 'Gaeilge', it: 'Italiano', lv: 'Latviešu',
  lt: 'Lietuvių', mt: 'Malti', pl: 'Polski', pt: 'Português', sk: 'Slovenčina', sl: 'Slovenščina', es: 'Español',
  sv: 'Svenska', nb: 'Norsk bokmål', is: 'Íslenska', sr: 'Српски', bs: 'Bosanski', mk: 'Македонски', sq: 'Shqip',
} as const;

export type Locale = keyof typeof LOCALE_NAMES;
export const LOCALES = Object.keys(LOCALE_NAMES) as Locale[];
export const DEFAULT_LOCALE: Locale = 'ru';
/** Read by the inline script in the page head (client/i18n/vitePlugin.ts) before the app starts. */
export const LOCALE_STORAGE_KEY = 'pf-locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.hasOwn(LOCALE_NAMES, value);
}

import { createElement, Fragment, type ReactNode } from 'react';
import { DEFAULT_LOCALE, isLocale, LOCALES, type Locale } from './locales';

// Source texts stay Russian. At build time client/i18n/vitePlugin.ts turns every Russian literal
// into t()/tx() with a message id; the catalog of the chosen language is a classic script in the
// page head, so it is already here when the first module (and its module-level texts) runs.
// Changing the language reloads the page. Hand-written code uses only `plural`, `LOCALE`,
// `INTL_LOCALE` and `OFFERED_LOCALES`.

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;
export type Catalog = { readonly locale: string; readonly messages: Readonly<Record<string, string | PluralForms>>; readonly server?: Readonly<Record<string, string>> };

const { __PF_I18N__: loaded, __PF_LOCALES__: translated } = globalThis as { __PF_I18N__?: Catalog; __PF_LOCALES__?: string[] };
/** Languages to offer: Russian and those with a catalog in this build. */
export const OFFERED_LOCALES: readonly Locale[] = LOCALES.filter((locale) => locale === DEFAULT_LOCALE || translated?.includes(locale));
let messages: Catalog['messages'] = {};
let server: Readonly<Record<string, string>> = {};
let serverPatterns: Array<[RegExp, string]> | null = null;
export let LOCALE: Locale = DEFAULT_LOCALE;
/** For Intl.* formatters: en-GB keeps day-month order and 24 hours, as in the rest of the product. */
export let INTL_LOCALE = 'ru-RU';
let rules = new Intl.PluralRules('ru');

export function applyCatalog(catalog: Catalog | undefined): void {
  LOCALE = catalog && isLocale(catalog.locale) ? catalog.locale : DEFAULT_LOCALE;
  messages = catalog && LOCALE === catalog.locale ? catalog.messages : {};
  server = catalog && LOCALE === catalog.locale ? (catalog.server ?? {}) : {};
  serverPatterns = null;
  INTL_LOCALE = LOCALE === 'ru' ? 'ru-RU' : LOCALE === 'en' ? 'en-GB' : LOCALE;
  rules = new Intl.PluralRules(LOCALE);
}
applyCatalog(loaded);

const PLACEHOLDER = /\{(\d+)\}/;

function lookup(id: string, source: string): string {
  const found = messages[id];
  return typeof found === 'string' ? found : source;
}

/** Text with optional {0}, {1}… values. */
export function t(id: string, source: string, args?: readonly unknown[]): string {
  const text = lookup(id, source);
  if (!args) return text;
  return text.split(PLACEHOLDER).map((part, i) => (i % 2 ? String(args[Number(part)]) : part)).join('');
}

/** An error text that came from the server in Russian; an unknown one stays as it is. */
export function serverText(text: string): string {
  if (Object.hasOwn(server, text)) return server[text]!;
  serverPatterns ??= Object.entries(server)
    .filter(([source]) => PLACEHOLDER.test(source))
    .map(([source, translation]) => [
      new RegExp(`^${source.split(PLACEHOLDER).map((part, i) => (i % 2 ? '([\\s\\S]*?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`),
      translation,
    ]);
  for (const [pattern, translation] of serverPatterns) {
    const values = pattern.exec(text);
    if (values) return translation.split(PLACEHOLDER).map((part, i) => (i % 2 ? values[Number(part) + 1] : part)).join('');
  }
  return text;
}

/** The same for JSX children: values may be elements, and the translation may reorder them. */
export function tx(id: string, source: string, args: readonly ReactNode[], lead = '', trail = ''): ReactNode {
  const parts: ReactNode[] = lookup(id, source).split(PLACEHOLDER).map((part, i) => (i % 2 ? args[Number(part)] : part));
  if (lead) parts.unshift(lead);
  if (trail) parts.push(trail);
  const plain = parts.every((part) => part == null || typeof part !== 'object');
  if (plain) return parts.map((part) => (part == null || typeof part === 'boolean' ? '' : String(part))).join('');
  return createElement(Fragment, null, ...parts);
}

/**
 * The word for a count, without the number: `${n} ${plural(n, 'задача', 'задачи', 'задач')}`.
 * The three forms must be literals: the build reads them and adds the message id.
 */
export function plural(n: number, one: string, few: string, many: string, id?: string): string {
  const forms = id === undefined ? undefined : messages[id];
  if (forms && typeof forms === 'object') {
    const form = forms[rules.select(n)] ?? forms.other;
    if (form !== undefined) return form;
  }
  const mod10 = Math.abs(n) % 10;
  const mod100 = Math.abs(n) % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

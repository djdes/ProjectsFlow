import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { idOf, SERVER } from './transform.ts';

// client/i18n/catalogs/<locale>.json: Russian source text → translation. A plural message is keyed
// «задача|задачи|задач» and holds the CLDR forms of the language: { "one": …, "other": … }.

export type Translation = string | Record<string, string>;
export type SourceCatalog = Record<string, Translation>;

export const CATALOG_DIR = path.resolve(import.meta.dirname, 'catalogs');

export function readCatalog(locale: string): SourceCatalog {
  return JSON.parse(readFileSync(path.join(CATALOG_DIR, `${locale}.json`), 'utf8')) as SourceCatalog;
}

export function catalogLocales(): string[] {
  return readdirSync(CATALOG_DIR).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5)).sort();
}

/** The script the page loads: a text not translated yet falls back to English, then to Russian. */
export function catalogScript(locale: string): string {
  const messages: Record<string, Translation> = {};
  const server: Record<string, string> = {};
  const layers = locale !== 'en' && catalogLocales().includes('en') ? ['en', locale] : [locale];
  for (const layer of layers) {
    for (const [key, value] of Object.entries(readCatalog(layer))) {
      if (key.endsWith(SERVER)) {
        if (typeof value === 'string') server[key.slice(0, -SERVER.length)] = value;
        continue;
      }
      // English plural forms under another language's rules would pick the wrong word.
      if (layer !== locale && typeof value === 'object') messages[idOf(key)] = { other: value['other'] ?? '' };
      else messages[idOf(key)] = value;
    }
  }
  return `window.__PF_I18N__=${JSON.stringify({ locale, messages, server })};`;
}

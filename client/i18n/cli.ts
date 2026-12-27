import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CATALOG_DIR, catalogLocales, readCatalog, type SourceCatalog, type Translation } from './catalogs.ts';
import { idOf, isTranslatable, serverMessages, transform, type Message } from './transform.ts';

// npm run i18n -- status                  coverage of every language
// npm run i18n -- missing <locale> <dir> [size]  untranslated messages in numbered batches: <dir>/1.json…
// npm run i18n -- merge <locale> <dir>    add <dir>/1.out.json… ({ number: translation }) after checking them
// npm run i18n -- check                   placeholders, plural forms, id collisions (CI)
// npm run i18n -- prune                   drop translations of texts that no longer exist

export type Source = { plural: boolean; where: string[] };
const root = path.resolve(import.meta.dirname, '..');

export function collect(): Map<string, Source> {
  const files = (cwd: string): string[] =>
    execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src'], { cwd, encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((file) => file && existsSync(path.join(cwd, file)));
  const all = new Map<string, Source>();
  const server = path.resolve(root, '../server');
  const found: Array<[string, readonly Message[]]> = [
    ...files(root).map((file) => path.join(root, file)).filter(isTranslatable).map((full): [string, readonly Message[]] =>
      [path.relative(root, full).replaceAll('\\', '/'), transform(readFileSync(full, 'utf8'), full)?.messages ?? []]),
    ...files(server).filter((file) => /^src\/(domain|application|presentation)\/.*\.ts$/.test(file) && !/\.test\.|telegram|mailing/i.test(file)).map((file): [string, readonly Message[]] =>
      [`server/${file}`, serverMessages(readFileSync(path.join(server, file), 'utf8'), file)]),
  ];
  for (const [file, messages] of found) {
    for (const { key, plural, line } of messages) {
      const entry = all.get(key) ?? { plural, where: [] };
      entry.where.push(`${file}:${line}`);
      all.set(key, entry);
    }
  }
  return all;
}

const placeholders = (text: string): string => (text.match(/\{\d+\}/g) ?? []).sort().join();

/** Markers such as <!-- ralph-answer … --> are read by programs. */
const comments = (text: string): string => (text.match(/<!--[\s\S]*?-->/g) ?? []).join();

export function problem(locale: string, key: string, plural: boolean, value: Translation | undefined): string | null {
  if (plural) {
    if (typeof value !== 'object' || value === null) return 'plural forms expected';
    const needed = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    const absent = needed.filter((form) => !value[form]?.trim());
    return absent.length > 0 ? `no plural form: ${absent.join(', ')}` : null;
  }
  if (typeof value !== 'string' || !value.trim()) return 'text expected';
  if (comments(value) !== comments(key)) return 'a service marker <!-- … --> was changed';
  return placeholders(value) === placeholders(key) ? null : `placeholders differ: ${value}`;
}

export const save = (locale: string, catalog: SourceCatalog): void => {
  const sorted = Object.fromEntries(Object.entries(catalog).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  writeFileSync(path.join(CATALOG_DIR, `${locale}.json`), `${JSON.stringify(sorted, null, 1)}\n`);
};

function main([command, locale = '', ...rest]: string[]): void {
  const source = collect();
  const known = catalogLocales();
  const catalog = known.includes(locale) ? readCatalog(locale) : {};
  if (command === 'status') {
    console.log(`messages: ${source.size}`);
    for (const code of known) {
      const have = readCatalog(code);
      console.log(`${code}: ${[...source.keys()].filter((key) => Object.hasOwn(have, key)).length}`);
    }
  } else if (command === 'missing') {
    const dir = rest[0]!;
    const size = Number(rest[1] ?? 600);
    const list = [...source].filter(([key]) => !Object.hasOwn(catalog, key));
    mkdirSync(dir, { recursive: true });
    for (let from = 0; from < list.length; from += size) {
      // One message per line: number, source text (plural forms as an array), the file it is used in.
      const rows = list.slice(from, from + size).map(([key, { plural, where }], i) =>
        `${JSON.stringify(String(from + i))}: ${JSON.stringify([plural ? key.split('|') : key, where[0]!.replace(/^src\/(presentation\/)?|:\d+$/g, '')])}`);
      writeFileSync(path.join(dir, `${from / size + 1}.json`), `{\n${rows.join(',\n')}\n}\n`);
    }
    console.log(`${locale}: ${list.length} missing, ${Math.ceil(list.length / size)} batches`);
  } else if (command === 'merge') {
    let added = 0;
    const rejected: string[] = [];
    const dir = rest[0]!;
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.out.json'))) {
      const asked = JSON.parse(readFileSync(path.join(dir, file.replace('.out.json', '.json')), 'utf8')) as Record<string, [string | string[], string]>;
      const answers = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as SourceCatalog;
      const silent = Object.keys(asked).filter((number) => !Object.hasOwn(answers, number));
      if (silent.length > 0) rejected.push(`${file}: no answer for ${silent.join(', ')}`);
      for (const [number, value] of Object.entries(answers)) {
        const text = asked[number]?.[0];
        const key = Array.isArray(text) ? text.join('|') : (text ?? `#${number}`);
        const entry = source.get(key);
        const why = entry ? problem(locale, key, entry.plural, value) : 'unknown source text';
        if (why) rejected.push(`${JSON.stringify(key)}: ${why}`);
        else {
          catalog[key] = value;
          added += 1;
        }
      }
    }
    save(locale, catalog);
    console.log(`${locale}: ${added} added, ${rejected.length} rejected`);
    if (rejected.length > 0) console.log(rejected.join('\n'));
  } else if (command === 'prune') {
    for (const code of known) save(code, Object.fromEntries(Object.entries(readCatalog(code)).filter(([key]) => source.has(key))));
  } else if (command === 'check') {
    const errors: string[] = [];
    const ids = new Map<string, string>();
    for (const key of source.keys()) {
      const other = ids.get(idOf(key));
      if (other !== undefined) errors.push(`id collision: ${JSON.stringify(other)} / ${JSON.stringify(key)}`);
      ids.set(idOf(key), key);
    }
    for (const code of known) {
      for (const [key, value] of Object.entries(readCatalog(code))) {
        const why = problem(code, key, source.get(key)?.plural ?? typeof value === 'object', value);
        if (why) errors.push(`${code} ${JSON.stringify(key)}: ${why}`);
      }
    }
    console.log(errors.length > 0 ? errors.join('\n') : `ok: ${source.size} messages, ${known.length} languages`);
    if (errors.length > 0) process.exitCode = 1;
  } else throw new Error(`unknown command: ${command}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2));

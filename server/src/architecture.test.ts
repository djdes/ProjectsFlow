import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Границы слоёв Clean Architecture: зависимости смотрят только внутрь.
// domain ← application ← infrastructure/presentation; composition root (index.ts, composition/*)
// собирает всё вместе. Тесты (*.test.ts) не проверяются: им можно подставлять реальные адаптеры.
// Если application нужна инфраструктура, заведите порт (интерфейс) в application и реализуйте его
// в infrastructure — как application/ports/RateLimiter.ts или application/chat/ChatEventPublisher.ts.

const SRC = dirname(fileURLToPath(import.meta.url));
const DB_DIR = resolve(SRC, '../../db');
const FORBIDDEN: Record<string, readonly string[]> = {
  domain: ['application', 'infrastructure', 'presentation', 'composition'],
  application: ['infrastructure', 'presentation', 'composition'],
  presentation: ['infrastructure'],
  infrastructure: ['presentation'],
};
// Frozen legacy duplicate numeric prefixes in db/ (never add new ones).
const LEGACY_DUPLICATE_MIGRATION_PREFIXES = new Set(['016', '082', '099', '101']);

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

const layerOf = (absPath: string): string => relative(SRC, absPath).split(sep)[0] ?? '';

// import … from '…', export … from '…', import '…', import('…')
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;

test('domain и application не импортируют внешние слои', () => {
  const violations: string[] = [];
  for (const [layer, forbidden] of Object.entries(FORBIDDEN)) {
    for (const file of listSources(join(SRC, layer))) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(SPECIFIER)) {
        const specifier = match[1]!;
        if (!specifier.startsWith('.')) continue;
        const target = layerOf(resolve(dirname(file), specifier));
        if (forbidden.includes(target)) {
          violations.push(`${relative(SRC, file).split(sep).join('/')} → ${specifier}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], `Импорты через границу слоя:\n${violations.join('\n')}`);
});

test('db/ не содержит новых дублирующихся числовых префиксов миграций', () => {
  const files = readdirSync(DB_DIR).filter((name) => name.endsWith('.sql')).sort();
  const byPrefix = new Map<string, string[]>();
  for (const file of files) {
    const match = /^(\d+)_/.exec(file);
    assert.ok(match, `Миграция без числового префикса: ${file}`);
    const prefix = match[1]!;
    const list = byPrefix.get(prefix) ?? [];
    list.push(file);
    byPrefix.set(prefix, list);
  }
  const unexpectedDuplicates = [...byPrefix.entries()]
    .filter(([prefix, list]) => list.length > 1 && !LEGACY_DUPLICATE_MIGRATION_PREFIXES.has(prefix))
    .map(([prefix, list]) => `${prefix}: ${list.join(', ')}`);
  assert.deepEqual(
    unexpectedDuplicates,
    [],
    `Найдены новые дублирующиеся числовые префиксы миграций в db/:\n${unexpectedDuplicates.join('\n')}`,
  );
});

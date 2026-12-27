import assert from 'node:assert/strict';
import test from 'node:test';
import type { Source } from './cli.ts';
import { batches, missingSummary, orderLocales, parseAnswer, parseCliArgs, wrong } from './translate.ts';

test('wrong() accepts valid translations across scripts and plural forms', () => {
  assert.equal(wrong('en', 'Удалить {0} из {1}', false, 'Delete {0} of {1}'), null);
  assert.equal(wrong('en', 'AI временно недоступен ⟨server⟩', false, 'AI is temporarily unavailable'), null);
  assert.equal(wrong('en', 'Аномалия: {0} = {1} (база {2}±{3}, >{4}σ) ⟨server⟩', false, 'Anomaly: {0} = {1} (baseline {2}±{3}, >{4}σ)'), null);
  assert.equal(wrong('en', 'задача|задачи|задач', true, { one: 'task', other: 'tasks' }), null);
  assert.equal(wrong('pl', 'задача|задачи|задач', true, { one: 'zadanie', few: 'zadania', many: 'zadań', other: 'zadania' }), null);
  assert.equal(wrong('uk', 'Создать задачу', false, 'Створити завдання'), null);
  assert.equal(wrong('el', 'Сохранить', false, 'Αποθήκευση'), null);
  assert.equal(wrong('hy', 'Сохранить', false, 'Պահպանել'), null);
  assert.equal(wrong('ka', 'Сохранить', false, 'შენახვა'), null);
});

test('wrong() rejects Cyrillic in non-Cyrillic locales and Russian-only letters in other Cyrillic locales', () => {
  assert.match(wrong('en', 'Сохранить', false, 'Сохранить') ?? '', /cyrillic/i);
  assert.match(wrong('de', 'Открыть задачу', false, 'Öffnen задачу') ?? '', /cyrillic/i);
  assert.match(wrong('el', 'Сохранить', false, 'Αποθήκευση задача') ?? '', /cyrillic/i);
  assert.match(wrong('uk', 'Выбрать элемент', false, 'Выбрать елемент') ?? '', /foreign cyrillic/i);
  assert.match(wrong('be', 'Создать список', false, 'Стварыць список') ?? '', /foreign cyrillic/i);
  assert.match(wrong('sr', 'Удалить задачу', false, 'Удалить задатак') ?? '', /foreign cyrillic/i);
});

test('wrong() rejects unexpected foreign scripts not present in source', () => {
  assert.match(wrong('en', 'Сохранить', false, 'Save 任务') ?? '', /foreign letter/i);
  assert.match(wrong('de', 'Удалить', false, 'Löschen مرحبا') ?? '', /foreign letter/i);
  assert.match(wrong('en', 'Ошибка', false, 'Error Ω') ?? '', /foreign letter/i);
  assert.match(wrong('uk', 'Ошибка', false, 'Помилка 任务') ?? '', /foreign letter/i);
});

test('wrong() rejects placeholder, service marker, plural, and hint leaks', () => {
  assert.ok(wrong('en', 'Удалить {0} из {1}', false, 'Delete {0}'));
  assert.ok(wrong('en', 'Ответ <!-- ralph-answer -->', false, 'Answer <!-- other -->'));
  assert.match(wrong('en', 'Исполнитель ⟨worker role⟩', false, 'Assignee ⟨worker role⟩') ?? '', /hint/i);
  assert.match(wrong('en', 'Ошибка ⟨server⟩', false, 'Error ⟨server⟩') ?? '', /hint/i);
  assert.match(wrong('en', 'задача|задачи|задач', true, 'tasks') ?? '', /plural/i);
  assert.match(wrong('en', 'задача|задачи|задач', true, ['task', 'tasks'] as unknown as Record<string, string>) ?? '', /plural/i);
  assert.match(wrong('en', 'задача|задачи|задач', true, { one: 'task', other: 'tasks', weird: 'x' }) ?? '', /unknown plural/i);
  assert.match(wrong('en', 'задача|задачи|задач', true, { one: '{0} task', other: '{0} tasks' }) ?? '', /placeholders/i);
  assert.ok(wrong('pl', 'задача|задачи|задач', true, { one: 'zadanie', other: 'zadań' }));
});

test('batches() splits by max item count and character budget', () => {
  assert.deepEqual(batches([], 10, 100), []);
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2, 10_000), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(
    batches(['aaaa', 'bbbb', 'cccc', 'dd'], 10, 12, (item) => item.length),
    [['aaaa', 'bbbb', 'cccc'], ['dd']],
  );
  // Single oversized item still makes progress in its own batch.
  assert.deepEqual(
    batches(['0123456789', 'a'], 10, 5, (item) => item.length),
    [['0123456789'], ['a']],
  );
});

test('parseAnswer() parses plain JSON, fenced code blocks, and prose-wrapped JSON', () => {
  assert.deepEqual(parseAnswer('{"0":"Save","1":{"one":"task","other":"tasks"}}'), {
    '0': 'Save',
    '1': { one: 'task', other: 'tasks' },
  });
  assert.deepEqual(parseAnswer('\uFEFF```json\n{"0": "Delete"}\n```'), { '0': 'Delete' });
  assert.deepEqual(parseAnswer('Here is your translation:\n{"0": "Open"}\nHope this helps!'), { '0': 'Open' });

  assert.throws(() => parseAnswer(''), /Empty/);
  assert.throws(() => parseAnswer('["not", "an", "object"]'), /Expected a JSON object/);
  assert.throws(() => parseAnswer('plain text without braces'), /Invalid JSON/);
});

test('missingSummary() computes totalMessages, per-locale counts, and totalMissing', () => {
  const source = new Map<string, Source>([
    ['Сохранить', { plural: false, where: ['src/A.tsx:1'] }],
    ['Удалить', { plural: false, where: ['src/A.tsx:2'] }],
    ['задача|задачи|задач', { plural: true, where: ['src/A.tsx:3'] }],
  ]);
  const catalogs = {
    en: {
      Сохранить: 'Save',
      Удалить: 'Delete',
      'задача|задачи|задач': { one: 'task', other: 'tasks' },
      'Устаревший ключ': 'Stale key',
    },
    de: {
      Сохранить: 'Speichern',
    },
  };

  assert.deepEqual(missingSummary(source, catalogs, ['en', 'de', 'fr']), {
    totalMessages: 3,
    locales: [
      { locale: 'en', translated: 3, missing: 0 },
      { locale: 'de', translated: 1, missing: 2 },
      { locale: 'fr', translated: 0, missing: 3 },
    ],
    totalMissing: 5,
  });
});

test('parseCliArgs() parses flags, defaults to --existing, and validates inputs', () => {
  assert.deepEqual(parseCliArgs([]), {
    existing: true,
    all: false,
    locales: [],
    statusJson: false,
    prune: false,
    dryRun: false,
    batchSize: 80,
    concurrency: 3,
    maxRetries: 2,
  });

  assert.deepEqual(parseCliArgs(['--status-json']), {
    existing: true,
    all: false,
    locales: [],
    statusJson: true,
    prune: false,
    dryRun: false,
    batchSize: 80,
    concurrency: 3,
    maxRetries: 2,
  });

  assert.deepEqual(
    parseCliArgs(['--prune', '--dry-run', '--locales=de,en', '--batch-size', '40', '--concurrency=2', '--max-retries=0']),
    {
      existing: false,
      all: false,
      locales: ['de', 'en'],
      statusJson: false,
      prune: true,
      dryRun: true,
      batchSize: 40,
      concurrency: 2,
      maxRetries: 0,
    },
  );

  assert.equal(parseCliArgs(['existing']).existing, true);
  assert.equal(parseCliArgs(['--locales', 'all']).all, true);
  assert.deepEqual(parseCliArgs(['de', 'fr,de']).locales, ['de', 'fr']);

  assert.throws(() => parseCliArgs(['--unknown']), /Unknown option/);
  assert.throws(() => parseCliArgs(['ru']), /source language/);
  assert.throws(() => parseCliArgs(['zz']), /Unknown locale/);
  assert.throws(() => parseCliArgs(['--batch-size', '0']), /positive integer|>= 1/);
});

test('orderLocales() places en first when present', () => {
  assert.deepEqual(orderLocales(['de', 'fr', 'en', 'de']), ['en', 'de', 'fr']);
  assert.deepEqual(orderLocales(['de', 'uk']), ['de', 'uk']);
});

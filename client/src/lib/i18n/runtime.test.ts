import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { detectBrowserLocale } from './choice';
import { LOCALES } from './locales';
import { applyCatalog, INTL_LOCALE, plural, serverText, t, tx } from './runtime';

test('Russian needs no catalog', () => {
  applyCatalog(undefined);
  assert.equal(t('x', 'Удалить {0}?', ['A']), 'Удалить A?');
  assert.deepEqual([1, 2, 5, 11, 21, 112].map((n) => plural(n, 'задача', 'задачи', 'задач', 'p')), ['задача', 'задачи', 'задач', 'задач', 'задача', 'задач']);
});

test('a catalog translates, reorders values and falls back to the source', () => {
  applyCatalog({ locale: 'en', messages: { a: 'Click {1} for {0}', p: { one: 'task', other: 'tasks' } } });
  assert.equal(INTL_LOCALE, 'en-GB');
  assert.equal(t('a', 'Для {0} нажмите {1}', ['x', 'y']), 'Click y for x');
  assert.equal(t('missing', 'Текст'), 'Текст');
  assert.equal(plural(21, 'задача', 'задачи', 'задач', 'p'), 'tasks');
  const html = renderToStaticMarkup(createElement('p', null, tx('a', 'Для {0} нажмите {1}', [3, createElement('b', null, 'OK')])));
  assert.equal(html, '<p>Click <b>OK</b> for 3</p>');
  applyCatalog(undefined);
});

test('server errors are looked up by their text, with values', () => {
  applyCatalog({ locale: 'en', messages: {}, server: { 'Нет доступа.': 'No access.', 'Не больше {0} файлов (сейчас {1})': 'At most {0} files (now {1})' } });
  assert.equal(serverText('Нет доступа.'), 'No access.');
  assert.equal(serverText('Не больше 5 файлов (сейчас 7)'), 'At most 5 files (now 7)');
  assert.equal(serverText('Другое'), 'Другое');
  applyCatalog(undefined);
  assert.equal(serverText('Нет доступа.'), 'Нет доступа.');
});

test('values are inserted as they are, even when they look like placeholders', () => {
  assert.equal(t('x', '{0} и {1}', ['{1}', '$&']), '{1} и $&');
});

test('tx returns a plain string when nothing in it is an element', () => {
  assert.equal(tx('x', '{0} задач', [5], ' '), ' 5 задач');
  assert.equal(tx('x', 'Готово {0}', [false]), 'Готово ');
});

test('the server knows the same languages', () => {
  const server = readFileSync(new URL('../../../../server/src/domain/user/locales.ts', import.meta.url), 'utf8');
  const list = /LOCALES = \[([\s\S]*?)\]/.exec(server)?.[1]?.match(/[a-z]{2}/g);
  assert.deepEqual(list, LOCALES);
});

test('detectBrowserLocale matches exact and primary subtags in preference order', () => {
  assert.equal(detectBrowserLocale(['en-US', 'en'], ['en', 'de', 'uk']), 'en');
  assert.equal(detectBrowserLocale(['uk-UA', 'en-US'], ['en', 'uk']), 'uk');
  assert.equal(detectBrowserLocale(['de-DE'], ['en', 'de']), 'de');
  assert.equal(detectBrowserLocale(['de_AT'], ['en', 'de']), 'de');
  assert.equal(detectBrowserLocale(['fr-FR', 'de-CH', 'en-US'], ['en', 'de']), 'de');
  assert.equal(detectBrowserLocale([' EN-gb '], ['en']), 'en');
});

test('detectBrowserLocale respects Russian priority and handles missing or unsupported languages', () => {
  assert.equal(detectBrowserLocale(['ru-RU', 'en-US'], ['ru', 'en', 'de']), 'ru');
  // When offered is window.__PF_LOCALES__ (translated catalogs only, no 'ru'), Russian still stops fallthrough.
  assert.equal(detectBrowserLocale(['ru-RU', 'en-US'], ['en', 'de']), null);
  assert.equal(detectBrowserLocale(['ja-JP', 'zh-CN'], ['en', 'de']), null);
  assert.equal(detectBrowserLocale([], ['en']), null);
  assert.equal(detectBrowserLocale(null, ['en']), null);
  assert.equal(detectBrowserLocale(['en-US'], []), null);
});

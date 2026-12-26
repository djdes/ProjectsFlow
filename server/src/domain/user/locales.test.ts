import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCALES, isLocale } from './locales.js';

test('LOCALES is the exact ordered list', () => {
  assert.deepEqual(LOCALES, [
    'ru', 'en', 'be', 'kk', 'ky', 'uz', 'tg', 'tk', 'hy', 'az', 'ka', 'uk', 'ro', 'bg', 'hr', 'cs',
    'da', 'nl', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'ga', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'sk',
    'sl', 'es', 'sv', 'nb', 'is', 'sr', 'bs', 'mk', 'sq',
  ]);
});

test('isLocale accepts only listed codes, exact match', () => {
  for (const code of LOCALES) assert.equal(isLocale(code), true, code);
  for (const value of ['', 'EN', 'en ', 'xx', 'zh', null, undefined, 1, ['en'], {}]) {
    assert.equal(isLocale(value), false, String(value));
  }
});

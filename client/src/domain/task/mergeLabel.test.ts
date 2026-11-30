import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLabel } from './mergeLabel';

test('mergeLabel takes the first non-empty line without markdown markers', () => {
  assert.equal(mergeLabel('\n## Забрать CMM\nдетали'), 'Забрать CMM');
  assert.equal(mergeLabel(null), 'Без названия');
  assert.equal(mergeLabel('x'.repeat(200)).length, 120);
});

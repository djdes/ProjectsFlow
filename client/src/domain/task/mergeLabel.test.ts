import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLabel, mergedFromCaption } from './mergeLabel';

test('mergeLabel takes the first non-empty line without markdown markers', () => {
  assert.equal(mergeLabel('\n## Забрать CMM\nдетали'), 'Забрать CMM');
  assert.equal(mergeLabel(null), 'Без названия');
  assert.equal(mergeLabel('x'.repeat(200)).length, 120);
});

test('mergedFromCaption renders «из задачи «…»» or null', () => {
  assert.equal(mergedFromCaption('Забрать CMM'), 'из задачи «Забрать CMM»');
  assert.equal(mergedFromCaption(null), null);
  assert.equal(mergedFromCaption('  '), null);
});

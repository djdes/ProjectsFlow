import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendMissingChecklistItems,
  buildMergeJobInput,
  buildMergeTextEnvelope,
  composeMergedDescription,
  isWorkerBusy,
  mergeLabelOf,
  mergeScalarFields,
  parseMergeJobInput,
  parseMergeOutput,
  type MergeTaskSnapshot,
} from './merge.js';

const snap = (taskId: string): MergeTaskSnapshot => ({
  taskId,
  projectId: 'p-' + taskId,
  description: 'Описание ' + taskId,
  comments: [{ author: 'Олег', body: 'коммент', createdAt: '2026-11-29T10:00:00.000Z' }],
});

test('buildMergeJobInput round-trips task ids through parseMergeJobInput', () => {
  const text = buildMergeJobInput(snap('B'), snap('A'));
  assert.deepEqual(parseMergeJobInput(text), { targetTaskId: 'B', sourceTaskId: 'A' });
});

test('parseMergeJobInput rejects foreign envelopes and garbage', () => {
  assert.equal(parseMergeJobInput('{"v":1,"kind":"other"}'), null);
  assert.equal(parseMergeJobInput('not json'), null);
  assert.equal(parseMergeJobInput('{"v":1,"kind":"task-merge","target":{},"source":{}}'), null);
});

test('parseMergeOutput accepts fenced json', () => {
  assert.deepEqual(parseMergeOutput('```json\n{"title":"T","description":"D"}\n```'), {
    title: 'T',
    description: 'D',
  });
});

test('parseMergeOutput rejects empty title or broken json', () => {
  assert.equal(parseMergeOutput('{"title":""}'), null);
  assert.equal(parseMergeOutput('{"title":"  ","description":"D"}'), null);
  assert.equal(parseMergeOutput('{oops'), null);
});

test('parseMergeOutput allows empty description', () => {
  assert.deepEqual(parseMergeOutput('{"title":"T","description":""}'), { title: 'T', description: '' });
});

test('composeMergedDescription joins title and body with a blank line', () => {
  assert.equal(composeMergedDescription({ title: 'T', description: 'D' }), 'T\n\nD');
  assert.equal(composeMergedDescription({ title: 'T', description: '  ' }), 'T');
});

test('mergeScalarFields takes the earlier deadline and the higher priority (lower number)', () => {
  const r = mergeScalarFields({ deadline: '2026-12-05', priority: null }, { deadline: '2026-12-01', priority: 2 });
  assert.equal(r.deadline, '2026-12-01');
  assert.equal(r.priority, 2);
  const r2 = mergeScalarFields({ deadline: null, priority: 1 }, { deadline: '2026-12-03', priority: 3 });
  assert.equal(r2.deadline, '2026-12-03');
  assert.equal(r2.priority, 1);
  assert.deepEqual(mergeScalarFields({ deadline: null, priority: null }, { deadline: null, priority: null }), {
    deadline: null,
    priority: null,
  });
});

test('isWorkerBusy: worker statuses or a running LIVE session', () => {
  assert.equal(isWorkerBusy('in_progress', false), true);
  assert.equal(isWorkerBusy('awaiting_clarification', false), true);
  assert.equal(isWorkerBusy('todo', true), true);
  assert.equal(isWorkerBusy('backlog', false), false);
});

test('mergeLabelOf takes the first non-empty line, trimmed to 255 chars', () => {
  assert.equal(mergeLabelOf('\n  Первая строка  \nвторая'), 'Первая строка');
  assert.equal(mergeLabelOf('x'.repeat(300)).length, 255);
  assert.equal(mergeLabelOf('   '), 'Без названия');
});

test('appendMissingChecklistItems keeps checklist items the dispatcher dropped, with their state', () => {
  const merged = 'T\n\nОписание\n- [ ] Собрать ссылки';
  const target = '- [ ] Собрать ссылки\n- [x] Созвониться с Олегом';
  const source = 'Текст\n* [X] Выгрузить отчёт\n```\n- [ ] не чекбокс в коде\n```';
  assert.equal(
    appendMissingChecklistItems(merged, [target, source]),
    'T\n\nОписание\n- [ ] Собрать ссылки\n\n- [x] Созвониться с Олегом\n- [x] Выгрузить отчёт',
  );
  assert.equal(appendMissingChecklistItems('T', ['без чеклиста']), 'T');
});

test('text envelope for the dispatcher (Ralph mode=text) carries the pair and parses back', () => {
  const text = buildMergeTextEnvelope('ПРАВИЛА', buildMergeJobInput(snap('B'), snap('A')));
  const env = JSON.parse(text);
  assert.equal(env.v, 1);
  assert.equal(env.instructions, 'ПРАВИЛА');
  assert.equal(typeof env.input, 'string');
  assert.deepEqual(parseMergeJobInput(text), { targetTaskId: 'B', sourceTaskId: 'A' });
  assert.equal(parseMergeJobInput(JSON.stringify({ v: 1, instructions: 'x', input: 'просто текст' })), null);
});

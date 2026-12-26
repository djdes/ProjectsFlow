import test from 'node:test';
import assert from 'node:assert/strict';
import { describeLastRun } from './workflowLabels';

const at = '2026-12-26T01:10:00.000Z';

test('describeLastRun: ok — «Сработало» с датой, без служебного кода', () => {
  const run = describeLastRun('ok', at);
  assert.ok(run.text.startsWith('Сработало '), run.text);
  assert.ok(!run.text.includes('ok'), run.text);
  assert.equal(run.warn, false);
});

test('describeLastRun: ошибка — словами и с причиной, предупреждающим цветом', () => {
  assert.deepEqual(describeLastRun('error:действие недоступно', null), {
    text: 'Не сработало: действие недоступно',
    warn: true,
  });
});

test('describeLastRun: гашение зациклившегося правила и пропуск по глубине', () => {
  assert.deepEqual(describeLastRun('disabled:cascade', null), {
    text: 'Выключено: правило запускало само себя',
    warn: true,
  });
  assert.equal(describeLastRun('skipped:max_depth', null).text, 'Пропущено: слишком длинная цепочка правил');
});

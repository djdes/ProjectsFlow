import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMergeHoverTracker, findCardUnderPointer, trackPointer } from './mergeHover';

const card = (taskId: string) => ({ taskId, rect: { top: 100, height: 100 } });

test('does not arm before 500ms', () => {
  const t = createMergeHoverTracker();
  assert.equal(t.update(card('B'), 150, 0), null);
  assert.equal(t.update(card('B'), 150, 499), null);
  assert.equal(t.update(card('B'), 150, 500), 'B');
});

test('disarms when pointer leaves center', () => {
  const t = createMergeHoverTracker();
  t.update(card('B'), 150, 0);
  assert.equal(t.update(card('B'), 150, 600), 'B');
  // 110 — верхняя четверть карточки (100…125): это зона «вставить перед», не слияние.
  assert.equal(t.update(card('B'), 110, 700), null);
  // Вернулся в середину — отсчёт заново.
  assert.equal(t.update(card('B'), 150, 800), null);
  assert.equal(t.update(card('B'), 150, 1300), 'B');
});

test('switching to another card restarts the hold', () => {
  const t = createMergeHoverTracker();
  t.update(card('B'), 150, 0);
  assert.equal(t.update(card('C'), 150, 400), null);
  assert.equal(t.update(card('C'), 150, 899), null);
  assert.equal(t.update(card('C'), 150, 900), 'C');
});

test('no card under the pointer disarms; reset clears state', () => {
  const t = createMergeHoverTracker();
  t.update(card('B'), 150, 0);
  assert.equal(t.update(card('B'), 150, 500), 'B');
  assert.equal(t.update(null, 150, 600), null);
  t.update(card('B'), 150, 700);
  t.reset();
  assert.equal(t.update(card('B'), 150, 1000), null);
});

test('ignores the active card itself', () => {
  const el = (id: string | null, top = 100) => ({
    closest: () => (id ? { getAttribute: () => id, getBoundingClientRect: () => ({ top, height: 80 }) } : null),
  });
  const g = globalThis as unknown as { document?: unknown };
  const prev = g.document;
  g.document = { elementsFromPoint: () => [el('A'), el(null), el('B', 40)] };
  try {
    assert.deepEqual(findCardUnderPointer(10, 60, 'A'), { taskId: 'B', rect: { top: 40, height: 80 } });
    g.document = { elementsFromPoint: () => [el('A')] };
    assert.equal(findCardUnderPointer(10, 60, 'A'), null);
  } finally {
    g.document = prev;
  }
});

test('tick arms the target while the pointer is held still (no move events)', () => {
  const t = createMergeHoverTracker();
  assert.equal(t.update(card('B'), 150, 0), null);
  assert.equal(t.tick(300), null);
  assert.equal(t.tick(500), 'B');
  // Ушёл из середины — tick больше не раскрывает.
  t.update(card('B'), 110, 600);
  assert.equal(t.tick(1500), null);
  t.reset();
  assert.equal(t.tick(3000), null);
});

test('trackPointer follows real pointer/touch coordinates until stopped', () => {
  const target = new EventTarget();
  const seen: [number, number][] = [];
  const stop = trackPointer(target, (x, y) => seen.push([x, y]));
  target.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 10, clientY: 20 }));
  target.dispatchEvent(Object.assign(new Event('touchmove'), { touches: [{ clientX: 30, clientY: 40 }] }));
  stop();
  target.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 99, clientY: 99 }));
  assert.deepEqual(seen, [[10, 20], [30, 40]]);
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeIdeaPlanTotals,
  groupIdeaPlanIntoWaves,
  pruneIdeaPlanSelection,
  type IdeaPlanNode,
} from './IdeaPlan';

function makeNode(overrides: Partial<IdeaPlanNode> & { tempId: string }): IdeaPlanNode {
  return {
    title: `Задача ${overrides.tempId}`,
    description: 'Описание',
    acceptanceCriteria: ['Критерий'],
    taskType: 'feature',
    priority: 2,
    runMode: 'quick',
    dependsOnTempIds: [],
    estimatedMinutes: 30,
    estimatedCostUsd: 0.5,
    ...overrides,
  };
}

describe('client IdeaPlan domain helpers', () => {
  it('groups nodes into execution waves by longest dependency path', () => {
    const nodes = [
      makeNode({ tempId: 't1' }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1'] }),
      makeNode({ tempId: 't3', dependsOnTempIds: ['t1', 't2'] }),
      makeNode({ tempId: 't4' }),
    ];

    const waves = groupIdeaPlanIntoWaves(nodes);
    assert.deepEqual(
      waves.map((w) => ({ waveIndex: w.waveIndex, ids: w.nodes.map((n) => n.tempId) })),
      [
        { waveIndex: 0, ids: ['t1', 't4'] },
        { waveIndex: 1, ids: ['t2'] },
        { waveIndex: 2, ids: ['t3'] },
      ],
    );
  });

  it('prunes excluded nodes and detaches edges pointing to them', () => {
    const nodes = [
      makeNode({ tempId: 't1' }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1'] }),
      makeNode({ tempId: 't3', dependsOnTempIds: ['t1', 't2'] }),
    ];

    const pruned = pruneIdeaPlanSelection(nodes, new Set(['t2', 't3']));
    assert.deepEqual(
      pruned.map((n) => ({ id: n.tempId, deps: n.dependsOnTempIds })),
      [
        { id: 't2', deps: [] },
        { id: 't3', deps: ['t2'] },
      ],
    );
  });

  it('computes rounded cost and time totals', () => {
    const totals = computeIdeaPlanTotals([
      makeNode({ tempId: 't1', estimatedMinutes: 20, estimatedCostUsd: 0.1 }),
      makeNode({ tempId: 't2', estimatedMinutes: 45, estimatedCostUsd: 0.2 }),
    ]);
    assert.equal(totals.totalEstimatedMinutes, 65);
    assert.equal(totals.totalEstimatedCostUsd, 0.3);
  });
});

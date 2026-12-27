import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  IdeaPlanGraphError,
  computeIdeaPlanTotals,
  validateIdeaPlanGraph,
  type IdeaPlanNode,
} from './IdeaPlan.js';

function makeNode(overrides: Partial<IdeaPlanNode> & { tempId: string }): IdeaPlanNode {
  return {
    title: `Task ${overrides.tempId}`,
    description: `Description for ${overrides.tempId}`,
    acceptanceCriteria: ['Works as expected'],
    taskType: 'feature',
    priority: 2,
    runMode: 'quick',
    dependsOnTempIds: [],
    estimatedMinutes: 30,
    estimatedCostUsd: 0.75,
    ...overrides,
  };
}

describe('IdeaPlan DAG validation and totals', () => {
  it('topologically sorts multi-wave diamond DAG and assigns exact waves', () => {
    // Deliberately pass nodes out of order: t4 -> (t2, t3) -> t1
    const nodes: IdeaPlanNode[] = [
      makeNode({ tempId: 't4', dependsOnTempIds: ['t2', 't3'] }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1'] }),
      makeNode({ tempId: 't3', dependsOnTempIds: ['t1'] }),
      makeNode({ tempId: 't1', dependsOnTempIds: [] }),
      makeNode({ tempId: 't0', dependsOnTempIds: [] }),
    ];

    const validated = validateIdeaPlanGraph(nodes);

    assert.deepEqual(
      validated.ordered.map((n) => n.tempId),
      ['t1', 't0', 't2', 't3', 't4'],
    );
    assert.deepEqual(validated.waveByTempId, {
      t1: 0,
      t0: 0,
      t2: 1,
      t3: 1,
      t4: 2,
    });
    assert.equal(validated.waves.length, 3);
    assert.deepEqual(
      validated.waves.map((wave) => wave.map((n) => n.tempId)),
      [['t1', 't0'], ['t2', 't3'], ['t4']],
    );
  });

  it('deduplicates repeated dependency references on a single node', () => {
    const nodes: IdeaPlanNode[] = [
      makeNode({ tempId: 't1' }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1', 't1'] }),
    ];

    const validated = validateIdeaPlanGraph(nodes);
    assert.deepEqual(
      validated.ordered.map((n) => n.tempId),
      ['t1', 't2'],
    );
    assert.equal(validated.waveByTempId['t2'], 1);
  });

  it('rejects a direct 2-node cycle', () => {
    const nodes: IdeaPlanNode[] = [
      makeNode({ tempId: 't1', dependsOnTempIds: ['t2'] }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1'] }),
    ];

    assert.throws(
      () => validateIdeaPlanGraph(nodes),
      (err: unknown) =>
        err instanceof IdeaPlanGraphError &&
        err.code === 'cycle_detected' &&
        err.nodeIds.includes('t1') &&
        err.nodeIds.includes('t2'),
    );
  });

  it('rejects a cycle attached to a valid root node', () => {
    const nodes: IdeaPlanNode[] = [
      makeNode({ tempId: 't1', dependsOnTempIds: [] }),
      makeNode({ tempId: 't2', dependsOnTempIds: ['t1', 't4'] }),
      makeNode({ tempId: 't3', dependsOnTempIds: ['t2'] }),
      makeNode({ tempId: 't4', dependsOnTempIds: ['t3'] }),
    ];

    assert.throws(
      () => validateIdeaPlanGraph(nodes),
      (err: unknown) =>
        err instanceof IdeaPlanGraphError &&
        err.code === 'cycle_detected' &&
        !err.nodeIds.includes('t1') &&
        err.nodeIds.length === 3,
    );
  });

  it('rejects self-dependency, unknown dependency, and duplicate tempId', () => {
    assert.throws(
      () => validateIdeaPlanGraph([makeNode({ tempId: 't1', dependsOnTempIds: ['t1'] })]),
      (err: unknown) => err instanceof IdeaPlanGraphError && err.code === 'self_dependency',
    );

    assert.throws(
      () => validateIdeaPlanGraph([makeNode({ tempId: 't1', dependsOnTempIds: ['t99'] })]),
      (err: unknown) => err instanceof IdeaPlanGraphError && err.code === 'unknown_dependency',
    );

    assert.throws(
      () => validateIdeaPlanGraph([makeNode({ tempId: 't1' }), makeNode({ tempId: 't1' })]),
      (err: unknown) => err instanceof IdeaPlanGraphError && err.code === 'duplicate_temp_id',
    );
  });

  it('computes exact rounded USD cost and minute totals', () => {
    const totals = computeIdeaPlanTotals([
      makeNode({ tempId: 't1', estimatedMinutes: 25, estimatedCostUsd: 0.1 }),
      makeNode({ tempId: 't2', estimatedMinutes: 40, estimatedCostUsd: 0.2 }),
      makeNode({ tempId: 't3', estimatedMinutes: 65, estimatedCostUsd: 1.45 }),
    ]);

    assert.equal(totals.totalEstimatedMinutes, 130);
    assert.equal(totals.totalEstimatedCostUsd, 1.75);
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBlockedState,
  wouldCreateDependencyCycle,
  type TaskDependencyRef,
} from './TaskDependency.js';

test('wouldCreateDependencyCycle: rejects self-dependency', () => {
  assert.equal(wouldCreateDependencyCycle([], 'task-a', 'task-a'), true);
});

test('wouldCreateDependencyCycle: allows simple edge in empty graph', () => {
  assert.equal(wouldCreateDependencyCycle([], 'task-b', 'task-a'), false);
});

test('wouldCreateDependencyCycle: detects direct 2-node cycle', () => {
  const edges: TaskDependencyRef[] = [{ taskId: 'task-a', dependsOnTaskId: 'task-b' }];
  assert.equal(wouldCreateDependencyCycle(edges, 'task-b', 'task-a'), true);
});

test('wouldCreateDependencyCycle: detects transitive cycle across chain', () => {
  const edges: TaskDependencyRef[] = [
    { taskId: 'task-a', dependsOnTaskId: 'task-b' },
    { taskId: 'task-b', dependsOnTaskId: 'task-c' },
    { taskId: 'task-c', dependsOnTaskId: 'task-d' },
  ];
  // Adding D -> A would close A -> B -> C -> D -> A.
  assert.equal(wouldCreateDependencyCycle(edges, 'task-d', 'task-a'), true);
  // Adding D -> B would close B -> C -> D -> B.
  assert.equal(wouldCreateDependencyCycle(edges, 'task-d', 'task-b'), true);
  // Adding A -> D is a shortcut in the same direction (still a DAG).
  assert.equal(wouldCreateDependencyCycle(edges, 'task-a', 'task-d'), false);
});

test('wouldCreateDependencyCycle: allows diamond DAG and rejects reverse edge', () => {
  // Diamond: A depends on B and C; B depends on D; adding C depends on D is valid.
  const edges: TaskDependencyRef[] = [
    { taskId: 'A', dependsOnTaskId: 'B' },
    { taskId: 'A', dependsOnTaskId: 'C' },
    { taskId: 'B', dependsOnTaskId: 'D' },
  ];
  assert.equal(wouldCreateDependencyCycle(edges, 'C', 'D'), false);

  const diamond: TaskDependencyRef[] = [...edges, { taskId: 'C', dependsOnTaskId: 'D' }];
  assert.equal(wouldCreateDependencyCycle(diamond, 'D', 'A'), true);
  assert.equal(wouldCreateDependencyCycle(diamond, 'D', 'B'), true);
  assert.equal(wouldCreateDependencyCycle(diamond, 'E', 'A'), false);
});

test('wouldCreateDependencyCycle: handles existing cycle gracefully without infinite loop', () => {
  const corrupted: TaskDependencyRef[] = [
    { taskId: 'X', dependsOnTaskId: 'Y' },
    { taskId: 'Y', dependsOnTaskId: 'X' },
  ];
  assert.equal(wouldCreateDependencyCycle(corrupted, 'Z', 'X'), false);
  assert.equal(wouldCreateDependencyCycle(corrupted, 'X', 'Y'), true);
});

test('computeBlockedState: empty dependencies is not blocked', () => {
  assert.deepEqual(computeBlockedState([]), {
    isBlocked: false,
    totalCount: 0,
    unresolvedCount: 0,
    completedCount: 0,
  });
});

test('computeBlockedState: tracks mixed done and unfinished dependencies', () => {
  assert.deepEqual(
    computeBlockedState([{ status: 'done' }, { status: 'in_progress' }, { status: 'backlog' }]),
    {
      isBlocked: true,
      totalCount: 3,
      unresolvedCount: 2,
      completedCount: 1,
    },
  );
});

test('computeBlockedState: unblocked once all upstream dependencies are done', () => {
  assert.deepEqual(computeBlockedState([{ status: 'done' }, { status: 'done' }]), {
    isBlocked: false,
    totalCount: 2,
    unresolvedCount: 0,
    completedCount: 2,
  });
});

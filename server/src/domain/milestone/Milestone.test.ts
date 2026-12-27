import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeMilestoneProgress,
  isMilestoneKind,
  isMilestoneStatus,
  isValidYmdDate,
  type MilestoneTaskLike,
} from './Milestone.js';

describe('Milestone domain', () => {
  it('validates milestone kinds, statuses, and YYYY-MM-DD dates', () => {
    assert.equal(isMilestoneKind('sprint'), true);
    assert.equal(isMilestoneKind('milestone'), true);
    assert.equal(isMilestoneKind('epic'), false);

    assert.equal(isMilestoneStatus('planned'), true);
    assert.equal(isMilestoneStatus('active'), true);
    assert.equal(isMilestoneStatus('completed'), true);
    assert.equal(isMilestoneStatus('cancelled'), false);

    assert.equal(isValidYmdDate('2026-12-27'), true);
    assert.equal(isValidYmdDate('2026-02-30'), false);
    assert.equal(isValidYmdDate('2026-13-01'), false);
    assert.equal(isValidYmdDate('27-12-2026'), false);
  });

  it('returns zeroes when milestone has no tasks', () => {
    const progress = computeMilestoneProgress({ id: 'm1' }, [
      { milestoneId: 'm2', status: 'done', statusBeforeDone: 'in_progress' },
      { milestoneId: null, status: 'in_progress', statusBeforeDone: null },
    ]);
    assert.deepEqual(progress, {
      total: 0,
      done: 0,
      inProgress: 0,
      progressPercent: 0,
      aiCompletedCount: 0,
      humanCompletedCount: 0,
    });
  });

  it('aggregates total, done, inProgress, progressPercent, and AI vs human velocity', () => {
    const tasks: MilestoneTaskLike[] = [
      // AI-completed tasks (worker pipeline statuses before done)
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'in_progress' },
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'pending_approval' },
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'todo' },
      // Human-completed tasks
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'manual' },
      { milestoneId: 'm1', status: 'done', statusBeforeDone: null },
      // In-progress tasks
      { milestoneId: 'm1', status: 'in_progress', statusBeforeDone: null },
      { milestoneId: 'm1', status: 'awaiting_clarification', statusBeforeDone: null },
      { milestoneId: 'm1', status: 'pending_approval', statusBeforeDone: null },
      // Not started yet
      { milestoneId: 'm1', status: 'backlog', statusBeforeDone: null },
      { milestoneId: 'm1', status: 'todo', statusBeforeDone: null },
      // Unrelated milestone
      { milestoneId: 'other', status: 'done', statusBeforeDone: 'in_progress' },
    ];

    const progress = computeMilestoneProgress({ id: 'm1' }, tasks);
    assert.deepEqual(progress, {
      total: 10,
      done: 5,
      inProgress: 3,
      progressPercent: 50,
      aiCompletedCount: 3,
      humanCompletedCount: 2,
    });
  });

  it('rounds progressPercent to nearest integer', () => {
    const tasks: MilestoneTaskLike[] = [
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'manual' },
      { milestoneId: 'm1', status: 'done', statusBeforeDone: 'in_progress' },
      { milestoneId: 'm1', status: 'backlog', statusBeforeDone: null },
    ];
    const progress = computeMilestoneProgress({ id: 'm1' }, tasks);
    assert.equal(progress.progressPercent, 67);
    assert.equal(progress.aiCompletedCount, 1);
    assert.equal(progress.humanCompletedCount, 1);
  });
});

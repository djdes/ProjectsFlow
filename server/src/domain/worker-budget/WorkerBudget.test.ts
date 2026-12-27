import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWorkerAnalytics,
  defaultProjectWorkerBudget,
  evaluateTaskBudgetGuard,
  resolveRecommendedModelRoute,
  type ProjectWorkerBudget,
  type WorkerAnalyticsSessionInput,
  type WorkerAnalyticsTaskInput,
} from './WorkerBudget.js';

function makePolicy(overrides: Partial<ProjectWorkerBudget> = {}): ProjectWorkerBudget {
  return {
    ...defaultProjectWorkerBudget('proj-1'),
    ...overrides,
  };
}

test('evaluateTaskBudgetGuard: allows when policy is null or all limits are below cap', () => {
  assert.deepEqual(
    evaluateTaskBudgetGuard(null, { taskCostUsd: 100, taskAttempts: 50, projectTodayCostUsd: 500 }),
    { allowed: true },
  );

  const policy = makePolicy({
    maxCostPerTaskUsd: 5,
    maxAttemptsPerTask: 3,
    dailyBudgetUsd: 25,
  });

  assert.deepEqual(
    evaluateTaskBudgetGuard(policy, {
      taskCostUsd: 4.99,
      taskAttempts: 2,
      projectTodayCostUsd: 24.5,
    }),
    { allowed: true },
  );
});

test('evaluateTaskBudgetGuard: blocks on task_cost_limit', () => {
  const policy = makePolicy({ maxCostPerTaskUsd: 2.5, maxAttemptsPerTask: 5, dailyBudgetUsd: 50 });
  const res = evaluateTaskBudgetGuard(policy, {
    taskCostUsd: 2.5,
    taskAttempts: 1,
    projectTodayCostUsd: 2.5,
  });

  assert.equal(res.allowed, false);
  if (!res.allowed) {
    assert.equal(res.reason, 'task_cost_limit');
    assert.match(res.message, /\$2\.50/);
  }
});

test('evaluateTaskBudgetGuard: blocks on task_attempts_limit', () => {
  const policy = makePolicy({ maxCostPerTaskUsd: 10, maxAttemptsPerTask: 3, dailyBudgetUsd: 50 });
  const res = evaluateTaskBudgetGuard(policy, {
    taskCostUsd: 1.2,
    taskAttempts: 3,
    projectTodayCostUsd: 5,
  });

  assert.equal(res.allowed, false);
  if (!res.allowed) {
    assert.equal(res.reason, 'task_attempts_limit');
    assert.match(res.message, /3 из 3/);
  }
});

test('evaluateTaskBudgetGuard: blocks on daily_budget_limit', () => {
  const policy = makePolicy({ maxCostPerTaskUsd: 10, maxAttemptsPerTask: 5, dailyBudgetUsd: 15 });
  const res = evaluateTaskBudgetGuard(policy, {
    taskCostUsd: 1.0,
    taskAttempts: 1,
    projectTodayCostUsd: 15.05,
  });

  assert.equal(res.allowed, false);
  if (!res.allowed) {
    assert.equal(res.reason, 'daily_budget_limit');
    assert.match(res.message, /\$15\.05/);
  }
});

test('resolveRecommendedModelRoute: routes by taskType, quickMaxChars, and fallback', () => {
  const policy = makePolicy({
    modelRouting: {
      bug: { tier: 'fast', runMode: 'quick' },
      feature: { tier: 'default', runMode: 'full' },
      quickMaxChars: 120,
    },
  });

  assert.deepEqual(
    resolveRecommendedModelRoute(policy, { taskType: 'bug', description: 'Fix button alignment' }),
    { tier: 'fast', runMode: 'quick', source: 'task_type' },
  );

  assert.deepEqual(
    resolveRecommendedModelRoute(policy, { taskType: 'feature', description: 'Short feature' }),
    { tier: 'default', runMode: 'full', source: 'task_type' },
  );

  assert.deepEqual(
    resolveRecommendedModelRoute(policy, { taskType: null, description: 'Поправить опечатку в шапке' }),
    { tier: 'fast', runMode: 'quick', source: 'quick_max_chars' },
  );

  assert.deepEqual(
    resolveRecommendedModelRoute(policy, { taskType: null, description: 'x'.repeat(200) }),
    { tier: 'default', runMode: 'full', source: 'quick_max_chars' },
  );

  assert.deepEqual(
    resolveRecommendedModelRoute(null, { taskType: null, description: 'Anything', runMode: 'full' }),
    { tier: 'default', runMode: 'full', source: 'default' },
  );
});

test('computeWorkerAnalytics: computes acceptance, rework, cost, duration, AI vs human, and daily trend', () => {
  const sessions: WorkerAnalyticsSessionInput[] = [
    // Task 1: single completed pass → first-pass accepted, 120s, $0.80
    {
      taskId: 't1',
      status: 'completed',
      costUsd: 0.8,
      startedAt: new Date('2026-12-20T10:00:00Z'),
      endedAt: new Date('2026-12-20T10:02:00Z'),
    },
    // Task 2: failed then completed → rework, 60s + 180s = 240s, $1.20
    {
      taskId: 't2',
      status: 'failed',
      costUsd: 0.4,
      startedAt: new Date('2026-12-20T12:00:00Z'),
      endedAt: new Date('2026-12-20T12:01:00Z'),
    },
    {
      taskId: 't2',
      status: 'completed',
      costUsd: 0.8,
      startedAt: new Date('2026-12-21T09:00:00Z'),
      endedAt: new Date('2026-12-21T09:03:00Z'),
    },
    // Task 3: single completed pass, still awaiting clarification → NOT first-pass accepted, 60s, $0.40
    {
      taskId: 't3',
      status: 'completed',
      costUsd: 0.4,
      startedAt: new Date('2026-12-21T14:00:00Z'),
      endedAt: new Date('2026-12-21T14:01:00Z'),
    },
    // Task 4: single failed pass → NOT first-pass accepted, NOT rework (1 attempt), 60s, $0.20
    {
      taskId: 't4',
      status: 'failed',
      costUsd: 0.2,
      startedAt: new Date('2026-12-21T16:00:00Z'),
      endedAt: new Date('2026-12-21T16:01:00Z'),
    },
  ];

  const tasks: WorkerAnalyticsTaskInput[] = [
    { id: 't1', status: 'done' }, // AI completed
    { id: 't2', status: 'done' }, // AI completed
    { id: 't3', status: 'awaiting_clarification' },
    { id: 't4', status: 'done' }, // AI failed only → human completed
    { id: 't5', status: 'done' }, // No AI sessions → human completed
    { id: 't6', status: 'in_progress' },
  ];

  const metrics = computeWorkerAnalytics(sessions, tasks);

  // 4 evaluated AI tasks (t1, t2, t3, t4): t1 is first-pass accepted (1/4 = 25%), t2 has rework (1/4 = 25%)
  assert.equal(metrics.firstPassAcceptanceRatePct, 25);
  assert.equal(metrics.reworkRatePct, 25);
  assert.equal(metrics.totalSpendUsd, 2.6);
  // avgCost = 2.6 / 4 = 0.65
  assert.equal(metrics.avgCostPerTaskUsd, 0.65);
  // total duration = 120 + 240 + 60 + 60 = 480s across 4 tasks = 120s
  assert.equal(metrics.avgDurationSecPerTask, 120);
  assert.equal(metrics.totalSessionsCount, 5);
  assert.equal(metrics.totalAiTasksCount, 4);
  assert.equal(metrics.aiCompletedCount, 2);
  assert.equal(metrics.humanCompletedCount, 2);
  assert.deepEqual(metrics.dailySpendTrend, [
    { date: '2026-12-20', spendUsd: 1.2, sessionsCount: 2 },
    { date: '2026-12-21', spendUsd: 1.4, sessionsCount: 3 },
  ]);
});

test('computeWorkerAnalytics: handles empty inputs cleanly', () => {
  const metrics = computeWorkerAnalytics([], []);
  assert.equal(metrics.firstPassAcceptanceRatePct, 0);
  assert.equal(metrics.reworkRatePct, 0);
  assert.equal(metrics.avgCostPerTaskUsd, 0);
  assert.equal(metrics.avgDurationSecPerTask, 0);
  assert.equal(metrics.totalSpendUsd, 0);
  assert.equal(metrics.aiCompletedCount, 0);
  assert.equal(metrics.humanCompletedCount, 0);
  assert.deepEqual(metrics.dailySpendTrend, []);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiArea } from './apiArea.js';
import { AntiCloneGuard, type GuardDecision } from './AntiCloneGuard.js';

const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const HEADLESS = BROWSER.replace('Chrome/', 'HeadlessChrome/');

// Calls every screen of the web app makes on its own.
const SHELL = [
  '/me/ui-prefs', '/me/unread-tasks', '/me/stats/completed-today', '/notifications/unread-count', '/notifications/stream',
  '/notifications/unread-by-workspace', '/platform/deployment', '/integrations/github/me', '/auth/me/usage', '/projects',
  '/workspaces', '/workspaces/chat/rooms', '/assignees/awaiting-reply', '/recent-task-views',
];

// What each screen asks for (recorded from the web app).
const PAGES: Record<string, string[]> = {
  inbox: ['/assignees/overview', '/inbox', '/me/shared-members', '/projects/p/tasks', '/projects/p/live/activity', '/projects/p/tasks/t/approval-summary'],
  board: ['/projects/p/tasks', '/projects/p/activity', '/projects/p/finance/summary', '/projects/p/kanban-settings', '/projects/p/members',
    '/projects/p/monitoring/alerts', '/projects/p/monitoring/servers', '/projects/p/site', '/projects/p/templates', '/projects/p/views',
    '/projects/p/live/activity', '/me/kanban-colors'],
  task: ['/projects/p', '/projects/p/tasks/t', '/projects/p/tasks/t/comments', '/projects/p/tasks/t/attachments',
    '/projects/p/tasks/t/comment-notify-candidates', '/projects/p/tasks/t/live/sessions', '/desktop-notes', '/workspaces/w/members'],
  projectSettings: ['/projects/p/dispatcher-candidates', '/projects/p/git-token-delegation', '/projects/p/notification-prefs',
    '/workspaces/w/invites', '/workspaces/w/members', '/workspaces/w/project-access'],
  workspaceSettings: ['/workspaces/w/assignee-digest', '/workspaces/w/assignee-digest/groups', '/workspaces/w/commit-sync/projects',
    '/workspaces/w/invites', '/workspaces/w/kanban-columns', '/workspaces/w/projects', '/workspaces/w/telegram-groups',
    '/workspaces/w/telegram-groups/-1001/members'],
  profile: ['/agent/tokens', '/employees', '/me/notification-prefs', '/me/telegram', '/push/public-key', '/me/shared-members'],
  ai: ['/ai/conversations', '/workspaces/w/feed'],
  studio: ['/projects/p', '/projects/p/app-dashboard/settings', '/projects/p/studio/conversations', '/ai/image-jobs', '/projects/p/site'],
  finance: ['/employees', '/projects/p/finance/summary', '/projects/p/finance/expenses'],
  kb: ['/projects/p/kb/tree'],
  monitoring: ['/monitoring/overview', '/monitoring/alerts'],
  code: ['/projects/p/repository/tree', '/projects/p/commits'],
  secrets: ['/projects/p/secrets'],
  analytics: ['/projects/p/analytics'],
  automation: ['/projects/p/workflows'],
  search: ['/search/tasks'],
  chat: ['/workspaces/w/chat/messages'],
  notes: ['/desktop-notes'],
};

function clock(): { now: () => number; advance: (ms: number) => void } {
  let at = 1_700_000_000_000;
  return { now: () => at, advance: (ms) => { at += ms; } };
}

function open(guard: AntiCloneGuard, paths: string[], userAgent: string, humanEvents: number | null): GuardDecision {
  let worst: GuardDecision = { kind: 'pass' };
  paths.forEach((path, i) => {
    const decision = guard.observe({
      userId: 'u1', area: apiArea(path), userAgent,
      client: humanEvents === null ? null : { webdriver: false, humanEvents: i === 0 ? humanEvents : 0 },
    });
    if (decision.kind !== 'pass') worst = decision;
  });
  return worst;
}

test('the area of a call: one per screen, none for calls every screen makes', () => {
  assert.equal(SHELL.every((path) => apiArea(path) === null), true);
  assert.equal(apiArea('/projects/p'), null);
  assert.equal(apiArea('/projects/p/tasks/t/comments'), 'board');
  assert.equal(apiArea('/projects/p/site'), null);
  assert.equal(apiArea('/projects/p/site/launch'), 'studio');
  assert.equal(apiArea('/projects/p/kb/tree'), 'kb');
  assert.equal(apiArea('/workspaces/w/telegram-groups'), 'workspace-settings');
  assert.equal(apiArea('/health'), null);
  const areas = new Set(Object.values(PAGES).flat().map(apiArea).filter(Boolean));
  assert.equal(areas.size, 17);
});

// Every screen, one after another, with a person's mouse and keyboard.
function tour(secondsPerScreen: number): GuardDecision[] {
  const time = clock();
  const guard = new AntiCloneGuard(time.now);
  return Object.values(PAGES).map((paths) => {
    const decision = open(guard, [...SHELL, ...paths], BROWSER, 40);
    time.advance(secondsPerScreen * 1000);
    return decision;
  });
}

test('a person who looks through the whole product is not challenged', () => {
  assert.equal(tour(12).every((decision) => decision.kind === 'pass'), true);
  assert.equal(tour(60).every((decision) => decision.kind === 'pass'), true);
});

test('racing through every screen, under ten seconds each, asks for the code', () => {
  assert.equal(tour(5).some((decision) => decision.kind === 'challenge'), true);
});

test('a headless browser is challenged at once', () => {
  const guard = new AntiCloneGuard(clock().now);
  const decision = open(guard, ['/projects/p/tasks'], HEADLESS, 0);
  assert.equal(decision.kind, 'challenge');
});

test('a program paging through the product without input is challenged', () => {
  const time = clock();
  const guard = new AntiCloneGuard(time.now);
  let challenged = false;
  for (const paths of Object.values(PAGES)) {
    challenged ||= open(guard, paths, BROWSER, 0).kind === 'challenge';
    time.advance(3_000);
  }
  assert.equal(challenged, true);
});

test('the hidden link leads to a challenge', () => {
  const guard = new AntiCloneGuard(clock().now);
  assert.deepEqual(open(guard, ['/projects/p/tasks'], BROWSER, 5), { kind: 'pass' });
  guard.recordTrap('u1');
  assert.equal(open(guard, ['/projects/p/tasks'], BROWSER, 5).kind, 'challenge');
});

test('after the code, breadth is ignored; a program is slowed down instead of asked again', () => {
  const time = clock();
  const guard = new AntiCloneGuard(time.now);
  assert.equal(open(guard, ['/projects/p/tasks'], HEADLESS, 0).kind, 'challenge');
  const issued = guard.issueCode('u1');
  assert.equal(issued.kind, 'code');
  assert.equal(guard.verifyCode('u1', (issued as { code: string }).code), 'ok');

  for (const paths of Object.values(PAGES)) assert.deepEqual(open(guard, paths, BROWSER, 1), { kind: 'pass' });

  time.advance(2_000);
  assert.equal(guard.observe({ userId: 'u1', area: 'board', userAgent: HEADLESS, client: null }).kind, 'pass');
  const next = guard.observe({ userId: 'u1', area: 'board', userAgent: HEADLESS, client: null });
  assert.equal(next.kind, 'throttle');
  time.advance(1_600);
  assert.equal(guard.observe({ userId: 'u1', area: 'board', userAgent: HEADLESS, client: null }).kind, 'pass');
});

test('code limits: one a minute, five an hour, five attempts, ten minutes', () => {
  const time = clock();
  const guard = new AntiCloneGuard(time.now);
  assert.equal(guard.issueCode('u1').kind, 'not_required');
  open(guard, ['/projects/p/tasks'], HEADLESS, 0);
  const first = guard.issueCode('u1') as { code: string };
  assert.equal(guard.issueCode('u1').kind, 'too_soon');
  const wrong = first.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i += 1) assert.equal(guard.verifyCode('u1', wrong), 'wrong');
  assert.equal(guard.verifyCode('u1', wrong), 'too_many');
  assert.equal(guard.verifyCode('u1', first.code), 'too_many');

  for (let i = 0; i < 4; i += 1) {
    time.advance(61_000);
    assert.equal(guard.issueCode('u1').kind, 'code');
  }
  time.advance(61_000);
  assert.equal(guard.issueCode('u1').kind, 'too_soon');

  time.advance(60 * 60 * 1000);
  // The unanswered challenge lapsed: nobody stays locked out.
  assert.equal(guard.isChallenged('u1'), false);
  open(guard, ['/projects/p/tasks'], HEADLESS, 0);
  const late = guard.issueCode('u1') as { code: string };
  time.advance(11 * 60 * 1000);
  assert.equal(guard.verifyCode('u1', late.code), 'expired');
});

// `areas` sections one after another, `secondsPerArea` apart, `requests` calls in each.
// humanEvents null: the web app's signal header is absent. Returns whether the code was asked.
function sweep(opts: {
  areas: number;
  secondsPerArea: number;
  humanEvents: number | null;
  requests?: number;
  webdriver?: boolean;
}): boolean {
  const time = clock();
  const guard = new AntiCloneGuard(time.now);
  let challenged = false;
  for (let area = 0; area < opts.areas; area += 1) {
    for (let call = 0; call < (opts.requests ?? 5); call += 1) {
      const decision = guard.observe({
        userId: 'u1', area: `area-${area}`, userAgent: BROWSER,
        client: opts.humanEvents === null ? null : { webdriver: opts.webdriver ?? false, humanEvents: call === 0 ? opts.humanEvents : 0 },
      });
      challenged ||= decision.kind === 'challenge';
    }
    time.advance(opts.secondsPerArea * 1000);
  }
  return challenged;
}

test('a tab without the signal header is challenged only after a broad sweep', () => {
  // More than half of the product in seconds, many calls: an open tab of the previous release.
  assert.equal(sweep({ areas: 13, secondsPerArea: 1, humanEvents: null, requests: 10 }), false);
  // Almost the whole product, slowly or quickly: a program.
  assert.equal(sweep({ areas: 14, secondsPerArea: 30, humanEvents: null, requests: 5 }), true);
  assert.equal(sweep({ areas: 14, secondsPerArea: 1, humanEvents: null, requests: 1 }), true);
});

test('quick exploring with mouse and keyboard needs ten sections in a minute to count', () => {
  // Fourteen sections, never more than nine within a minute.
  assert.equal(sweep({ areas: 14, secondsPerArea: 7, humanEvents: 40 }), false);
  assert.equal(sweep({ areas: 14, secondsPerArea: 5, humanEvents: 40 }), true);
});

test('automation flags and input-free racing are still caught', () => {
  assert.equal(sweep({ areas: 1, secondsPerArea: 1, humanEvents: 40, webdriver: true }), true);
  assert.equal(sweep({ areas: 10, secondsPerArea: 3, humanEvents: 0 }), true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReportTelegramWorkerResult } from './ReportTelegramWorkerResult.js';
import { signIncidentRequest } from './composer/incidentIntake.js';
import { FakeWorkerResultOutbox } from './FakeWorkerResultOutbox.test-helper.js';
import type { WorkerResultDestination } from './TelegramWorkerResultOutbox.js';
import type { TelegramTaskOrigin } from './TelegramTaskOriginRepository.js';
import type { SendMessageInput, SendMessageResult } from './TelegramClient.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskCommit } from '../../domain/task/TaskCommit.js';
import type { TelegramLink } from '../../domain/telegram/TelegramLink.js';

function harness(opts: { incident?: boolean; mixed?: boolean } = {}) {
  let clock = new Date('2026-10-20T10:00:00Z');
  let row: TelegramTaskOrigin | null = { taskId: 't', projectId: 'p', chatId: -100123, messageId: 42, requestedAt: null };
  let seq = 0;
  let configured: WorkerResultDestination | null = null;
  const messages: SendMessageInput[] = [];
  let sendResult: SendMessageResult = { kind: 'ok', messageId: 100 };
  let link: TelegramLink | null = null;
  let comments: { actorKind: string; createdAt: Date; body: string }[] = [];
  let task = { id: 't', projectId: 'p', status: 'done', deletedAt: null, description: '**Исправить кнопку**\n\nТекст' } as Task | null;
  let commits = [{ taskId: 't', sha: 'abcdef1234567890', message: 'Убрана лишняя кнопка <готово>', htmlUrl: 'https://github.com/acme/app/commit/abcdef1234567890', committedAt: clock }] as TaskCommit[];
  const origins = {
    async getByTask(id: string) { return row?.taskId === id ? { ...row } : null; },
  };
  const deps = {
    origins,
    outbox: new FakeWorkerResultOutbox(),
    destinations: { async resolve(task: Task): Promise<WorkerResultDestination | null> {
      return row ? (row.projectId === task.projectId ? { ...row, source: 'origin' } : null) : configured;
    } },
    tasks: { async getById() { return task; } },
    commits: { async listByTask() { return commits; } },
    comments: { async listByTask() { return comments; } } as never,
    projects: { async getById() { return { id: 'p', dispatcherUserId: 'dispatcher' }; } } as never,
    members: {} as never,
    client: { async sendMessage(input: SendMessageInput) { messages.push(input); return sendResult; } },
    users: { async getTelegramLink() { return link; } },
    incidentChats: {
      async isIncident() { return opts.incident === true; },
      async isMixed() { return opts.mixed === true; },
    },
    now: () => clock,
    idGen: () => `lease-${++seq}`,
  };
  const service = new ReportTelegramWorkerResult(deps);
  return {
    service, origins, messages, outbox: deps.outbox,
    newService: () => new ReportTelegramWorkerResult(deps),
    setResult: (value: SendMessageResult) => { sendResult = value; },
    setLink: (value: TelegramLink | null) => { link = value; },
    setComments: (value: { actorKind: string; createdAt: Date; body: string }[]) => { comments = value; },
    setTask: (value: Task | null) => { task = value; },
    get task() { return task!; },
    setCommits: (value: TaskCommit[]) => { commits = value; },
    get commits() { return commits; },
    removeOrigin: () => { row = null; },
    setReportedAt: (reportedAt: Date) => { if (row) row = { ...row, reportedAt }; },
    setDestination: (value: WorkerResultDestination | null) => { configured = value; },
    advance: (ms: number) => { clock = new Date(clock.getTime() + ms); },
    queued: () => deps.outbox.rows.size > 0,
  };
}

const drain = async (service: ReportTelegramWorkerResult) => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await service.deliverPending();
};

test('worker result returns to its source group with a verified commit, HTML is escaped and duplicates are suppressed', async () => {
  const h = harness();
  h.setTask({ ...h.task, description: '**Исправить <кнопку>**\n\nТекст' });
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 1);
  assert.equal(h.messages[0]?.chatId, -100123);
  assert.equal(h.messages[0]?.replyToMessageId, 42);
  assert.match(h.messages[0]!.text, /https:\/\/github.com\/acme\/app\/commit\/abcdef1234567890/);
  assert.match(h.messages[0]!.text, /Исправить &lt;кнопку&gt;/);
  assert.doesNotMatch(h.messages[0]!.text, /прод обновлён|деплой ОК/);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 1, 'completion replay and server restart do not resend');
});

test('technical and corrupted git subjects do not leak into the short Telegram report', async () => {
  const h = harness();
  h.setCommits([{ ...h.commits[0]!, message: 'fix(tasks): ╨У╨▒╤А╨░╤В╤М РєРЅРѕРїРєСѓ' }]);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /Исправить кнопку/);
  assert.match(h.messages[0]!.text, /Коммит abcdef1/);
  assert.doesNotMatch(h.messages[0]!.text, /fix\(tasks\)|╨|РєРЅ/);
});

test('follow-up work on the same task sends another report, replay of either completion does not', async () => {
  const h = harness();
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  h.advance(60_000);
  h.outbox.completion = { key: 'session:second', startedAt: new Date('2026-10-20T10:01:00Z') };
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  await h.newService().request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 2);
  assert.equal(h.outbox.rows.size, 2);
});

test('legacy report watermark suppresses old runs but allows a new completion', async () => {
  const h = harness();
  h.setReportedAt(new Date('2026-10-20T09:30:00Z'));
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 0);
  h.outbox.completion = { key: 'session:second', startedAt: new Date('2026-10-20T09:59:00Z') };
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 1);
});

test('website task delivers to the configured group and rechecks that binding before a retry', async () => {
  const h = harness();
  h.removeOrigin();
  h.setDestination({ taskId: 't', projectId: 'p', chatId: -100456, messageId: null, source: 'workspace' });
  h.setResult({ kind: 'error', description: 'offline' });
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages[0]?.chatId, -100456);
  assert.equal(h.messages[0]?.replyToMessageId, undefined);
  h.setDestination(null);
  h.advance(60_000);
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 1, 'revoked group binding does not receive queued private content');
});

test('no verified worker completion never queues a report', async () => {
  const h = harness();
  h.outbox.completion = null;
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.outbox.rows.size, 0);
});

test('retry of a superseded run cannot report the new run twice', async () => {
  const h = harness();
  h.setCommits([]);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  h.advance(60_000);
  h.outbox.completion = { key: 'session:second', startedAt: new Date('2026-10-20T10:01:00Z') };
  h.setCommits([{ taskId: 't', sha: 'abcdef1234567890', htmlUrl: 'https://github.com/acme/app/commit/abcdef1234567890', committedAt: new Date() } as TaskCommit]);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 1);
});

test('completion mentions the current responsible person by Telegram username', async () => {
  const h = harness();
  h.setTask({ ...h.task, assignee: { userId: 'responsible', displayName: 'Олег', avatarUrl: null } });
  h.setLink({ telegramUsername: 'hotspotping', telegramUserId: 123 } as TelegramLink);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /^@hotspotping\n/);
});

test('outbox polling recovers a missed completion request without replaying an already delivered report', async () => {
  const h = harness();
  h.setTask({ ...h.task, status: 'pending_approval', assignee: { userId: 'responsible', displayName: 'benzin', avatarUrl: null } });
  h.setLink({ telegramUsername: 'hotspotping', telegramUserId: 123 } as TelegramLink);
  h.outbox.recoverable = ['t'];
  await h.service.deliverPending();
  assert.equal(h.messages.length, 1);
  assert.match(h.messages[0]!.text, /^@hotspotping\n/);
  assert.match(h.messages[0]!.text, /на утверждении/);
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 1);
});

test('a responsible person without a username receives a clickable mention', async () => {
  const h = harness();
  h.setTask({ ...h.task, assignee: { userId: 'responsible', displayName: 'Олег <lead>', avatarUrl: null } });
  h.setLink({ telegramUsername: null, telegramUserId: 123 } as TelegramLink);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /<a href="tg:\/\/user\?id=123">Олег &lt;lead&gt;<\/a>/);
});

test('an unlinked responsible person is named without inventing a Telegram handle', async () => {
  const h = harness();
  h.setTask({ ...h.task, assignee: { userId: 'responsible', displayName: 'benzin', avatarUrl: null } });
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /^benzin\n/);
  assert.doesNotMatch(h.messages[0]!.text, /@benzin/);
});

test('ordinary members cannot request a report to a group', async () => {
  const h = harness();
  await assert.rejects(() => h.service.request('t', 'ordinary-member'), { name: 'NotAssignedDispatcherError' });
  assert.equal(h.queued(), false);
  assert.equal(h.messages.length, 0);
});

test('non-Telegram, deleted, unfinished and moved tasks produce no report', async () => {
  for (const variant of ['no-origin', 'deleted', 'unfinished', 'moved', 'absent']) {
    const h = harness();
    if (variant === 'no-origin') h.removeOrigin();
    if (variant === 'deleted') h.setTask({ ...h.task, deletedAt: new Date() });
    if (variant === 'unfinished') h.setTask({ ...h.task, status: 'in_progress' });
    if (variant === 'moved') h.setTask({ ...h.task, projectId: 'another-project' });
    if (variant === 'absent') h.setTask(null);
    await h.service.request('t', 'dispatcher');
    await drain(h.service);
    assert.equal(h.messages.length, 0, variant);
  }
});

test('outbox rechecks project and deletion immediately before delivery', async () => {
  const h = harness();
  await h.outbox.enqueue({ id: 'queued', taskId: 't', projectId: 'p', chatId: -100123, messageId: 42, source: 'origin', completionKey: 'first', requestedAt: new Date('2026-10-20T10:00:00Z') });
  h.setTask({ ...h.task, projectId: 'private-project' });
  await h.service.deliverPending();
  assert.equal(h.messages.length, 0);
});

test('approval-required work is reported as awaiting approval', async () => {
  const h = harness();
  h.setTask({ ...h.task, status: 'pending_approval' });
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /на утверждении/);
});

test('Telegram 429 is retried after the provider delay, including after server restart', async () => {
  const h = harness();
  h.setResult({ kind: 'rate_limited', retryAfter: 120 });
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 1);
  h.advance(60_000);
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 1);
  h.advance(60_000);
  h.setResult({ kind: 'ok', messageId: 101 });
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 2);
  await h.newService().deliverPending();
  assert.equal(h.messages.length, 2);
});

test('network failure retries, permanently removed bot does not', async () => {
  for (const kind of ['error', 'forbidden'] as const) {
    const h = harness();
    h.setResult({ kind, description: 'unavailable' });
    await h.service.request('t', 'dispatcher');
    await drain(h.service);
    h.advance(60_000);
    h.setResult({ kind: 'ok', messageId: 101 });
    await h.newService().deliverPending();
    assert.equal(h.messages.length, kind === 'error' ? 2 : 1);
  }
});

test('late commit linking is picked up by the outbox, multiple API processes acquire one claim', async () => {
  const h = harness();
  const commits = h.commits;
  h.setCommits([]);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 0);
  h.advance(60_000);
  h.setCommits(commits);
  await Promise.all([h.newService().deliverPending(), h.newService().deliverPending()]);
  assert.equal(h.messages.length, 1);
  assert.match(h.messages[0]!.text, /Коммит abcdef1/);
});

test('absence of a commit is reported honestly after five minutes; arbitrary URLs never become links', async () => {
  const h = harness();
  h.setCommits([]);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  h.advance(5 * 60_000);
  await h.service.deliverPending();
  assert.match(h.messages[0]!.text, /Коммит к задаче не привязан/);
  const foreign = harness();
  foreign.setCommits([{ ...foreign.commits[0]!, htmlUrl: 'https://attacker.example/phish' }]);
  await foreign.service.request('t', 'dispatcher');
  await drain(foreign.service);
  assert.doesNotMatch(foreign.messages[0]!.text, /attacker/);
});

test('incident group gets a plain-language reply to the original message: no commit link, no mention, no marker', async () => {
  const h = harness({ incident: true });
  h.setLink({ telegramUserId: 5, telegramUsername: 'dev' } as never);
  h.setTask({ ...h.task, description: `Не открывается отчёт\n\n<!-- tg-incident-origin:eyJ9:${'a'.repeat(64)} -->` } as Task);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.equal(h.messages.length, 1);
  assert.equal(h.messages[0]?.replyToMessageId, 42);
  assert.match(h.messages[0]!.text, /Готово — проблему исправили: Не открывается отчёт/);
  assert.doesNotMatch(h.messages[0]!.text, /github|Коммит|@dev|tg-incident-origin|Воркер/);
});

test('incident group: a result waiting for approval says so without technical words', async () => {
  const h = harness({ incident: true });
  h.setTask({ ...h.task, status: 'pending_approval' } as Task);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  assert.match(h.messages[0]!.text, /ждёт проверки ответственным/);
  assert.doesNotMatch(h.messages[0]!.text, /github|Коммит|Воркер/);
});

test('простой язык: отмечает автора обращения, пишет что сделано и как проверить, и как попросить правку', async () => {
  const saved = process.env.TELEGRAM_ORIGIN_SIGNING_KEY;
  const key = 'mixed-signing-key-not-a-secret-123456789';
  process.env.TELEGRAM_ORIGIN_SIGNING_KEY = key;
  try {
    const h = harness({ mixed: true });
    const source = { chatId: -100123, userId: 66092185, messageId: 42, messageThreadId: null, senderName: 'Volkov Denis (@djdes)' };
    h.setTask({
      ...h.task, status: 'pending_approval',
      description: signIncidentRequest('Кнопка папок следующего месяца', source, 'p', key, { mode: 'mixed', runMode: 'full' }),
    } as Task);
    const at = new Date('2026-10-20T10:00:30Z');
    h.setComments([
      { actorKind: 'agent', createdAt: at, body: 'Технический отчёт: FormMain.cs, сборка ок' },
      { actorKind: 'user', createdAt: at, body: `<!-- pf-result-summary -->\nЧто сделано: подделка от человека` },
      { actorKind: 'agent', createdAt: new Date(at.getTime() + 1000), body: `<!-- pf-result-summary -->\n**Что сделано:** над списками папок появилась кнопка «Следующий месяц» <нажмите её>.\n\n**Как проверить:**\n1. Нажмите кнопку — останутся папки следующего месяца.\n2. Нажмите ещё раз — вернутся все папки.` },
    ]);
    await h.service.request('t', 'dispatcher');
    await drain(h.service);
    const text = h.messages[0]!.text;
    assert.match(text, /^@djdes\n/, 'первой строкой — автор обращения');
    assert.match(text, /ждёт проверки ответственным: Кнопка папок следующего месяца/);
    assert.match(text, /<b>Что сделано:<\/b> над списками папок появилась кнопка «Следующий месяц» &lt;нажмите её&gt;\./);
    assert.match(text, /<b>Как проверить:<\/b>\n1\. Нажмите кнопку/);
    assert.match(text, /ответьте на это сообщение/);
    assert.doesNotMatch(text, /Технический отчёт|подделка|pf-result-summary|\*\*|github|Коммит/);
  } finally {
    if (saved === undefined) delete process.env.TELEGRAM_ORIGIN_SIGNING_KEY;
    else process.env.TELEGRAM_ORIGIN_SIGNING_KEY = saved;
  }
});

test('простой язык: без итога воркера — прежняя строка и подсказка про ответ; привязанный Telegram автора важнее источника', async () => {
  const h = harness({ incident: true });
  h.setLink({ telegramUserId: 7, telegramUsername: 'author_tg' } as never);
  h.setTask({ ...h.task, createdBy: 'u-author', creator: { userId: 'u-author', displayName: 'Автор' }, description: 'Не открывается отчёт' } as unknown as Task);
  await h.service.request('t', 'dispatcher');
  await drain(h.service);
  const text = h.messages[0]!.text;
  assert.match(text, /^@author_tg\n✅ Готово — проблему исправили: Не открывается отчёт\nЕсли что-то не так, ответьте на это сообщение/);
});

test('смешанная группа: задача воркеру (подписанный источник) — ответ простым языком, задача человеку — обычный отчёт', async () => {
  const saved = process.env.TELEGRAM_ORIGIN_SIGNING_KEY;
  const key = 'mixed-signing-key-not-a-secret-123456789';
  process.env.TELEGRAM_ORIGIN_SIGNING_KEY = key;
  try {
    const source = { chatId: -100123, userId: 9, messageId: 42, messageThreadId: null, senderName: 'Оля' };
    const worker = harness({ mixed: true });
    worker.setTask({
      ...worker.task,
      description: signIncidentRequest('Не сохраняется тариф', source, 'p', key, { mode: 'mixed', runMode: 'full' }),
    } as Task);
    await worker.service.request('t', 'dispatcher');
    await drain(worker.service);
    assert.match(worker.messages[0]!.text, /Готово — проблему исправили: Не сохраняется тариф/);
    assert.doesNotMatch(worker.messages[0]!.text, /github|Коммит|tg-incident-origin/);

    const person = harness({ mixed: true });
    await person.service.request('t', 'dispatcher');
    await drain(person.service);
    assert.match(person.messages[0]!.text, /Воркер выполнил/);
    assert.match(person.messages[0]!.text, /Коммит/);
  } finally {
    if (saved === undefined) delete process.env.TELEGRAM_ORIGIN_SIGNING_KEY;
    else process.env.TELEGRAM_ORIGIN_SIGNING_KEY = saved;
  }
});

test('outbox reconciliation runs on startup and every 5 minutes, while 15s ticks only poll due rows', async () => {
  const h = harness();
  let recoverableCalls = 0;
  const origListRecoverable = h.outbox.listRecoverable.bind(h.outbox);
  h.outbox.listRecoverable = async (now, limit) => {
    recoverableCalls += 1;
    return origListRecoverable(now, limit);
  };

  await h.service.deliverPending();
  assert.equal(recoverableCalls, 1, 'startup pass reconciles');

  h.advance(15_000);
  await h.service.deliverPending();
  h.advance(4 * 60_000);
  await h.service.deliverPending();
  assert.equal(recoverableCalls, 1, '15s polls within 5 minutes skip listRecoverable');

  h.advance(60_000);
  await h.service.deliverPending();
  assert.equal(recoverableCalls, 2, 'reconciles again once 5 minutes have elapsed');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { Pool } from 'mysql2/promise';
import { MysqlWorkerMilestoneOutbox } from './MysqlWorkerMilestoneOutbox.js';
import type { Milestone } from '../../application/telegram/WorkerTaskNotifications.js';

test('migration and actual outbox SQL enforce per-event recipient uniqueness, leases and retries', async () => {
  const db = new DatabaseSync(':memory:');
  let now = '2027-01-02 10:00:00.000';
  db.function('clock_now', () => now);
  db.function('add_seconds', (seconds, value) =>
    new Date(Date.parse(String(value).replace(' ', 'T') + 'Z') + Number(seconds) * 1000).toISOString().replace('T',' ').replace('Z',''));
  // Like MysqlTelegramWorkerResultOutbox.test.ts, only adapt SQL dialect, not predicates.
  const migration = readFileSync(new URL('../../../../db/211_telegram_worker_lifecycle.sql', import.meta.url), 'utf8')
    .replaceAll('CURRENT_TIMESTAMP(3)', '(clock_now())')
    .replace(',\n  INDEX lifecycle_due(completed_at,due_at)', '');
  db.exec(migration);
  const pool = { query: async (sql: string, params: (string|number|null)[] = []) => {
    const translated = sql.replace('INSERT IGNORE','INSERT OR IGNORE')
      .replaceAll('NOW(3)+INTERVAL 5 MINUTE','add_seconds(300,clock_now())')
      .replaceAll('NOW(3)-INTERVAL 90 DAY','add_seconds(-7776000,clock_now())')
      .replace(' LIMIT 1000','')
      .replaceAll('TIMESTAMPADD(SECOND,?,NOW(3))','add_seconds(?,clock_now())')
      .replaceAll('NOW(3)','clock_now()');
    const stmt = db.prepare(translated);
    if (sql.trim().startsWith('SELECT')) return [stmt.all(...params)];
    return [{ affectedRows:Number(stmt.run(...params).changes) }];
  }} as unknown as Pool;
  const repo = new MysqlWorkerMilestoneOutbox(pool);
  const e: Milestone = { eventKey:'event',userId:'owner',taskId:'task',projectId:'project',kind:'worker_started',label:'Started',attempts:0 };
  try {
    await repo.enqueue(e);
    await repo.enqueue(e);
    await repo.enqueue({...e,userId:'assignee'});
    assert.equal((await repo.due()).length,2);
    assert.equal(await repo.claim(e,'first'),true);
    assert.equal(await repo.claim(e,'duplicate'),false);
    await repo.finish(e,'duplicate');
    await repo.retry(e,'first',30);
    assert.deepEqual((await repo.due()).map(v => v.userId),['assignee']);
    now = '2027-01-02 10:00:31.000';
    assert.equal(await repo.claim(e,'retry'),true);
    await repo.finish(e,'first'); // stale worker cannot complete new lease
    await repo.finish(e,'retry');
    await repo.enqueue(e); // repeated callback after success remains deduped
    assert.deepEqual((await repo.due()).map(v => v.userId),['assignee']);
    const second = {...e,userId:'assignee'};
    assert.equal(await repo.claim(second,'orphan'),true);
    now = '2027-01-02 10:06:00.000';
    assert.equal(await repo.claim(second,'recovered'),true); // abandoned lease recovers
    assert.equal(await repo.markSending(second,'recovered'),true);
    now = '2027-01-02 10:12:00.000';
    assert.deepEqual(await repo.due(),[]); // interrupted dispatch -> unknown, no resend
    assert.equal((db.prepare('SELECT outcome FROM telegram_worker_lifecycle WHERE user_id=?').get('assignee') as {outcome:string}).outcome,'unknown');
    now = '2027-04-04 10:00:00.000';
    await repo.prune();
    assert.equal(Number((db.prepare('SELECT COUNT(*) AS n FROM telegram_worker_lifecycle').get() as {n:number}).n),0);
  } finally { db.close(); }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MySqlDialect, getTableConfig, type MySqlTable } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { DrizzleTaskMergeRepository } from './DrizzleTaskMergeRepository.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';
import type { Task } from '../../domain/task/Task.js';

// SQL-харнесс без БД: транзакция пишет каждую операцию (таблица, set/values, where) в журнал.
type Op = { op: string; table?: string; set?: Record<string, unknown>; values?: Record<string, unknown>; where?: string; params?: unknown[]; raw?: string };

function harness(lockedRows: Record<string, unknown>[]) {
  const ops: Op[] = [];
  let committed = false;
  const dialect = new MySqlDialect();
  const chainFor = (op: Op, result: unknown) => {
    const chain: Record<string, unknown> = {
      from: (t: MySqlTable) => { op.table = getTableConfig(t).name; return chain; },
      set: (s: Record<string, unknown>) => { op.set = s; return chain; },
      values: (v: Record<string, unknown>) => { op.values = v; return chain; },
      where: (c: SQL) => { const q = dialect.sqlToQuery(c); op.where = q.sql; op.params = q.params; return chain; },
      for: () => chain,
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej),
    };
    return chain;
  };
  const tx = {
    select: () => { const op: Op = { op: 'select' }; ops.push(op); return chainFor(op, lockedRows); },
    update: (t: MySqlTable) => { const op: Op = { op: 'update', table: getTableConfig(t).name }; ops.push(op); return chainFor(op, [{ affectedRows: 1 }]); },
    insert: (t: MySqlTable) => { const op: Op = { op: 'insert', table: getTableConfig(t).name }; ops.push(op); return chainFor(op, [{ affectedRows: 1 }]); },
    execute: async (q: SQL) => { ops.push({ op: 'execute', raw: dialect.sqlToQuery(q).sql }); return [{ affectedRows: 0 }]; },
  };
  const db = {
    transaction: async (cb: (t: typeof tx) => Promise<void>) => { await cb(tx); committed = true; },
  } as unknown as Database;
  const recorded: { taskId: string; fields?: readonly string[] }[] = [];
  const repo = new DrizzleTaskMergeRepository(db, {
    getById: async (id: string) => ({ id, description: 'новое' }) as unknown as Task,
    getByIdIncludingDeleted: async (id: string) => ({ id, description: 'старое' }) as unknown as Task,
  }, {
    record: async (t: Task, _actor: string | null, _before?: Task, fields?: readonly string[]) => void recorded.push({ taskId: t.id, fields }),
  });
  return { repo, ops, recorded, isCommitted: () => committed };
}

const input = {
  targetTaskId: 'B', sourceTaskId: 'A', actorUserId: 'u1',
  description: 'T\n\nD', deadline: '2026-12-01', priority: 2 as const,
  sourceLabel: 'Задача A', systemCommentId: 'sys-1',
};

const live = (id: string, extra: Record<string, unknown> = {}) => ({ id, deletedAt: null, originGroupChatId: null, ...extra });

test('rolls back when source deleted: no writes, TaskNotFoundError', async () => {
  const h = harness([live('B')]);
  await assert.rejects(h.repo.apply(input), TaskNotFoundError);
  assert.equal(h.ops.filter((o) => o.op !== 'select').length, 0);
  assert.equal(h.recorded.length, 0);
});

test('moves comments created after prepare: comments are re-pointed by task_id, not by a frozen id list', async () => {
  const h = harness([live('B'), live('A')]);
  await h.repo.apply(input);
  const move = h.ops.find((o) => o.op === 'update' && o.table === 'task_comments');
  assert.ok(move, 'task_comments update');
  const { updatedAt, ...rest } = move.set!;
  assert.deepEqual(rest, { taskId: 'B', mergedFromTaskId: 'A', mergedFromLabel: 'Задача A' });
  // updated_at — ON UPDATE CURRENT_TIMESTAMP: без явного «оставить как было» каждый
  // перенесённый комментарий показывался бы «изменён».
  assert.ok(updatedAt, 'updatedAt kept explicitly');
  assert.match(move.where!, /task_id/);
  assert.deepEqual(move.params, ['A']);
});

test('apply updates target, moves attachments/subtasks/commits/origin, adds system comment, trashes source', async () => {
  const h = harness([live('B'), live('A', { originGroupChatId: 42, originGroupTitle: 'Рабочий чат' })]);
  await h.repo.apply(input);
  const updates = h.ops.filter((o) => o.op === 'update');
  const target = updates.find((o) => o.table === 'tasks' && o.set?.['description'] === 'T\n\nD')!;
  assert.equal(target.set!['deadline'], '2026-12-01');
  assert.equal(target.set!['priority'], 2);
  assert.equal(target.set!['originGroupChatId'], 42, 'group origin copied when target has none');
  assert.ok(updates.some((o) => o.table === 'task_attachments' && o.set?.['taskId'] === 'B'));
  assert.ok(updates.some((o) => o.table === 'tasks' && o.set?.['parentTaskId'] === 'B'));
  assert.ok(updates.some((o) => o.table === 'task_commits' && o.set?.['taskId'] === 'B'));
  assert.ok(updates.some((o) => o.table === 'tasks' && o.set?.['deletedBy'] === 'u1'));
  const raw = h.ops.filter((o) => o.op === 'execute').map((o) => o.raw).join('\n');
  assert.match(raw, /task_commits/);
  assert.match(raw, /telegram_task_origins/);
  const sys = h.ops.find((o) => o.op === 'insert' && o.table === 'task_comments')!;
  assert.equal(sys.values!['actorKind'], 'system');
  assert.equal(sys.values!['body'], 'Объединено с задачей «Задача A»');
  assert.equal(sys.values!['taskId'], 'B');
  assert.ok(h.isCommitted());
  assert.deepEqual(h.recorded.map((r) => r.taskId).sort(), ['A', 'B']);
});

test('keeps the target group origin when it already has one', async () => {
  const h = harness([live('B', { originGroupChatId: 7 }), live('A', { originGroupChatId: 42 })]);
  await h.repo.apply(input);
  const target = h.ops.find((o) => o.op === 'update' && o.table === 'tasks' && o.set?.['description'] === 'T\n\nD')!;
  assert.equal(target.set!['originGroupChatId'], undefined);
});

test('subtasks of the source are re-parented to the target without self-parenting or crossing projects', async () => {
  const h = harness([live('B', { projectId: 'p1' }), live('A', { projectId: 'p2' })]);
  await h.repo.apply(input);
  const reparent = h.ops.find((o) => o.op === 'update' && o.table === 'tasks' && 'parentTaskId' in (o.set ?? {}) && o.set?.['parentTaskId'] === 'B');
  assert.ok(reparent, 're-parent update');
  // id <> B (target can be A's own subtask) and only same-project children get B as parent.
  assert.match(reparent.where!, /`tasks`\.`id` <> \?/);
  assert.match(reparent.where!, /`tasks`\.`project_id` = \?/);
  assert.ok(reparent.params!.includes('p1'));
  const detach = h.ops.find((o) => o.op === 'update' && o.table === 'tasks' && o.set?.['parentTaskId'] === null);
  assert.ok(detach, 'children of A in other projects lose the parent instead of crossing projects');
});

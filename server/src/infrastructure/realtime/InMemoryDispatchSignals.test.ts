import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryDispatchSignals } from './InMemoryDispatchSignals.js';
import { remainingMs } from '../../domain/ai-prompt/dispatchPolicy.js';
import { declaredSource } from '../../presentation/ai-text/textSources.js';
import { DispatchingKbStore } from '../kb/DispatchingKbStore.js';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectKbStore } from '../../application/kb/ProjectKbStore.js';

test('signals are scoped, coalesced and delivered across reconnects', async () => {
  const b = new InMemoryDispatchSignals(25);
  const control = new AbortController();
  const read = (user: string, cursor = '') => b.wait(user, cursor, control.signal);
  const a = (await read('a'))!;
  const c = (await read('b'))!;
  assert.deepEqual(a.changed, ['queue','tasks','kb']);
  const waiting = read('a', a.cursor);
  b.notify('b','kb');
  b.notify('a','queue');
  const next = (await waiting)!;
  assert.deepEqual(next.changed, ['queue']);
  assert.deepEqual((await read('b',c.cursor))?.changed, ['kb']);
  b.notify('a','tasks');
  b.notify('a','tasks');
  b.notify('a','kb');
  const combined = (await read('a',next.cursor))!;
  assert.deepEqual(combined.changed, ['tasks','kb']);
  assert.deepEqual((await read('a',combined.cursor))?.changed, []);
});

test('busy listeners are bounded and abort releases a slot synchronously', async () => {
  const b = new InMemoryDispatchSignals(10_000,1);
  const ctl = new AbortController();
  const first = (await b.wait('a','',ctl.signal))!;
  const pending = Array.from({length:3}, () => b.wait('a', first.cursor, ctl.signal));
  assert.equal(await b.wait('a',first.cursor,ctl.signal),null);
  assert.equal(await b.wait('b','',ctl.signal),null);
  ctl.abort();
  assert.ok((await Promise.all(pending)).every(r => r?.changed.length === 0));
  const next = (await b.wait('b','',new AbortController().signal))!;
  assert.notEqual(next.cursor,first.cursor);
  assert.deepEqual((await b.wait('a',first.cursor,new AbortController().signal))?.changed, ['queue','tasks','kb']);
});

test('dispatch deadline includes waiting and clamps clock skew, for both lifetimes', () => {
  assert.equal(remainingMs('compose',new Date(1000),61000),240000);
  assert.equal(remainingMs('compose-advanced',new Date(1000),301000),0);
  assert.equal(remainingMs('text',new Date(1000),910000),0);
  assert.equal(remainingMs('text',new Date(1000),10),900000);
  assert.equal(remainingMs('improve',new Date(1000),10),300000);
});

test('dedicated account token aliases never select a priority operation', () => {
  assert.deepEqual(declaredSource('ralph/shop.example/review'),{sourceId:'token.shop.example', operation:'token.review'});
  assert.deepEqual(declaredSource('ralph/example.test'),{sourceId:'token.example.test'});
  for (const value of ['token', 'my address @example.test', 'ralph/a/b/c','ralph/..', 'ralph/host\nsecret']) {
    assert.equal(declaredSource(value), undefined);
  }
});

test('KB store signals only successful writes for the assigned dispatcher', async () => {
  const project = { dispatcherUserId:'assigned',kbKind:'local' } as Project;
  const calls: string[] = [];
  const backend = {
    write: async () => ({sha:'result'}),
    delete: async () => { throw new Error('conflict'); },
  } as unknown as ProjectKbStore;
  const store = new DispatchingKbStore({local:backend,github:backend,onChange: d=>calls.push(d)});
  assert.equal((await store.write(project,{} as never,'actor')).sha,'result');
  await assert.rejects(() => store.delete(project,{} as never,'actor'),/conflict/);
  await store.write({...project,dispatcherUserId:null},{} as never,'actor');
  assert.deepEqual(calls,['assigned']);
});

test('only a successful enqueue wakes the assigned queue and a wake failure cannot undo the write', async () => {
  const { EnqueueAiPromptJob } = await import('../../application/ai-prompt/EnqueueAiPromptJob.js');
  const log: string[] = [];
  let fail = false;
  const enqueue = new EnqueueAiPromptJob({
    resolveDefaultDispatcherUserId: async () => 'worker',
    rateLimiter: {hit: () => true},
    aiPromptJobs: { create: async () => {
      if (fail) throw new Error('db');
      log.push('created');
      return {id: 'created'};
    } },
    onQueued: (id:string) => { log.push(id); throw new Error('not connected'); },
  } as unknown as ConstructorParameters<typeof EnqueueAiPromptJob>[0]);
  const input = {userId:'sender',mode:'text',projectId:null,text:'sample'} as const;
  assert.equal((await enqueue.execute(input)).id,'created');
  assert.deepEqual(log,['created','worker']);
  fail=true;
  await assert.rejects(enqueue.execute(input),/db/);
  assert.deepEqual(log,['created','worker']);
});

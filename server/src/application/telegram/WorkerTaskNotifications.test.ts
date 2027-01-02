import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkerTaskNotifications, type Milestone } from './WorkerTaskNotifications.js';
import { SendAgentTelegramNotification } from './SendAgentTelegramNotification.js';
import { BroadcastTelegramNotificationByTask } from './BroadcastTelegramNotificationByTask.js';
import { hasVerifiedCsharpFixerOrigin, signCsharpFixerRequest } from './composer/csharpFixerIntake.js';

function setup(assignee = 'owner', unbound = '', fixer = false) {
  let task = { id: 't', projectId:'p', description: 'build & review', assignee: { userId: assignee }, status: 'todo' };
  const events = new Map<string, Milestone>();
  const completed = new Set<string>();
  const key = (e: Milestone) => e.eventKey + e.userId;
  const messages: {chatId:number;text:string}[] = [];
  let rateLimit = false;
  let ambiguous = false;
  const mapped: string[] = [];
  const users = { getTelegramLink: async (id:string) => id === unbound ? null : { tgChatId: id === 'owner' ? 1 : 2, tgStartedAt: new Date(), prefs: {} } };
  const send = new SendAgentTelegramNotification({
    users: users as never, tasks: { getById: async () => task } as never,
    client: { sendMessage: async (msg: {chatId:number;text:string}) => {
      if (rateLimit) { rateLimit = false; return { kind:'rate_limited', retryAfter: 1 }; }
      if (ambiguous) { ambiguous = false; return {kind:'error',description:'connection closed after request'}; }
      messages.push(msg); return {kind:'ok',messageId:messages.length};
    }} as never,
    outbound: { create: async () => {} } as never,
    ralphQuestionMessages: { upsert: async (x:{ralphQuestionId:string}) => { mapped.push(x.ralphQuestionId); } } as never,
    taskMessages: {} as never, idGen: () => 'id', kindToPref: {},
  });
  const svc = new WorkerTaskNotifications({
    tasks: { getById: async () => task as never },
    projects: { getById: async () => ({ id:'p', name:'Test', ownerId:'owner', isInbox:false } as never) },
    members: { listByProject: async () => [{ userId:'owner' },{userId:'assignee'},{userId:'other'}] } as never,
    send, appUrl:'https://example.test',
    completions: { findCompletion: async () => ({ key:'attempt-42',startedAt:new Date() }) },
    comments: { listByTaskFiltered: async () => fixer ? [{ actorKind:'agent', agentName:'csharp-fixer', body:'<!-- csharp-fixer:'+createHash('sha256').update('p\0t').digest('hex')+':result -->' }] as never : [] },
    outbox: {
      enqueue: async e => { if (!events.has(key(e))) events.set(key(e), e); },
      due: async () => [...events.values()].filter(e => !completed.has(key(e))),
      claim: async () => true,
      markSending: async () => true,
      finish: async e => { completed.add(key(e)); },
      retry: async () => {},
    },
  });
  const move = async (status: string, id: string, workerOrigin = true) => {
    const previous = task; task = { ...task, status };
    const event = { task, previous, actorUserId:'owner', changedFields:['status'], workerOrigin, workerEventId:id } as const;
    await svc.onTaskChanged(event as never);
    await svc.onTaskChanged(event as never); // duplicate source callback
  };
  return { svc, send, messages, mapped, move, task: () => task, limit: () => { rateLimit = true; }, ambiguous: () => { ambiguous = true; } };
}

test('accepted start, approval result, and duplicate legacy receipt: one per owner/assignee', async () => {
  const h = setup();
  await h.move('in_progress','start');
  await h.svc.drain();
  await h.move('pending_approval','finish');
  await h.svc.drain();
  assert.equal(h.messages.length,1, 'Ralph status alone is not a finished worker');
  const broadcast = new BroadcastTelegramNotificationByTask({
    tasks: { getById: async () => h.task() as never },
    send:h.send, members: { listApproverUserIdsForProject: async () => ['other'] },
    workerLifecycle:h.svc,
  });
  await broadcast.execute({ taskId:'t',text:'duplicate result',kind:'task_done',respectPrefs:true,skipUserId:'owner' });
  await broadcast.execute({ taskId:'t',text:'retry result',kind:'task_done',respectPrefs:true,skipUserId:'owner' });
  await h.svc.drain();
  await h.move('done','approve',false);
  await h.svc.drain();
  assert.equal(h.messages.length,2);
  assert.match(h.messages[0].text,/начал работу/);
  assert.match(h.messages[1].text,/на утверждении/);
  assert.match(h.messages[0].text,/&amp; review/);
});

test('both distinct authorized recipients, absent binding, explicit question id and retry', async () => {
  const h = setup('assignee','assignee');
  await h.move('in_progress','start');
  h.limit();
  await h.svc.drain();
  assert.equal(h.messages.length,0);
  await h.svc.drain();
  assert.equal(h.messages.length,1);
  await h.move('awaiting_clarification','pause');
  await h.svc.onQuestion(h.task() as never,'qid');
  await h.svc.onQuestion(h.task() as never,'qid');
  await h.svc.drain();
  assert.equal(h.messages.length,2);
  assert.deepEqual(h.mapped,['qid']);
});

test('human move is not a worker start, distinct bound members receive one each', async () => {
  const h = setup('assignee');
  await h.move('in_progress','human',false);
  await h.svc.drain();
  assert.equal(h.messages.length,0);
  await h.move('todo','reset',false);
  await h.move('in_progress','worker');
  await h.svc.drain();
  assert.deepEqual(h.messages.map(m => m.chatId).sort(),[1,2]);
});

test('signed Fixer group source must match authentic prefix and project', () => {
  const config = { chatId:-3, projectId:'p', signingKey:'test-key-with-at-least-thirty-two-characters' };
  const signed = signCsharpFixerRequest('fix this',{chatId:-3,userId:2,messageId:4,messageThreadId:null,senderName:'Test'},config);
  assert.equal(hasVerifiedCsharpFixerOrigin(signed,'p',config),true);
  assert.equal(hasVerifiedCsharpFixerOrigin(signed.replace('fix this','changed'),'p',config),false);
  assert.equal(hasVerifiedCsharpFixerOrigin(signed,'other',config),false);
});

test('CSharpFixer marked terminal move emits result, not a generic comment; question is explicit', async () => {
  const h = setup('owner','',true);
  await h.move('in_progress','start');
  const hash = createHash('sha256').update('p\0t').digest('hex');
  const comment = { id:'c1', taskId:'t', actorKind:'agent', agentName:'csharp-fixer', body:'<!-- csharp-fixer:'+hash+':clarify-1 -->\nЗапрошено уточнение (1/3):\nWhich build?' };
  await h.svc.onComment(comment as never,'p');
  await h.svc.onComment(comment as never,'p');
  await h.move('pending_approval','finish');
  await h.svc.drain();
  assert.equal(h.messages.length,3);
  assert.match(h.messages[1].text,/задал вопрос/);
  assert.match(h.messages[2].text,/на утверждении/);
});

test('uncertain Telegram response is not blindly repeated', async () => {
  const h = setup();
  await h.move('in_progress','start');
  h.ambiguous();
  await h.svc.drain();
  await h.svc.drain();
  assert.equal(h.messages.length,0);
});

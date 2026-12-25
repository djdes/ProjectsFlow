import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotAssignedDispatcherError } from '../../domain/file-sync/errors.js';
import { configureAdminBypass } from '../project/projectAccess.js';
import { agentReplyMarkup } from './agentReplyMarkup.js';
import { authorizeAgentNotification } from './authorizeAgentNotification.js';

configureAdminBypass(async (userId) => userId === 'admin');

const authorize = authorizeAgentNotification({
  tasks: { async getById() { return { id: 't', projectId: 'p' }; } },
  projects: { async getById() { return { id: 'p', dispatcherUserId: 'dispatcher' }; } },
  members: { async findForProject(_p: string, userId: string) { return userId === 'member' ? { userId } : null; } },
} as unknown as Parameters<typeof authorizeAgentNotification>[0]);

const ask = (callerUserId: string, taskId: string | null, recipientUserId: string | null) =>
  authorize({ callerUserId, callerIsAdmin: callerUserId === 'admin', taskId, recipientUserId });

test('only the task dispatcher writes, and only to project members', async () => {
  assert.equal(await ask('dispatcher', 't', 'member'), 'ok');
  assert.equal(await ask('dispatcher', 't', null), 'ok');
  assert.equal(await ask('dispatcher', 't', 'outsider'), 'not_project_member');
  assert.equal(await ask('admin', 't', 'member'), 'ok');
  await assert.rejects(ask('member', 't', 'member'), NotAssignedDispatcherError);
});

test('without a task only a message to yourself is allowed', async () => {
  assert.equal(await ask('dispatcher', null, 'dispatcher'), 'ok');
  assert.equal(await ask('admin', null, 'member'), 'ok');
  assert.equal(await ask('dispatcher', null, 'member'), 'not_dispatcher');
});

test('worker keyboards keep links, this task actions and forced replies only', () => {
  const kept = agentReplyMarkup({
    inline_keyboard: [
      [{ text: 'PR', url: 'https://github.com/o/r/pull/1' }, { text: 'Готово', callback_data: 'nd:t' }],
      [{ text: 'x', login_url: { url: 'https://evil.test' } }, { text: 'y', callback_data: 'nd:other' }],
      [{ text: 'z', url: 'tg://resolve?domain=x' }, { text: 'w', web_app: { url: 'https://a.test' } }],
    ],
  }, 't');
  assert.deepEqual(kept.markup, {
    inline_keyboard: [[{ text: 'PR', url: 'https://github.com/o/r/pull/1' }, { text: 'Готово', callback_data: 'nd:t' }]],
  });
  assert.equal(kept.dropped, true);
  assert.deepEqual(agentReplyMarkup({ force_reply: true, input_field_placeholder: 'Ответ' }, null), {
    markup: { force_reply: true, input_field_placeholder: 'Ответ' },
    dropped: false,
  });
  assert.deepEqual(agentReplyMarkup({ keyboard: [[{ text: 'a' }]] }, 't'), { markup: undefined, dropped: true });
  assert.deepEqual(agentReplyMarkup(undefined, 't'), { markup: undefined, dropped: false });
});

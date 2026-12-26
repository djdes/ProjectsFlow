import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HumanCheckDelivery } from './HumanCheckDelivery.js';

type Outcome = 'ok' | 'fail' | 'hang';

function delivery(email: Outcome, telegram: Outcome) {
  const sent: string[] = [];
  const send = (via: string, outcome: Outcome, text: string): Promise<void> => {
    if (outcome === 'fail') return Promise.reject(new Error('down'));
    if (outcome === 'hang') return new Promise(() => undefined);
    sent.push(`${via}: ${text.includes('123456')}`);
    return Promise.resolve();
  };
  const instance = new HumanCheckDelivery({
    users: {
      getById: async (id: string) => ({ id, email: 'ivan@example.com' }),
      getTelegramLink: async () => ({ tgChatId: 7, tgStartedAt: new Date() }),
      listAdmins: async () => [],
    } as never,
    email: { send: (message) => send('email', email, message.text) },
    telegram: {
      sendMessage: async (input) => {
        // A refusal comes back as a result, not as an exception.
        if (telegram === 'fail') return { kind: 'forbidden', description: 'bot was blocked' };
        await send('telegram', telegram, input.text);
        return { kind: 'ok', messageId: 1 };
      },
    },
  });
  return { instance, sent };
}

const sendCode = async (email: Outcome, telegram: Outcome) => {
  const { instance, sent } = delivery(email, telegram);
  const channel = await instance.sendCode('u1', '123456');
  return { sent: sent.sort(), channel: channel && { kind: channel.kind, hint: channel.hint } };
};

test('the code goes to e-mail and Telegram; either one is enough', async () => {
  assert.deepEqual(await sendCode('ok', 'ok'), {
    sent: ['email: true', 'telegram: true'],
    channel: { kind: 'email', hint: 'i***@example.com и в Telegram' },
  });
  assert.deepEqual(await sendCode('fail', 'ok'), {
    sent: ['telegram: true'],
    channel: { kind: 'telegram', hint: 'ваш Telegram' },
  });
  assert.deepEqual(await sendCode('ok', 'fail'), {
    sent: ['email: true'],
    channel: { kind: 'email', hint: 'i***@example.com' },
  });
  assert.deepEqual(await sendCode('fail', 'fail'), { sent: [], channel: null });
});

test('a Telegram that hangs does not hold the answer once the e-mail is accepted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = delivery('ok', 'hang').instance.sendCode('u1', '123456');
  // Let the e-mail resolve so that the wait for Telegram starts.
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(10_000);
  assert.equal((await pending)?.hint, 'i***@example.com');
});

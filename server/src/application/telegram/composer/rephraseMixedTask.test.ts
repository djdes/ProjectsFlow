import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GenerateLlmText, GenerateLlmTextInput } from '../../llm/LlmTextGenerator.js';
import { rephraseMixedTask, rephrasedDescription } from './rephraseMixedTask.js';

function fakeLlm(reply: string | Error, calls: GenerateLlmTextInput[] = []): GenerateLlmText {
  return {
    async generate(input) {
      calls.push(input);
      if (reply instanceof Error) throw reply;
      return { text: reply, model: 'fake', usage: null, costUsd: null };
    },
  };
}

test('перефразирует сообщение в заголовок и описание, путь передаётся модели целиком', async () => {
  const calls: GenerateLlmTextInput[] = [];
  const text = 'этот микс D:\\YandexDisk\\MIXES\\Gold 151 вернулся, заквадратить @ProjectsFlow_Bot СРОЧНО';
  const res = await rephraseMixedTask(
    fakeLlm('{"title":"Срочно заквадратить микс Gold 151","body":"Микс `D:\\\\YandexDisk\\\\MIXES\\\\Gold 151` вернулся."}', calls),
    'u1', text, 'Yesbeat',
  );
  assert.deepEqual(res, { title: 'Срочно заквадратить микс Gold 151', body: 'Микс `D:\\YandexDisk\\MIXES\\Gold 151` вернулся.' });
  assert.equal(calls.length, 1);
  assert.ok(calls[0]!.input.includes(text));
  assert.ok(calls[0]!.input.includes('Yesbeat'));
  assert.equal(calls[0]!.billedUserId, 'u1');
  assert.equal(rephrasedDescription(res!), '**Срочно заквадратить микс Gold 151**\n\nМикс `D:\\YandexDisk\\MIXES\\Gold 151` вернулся.');
});

test('сбой, битый JSON или пустые поля → null (задача создаётся сырым текстом)', async () => {
  assert.equal(await rephraseMixedTask(fakeLlm(new Error('down')), 'u1', 'текст', 'P'), null);
  assert.equal(await rephraseMixedTask(fakeLlm('не json'), 'u1', 'текст', 'P'), null);
  assert.equal(await rephraseMixedTask(fakeLlm('{"title":"","body":"x"}'), 'u1', 'текст', 'P'), null);
  assert.equal(await rephraseMixedTask(undefined, 'u1', 'текст', 'P'), null);
});

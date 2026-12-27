import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TranslateContent, buildTranslationInstructions } from './TranslateContent.js';
import type { ContentTranslationRepository, SaveContentTranslationInput } from './ContentTranslationRepository.js';
import {
  EmptyTranslatableContentError,
  InvalidTranslationLocaleError,
  TRANSLATION_MAX_LENGTH,
  TranslatableContentTooLongError,
  TranslationUnavailableError,
  hashTranslatableContent,
  type ContentTranslation,
} from '../../domain/translation/ContentTranslation.js';
import { LlmEmptyResponseError } from '../../domain/llm/errors.js';
import type { GenerateLlmTextInput, GenerateLlmTextResult } from '../llm/LlmTextGenerator.js';

const NOW = new Date('2026-12-27T10:00:00Z');

function harness(options: { llm?: 'none'; reply?: string | Error } = {}) {
  const store = new Map<string, ContentTranslation>();
  const saves: SaveContentTranslationInput[] = [];
  const llmCalls: GenerateLlmTextInput[] = [];
  const logs: string[] = [];
  let reply: string | Error = options.reply ?? 'Translated text';

  const translations: ContentTranslationRepository = {
    async find(contentHash, targetLocale) {
      return store.get(`${contentHash}:${targetLocale}`) ?? null;
    },
    async save(record) {
      saves.push(record);
      store.set(`${record.contentHash}:${record.targetLocale}`, {
        contentHash: record.contentHash,
        targetLocale: record.targetLocale,
        translatedText: record.translatedText,
        createdAt: record.createdAt ?? NOW,
      });
    },
  };

  const useCase = new TranslateContent({
    translations,
    llm:
      options.llm === 'none'
        ? null
        : {
            async generate(input): Promise<GenerateLlmTextResult> {
              llmCalls.push(input);
              if (reply instanceof Error) throw reply;
              return { text: reply, model: 'gpt-4o-mini', usage: null, costUsd: null };
            },
          },
    now: () => NOW,
    log: (msg) => logs.push(msg),
  });

  return {
    useCase,
    store,
    saves,
    llmCalls,
    logs,
    setReply(next: string | Error) {
      reply = next;
    },
  };
}

test('returns cached translation without calling LLM on cache hit', async () => {
  const h = harness({ reply: 'Should not be called' });
  const source = 'Fix login button alignment';
  const hash = hashTranslatableContent(source);
  h.store.set(`${hash}:ru`, {
    contentHash: hash,
    targetLocale: 'ru',
    translatedText: 'Починить выравнивание кнопки входа',
    createdAt: NOW,
  });

  const result = await h.useCase.execute({
    text: source,
    targetLocale: 'ru',
    billedUserId: 'user-1',
  });

  assert.deepEqual(result, {
    translatedText: 'Починить выравнивание кнопки входа',
    targetLocale: 'ru',
    cached: true,
  });
  assert.equal(h.llmCalls.length, 0);
  assert.equal(h.saves.length, 0);
});

test('translates on cache miss using fast tier, saves to cache, and hits cache next time', async () => {
  const h = harness({ reply: '  Исправить **баг** в `auth.ts`  ' });
  const source = 'Fix **bug** in `auth.ts`';

  const first = await h.useCase.execute({
    text: source,
    targetLocale: 'ru',
    billedUserId: 'user-42',
  });

  assert.deepEqual(first, {
    translatedText: 'Исправить **баг** в `auth.ts`',
    targetLocale: 'ru',
    cached: false,
  });
  assert.equal(h.llmCalls.length, 1);
  assert.equal(h.llmCalls[0]!.tier, 'fast');
  assert.equal(h.llmCalls[0]!.billedUserId, 'user-42');
  assert.equal(h.llmCalls[0]!.input, source);
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0]!.contentHash, hashTranslatableContent(source));
  assert.equal(h.saves[0]!.targetLocale, 'ru');
  assert.equal(h.saves[0]!.translatedText, 'Исправить **баг** в `auth.ts`');

  // Second request with equivalent CRLF / outer whitespace hits cache without LLM call.
  h.setReply('Different translation');
  const second = await h.useCase.execute({
    text: `  ${source}\r\n`,
    targetLocale: 'ru',
    billedUserId: 'user-99',
  });

  assert.deepEqual(second, {
    translatedText: 'Исправить **баг** в `auth.ts`',
    targetLocale: 'ru',
    cached: true,
  });
  assert.equal(h.llmCalls.length, 1);
});

test('passes billedUserId: null for public board translations', async () => {
  const h = harness({ reply: 'Public board task' });

  const result = await h.useCase.execute({
    text: 'Задача публичной доски',
    targetLocale: 'en',
    billedUserId: null,
  });

  assert.equal(result.cached, false);
  assert.equal(result.targetLocale, 'en');
  assert.equal(result.translatedText, 'Public board task');
  assert.equal(h.llmCalls.length, 1);
  assert.equal(h.llmCalls[0]!.billedUserId, null);
});

test('rejects invalid locale before hitting cache or LLM', async () => {
  const h = harness();

  await assert.rejects(
    () =>
      h.useCase.execute({
        text: 'Hello world',
        targetLocale: 'xx-invalid',
        billedUserId: 'user-1',
      }),
    InvalidTranslationLocaleError,
  );
  assert.equal(h.llmCalls.length, 0);
  assert.equal(h.saves.length, 0);
});

test('rejects empty or whitespace-only text', async () => {
  const h = harness();

  await assert.rejects(
    () =>
      h.useCase.execute({
        text: '   \r\n\t  ',
        targetLocale: 'en',
        billedUserId: 'user-1',
      }),
    EmptyTranslatableContentError,
  );
  assert.equal(h.llmCalls.length, 0);
});

test('rejects text exceeding max length limit', async () => {
  const h = harness();

  await assert.rejects(
    () =>
      h.useCase.execute({
        text: 'a'.repeat(TRANSLATION_MAX_LENGTH + 1),
        targetLocale: 'en',
        billedUserId: 'user-1',
      }),
    TranslatableContentTooLongError,
  );
  assert.equal(h.llmCalls.length, 0);
});

test('throws TranslationUnavailableError when LLM is not configured on cache miss, but still serves cache hit', async () => {
  const h = harness({ llm: 'none' });

  await assert.rejects(
    () =>
      h.useCase.execute({
        text: 'Uncached text',
        targetLocale: 'en',
        billedUserId: 'user-1',
      }),
    TranslationUnavailableError,
  );

  const cachedText = 'Already cached';
  const hash = hashTranslatableContent(cachedText);
  h.store.set(`${hash}:en`, {
    contentHash: hash,
    targetLocale: 'en',
    translatedText: 'Already cached (EN)',
    createdAt: NOW,
  });

  const hit = await h.useCase.execute({
    text: cachedText,
    targetLocale: 'en',
    billedUserId: 'user-1',
  });
  assert.deepEqual(hit, {
    translatedText: 'Already cached (EN)',
    targetLocale: 'en',
    cached: true,
  });
});

test('throws LlmEmptyResponseError without caching when LLM returns blank text', async () => {
  const h = harness({ reply: '   \n  ' });

  await assert.rejects(
    () =>
      h.useCase.execute({
        text: 'Translate me',
        targetLocale: 'de',
        billedUserId: 'user-1',
      }),
    LlmEmptyResponseError,
  );
  assert.equal(h.saves.length, 0);
});

test('LLM instructions preserve Markdown, code blocks, inline code, URLs, @mentions, and HTML comments', async () => {
  const h = harness({
    reply: 'Проверьте `npm test` и @alex на https://example.com <!-- ralph-meta -->',
  });

  await h.useCase.execute({
    text: 'Check `npm test` and @alex at https://example.com <!-- ralph-meta -->',
    targetLocale: 'ru',
    billedUserId: 'user-1',
  });

  assert.equal(h.llmCalls.length, 1);
  const instructions = h.llmCalls[0]!.instructions;
  assert.equal(instructions, buildTranslationInstructions('ru'));
  assert.match(instructions, /Russian \(locale: ru\)/);
  assert.match(instructions, /Markdown/i);
  assert.match(instructions, /fenced code blocks/i);
  assert.match(instructions, /inline code/i);
  assert.match(instructions, /URLs/);
  assert.match(instructions, /@mentions/);
  assert.match(instructions, /HTML comments/);
  assert.match(instructions, /<!-- \.\.\. -->/);
});

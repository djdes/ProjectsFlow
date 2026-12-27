import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSnippet,
  buildTokenVector,
  computeSimilarityScore,
  highlightSnippetSegments,
  scoreDocumentsHybrid,
  stemToken,
  type ScorableDocument,
} from './semanticScoring.js';

function makeDoc(id: string, title: string, bodyText: string): ScorableDocument<string> {
  return {
    id,
    title,
    bodyText,
    vector: buildTokenVector(bodyText, { title }),
    meta: id,
  };
}

test('matches Russian documents when query is typed in English keyboard layout', () => {
  const docs = [
    makeDoc('d1', 'Авторизация пользователей', 'Настроить вход через Telegram и cookie-сессию'),
    makeDoc('d2', 'Бэкап базы данных', 'Ночной дамп MariaDB в объектное хранилище'),
  ];

  // "fdnjhbpfwbz" in EN layout corresponds to "авторизация" in RU layout.
  const hits = scoreDocumentsHybrid(docs, 'fdnjhbpfwbz');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0]?.id, 'd1');
  assert.ok((hits[0]?.score ?? 0) > 0.3);
});

test('matches English documents when query is typed in Russian keyboard layout', () => {
  const docs = [
    makeDoc('d1', 'Update API docs', 'Document OAuth refresh flow and endpoints'),
    makeDoc('d2', 'Fix sidebar layout', 'Adjust spacing on mobile viewports'),
  ];

  // "вщсы" in RU layout corresponds to "docs" in EN layout.
  const hits = scoreDocumentsHybrid(docs, 'вщсы');
  assert.ok(hits.length >= 1);
  assert.equal(hits[0]?.id, 'd1');
});

test('handles Russian morphology and character trigrams across word forms', () => {
  assert.equal(stemToken('авторизация'), stemToken('авторизации'));
  assert.equal(stemToken('платежи'), stemToken('платежей'));

  const docs = [
    makeDoc('d1', 'Уведомления в Telegram', 'Отправка ежедневной сводки уведомлений пользователям'),
    makeDoc('d2', 'Оптимизация изображений', 'Сжатие загруженных картинок в webp'),
    makeDoc('d3', 'Приём платежей', 'Интеграция вебхука платёжного шлюза для подписки'),
  ];

  const hits = scoreDocumentsHybrid(docs, 'настройка уведомления');
  assert.equal(hits[0]?.id, 'd1');

  const paymentHits = scoreDocumentsHybrid(docs, 'вебхук платеж');
  assert.equal(paymentHits[0]?.id, 'd3');
});

test('ranks exact title and multi-term matches higher in hybrid BM25 + cosine scoring', () => {
  const docs = [
    makeDoc('generic', 'Общая заметка', 'Упомянули деплой в конце длинного обсуждения дизайна и макетов'),
    makeDoc('exact', 'Автоматический деплой через GitHub Actions', 'Пайплайн сборки, тестов и деплоя на сервер'),
    makeDoc('unrelated', 'Цветовая палитра', 'Настройка светлой и тёмной темы в Tailwind'),
  ];

  const hits = scoreDocumentsHybrid(docs, 'деплой GitHub Actions');
  assert.equal(hits[0]?.id, 'exact');
  assert.ok((hits[0]?.score ?? 0) > (hits[1]?.score ?? 0));
  assert.ok(!hits.some((h) => h.id === 'unrelated'));
});

test('computeSimilarityScore ranks duplicate tasks high and unrelated tasks low', () => {
  const draft = 'Починить авторизацию через Telegram на мобильном Safari при открытии PWA';
  const nearDuplicate = 'Не работает авторизация через телеграм в мобильном Safari (PWA режим)';
  const partialOverlap = 'Добавить кнопку авторизации через Google OAuth в профиле';
  const unrelated = 'Настроить ежедневный бэкап таблицы логов мониторинга в MariaDB';

  const simDuplicate = computeSimilarityScore(draft, nearDuplicate);
  const simPartial = computeSimilarityScore(draft, partialOverlap);
  const simUnrelated = computeSimilarityScore(draft, unrelated);

  assert.equal(computeSimilarityScore(draft, draft), 1);
  assert.equal(computeSimilarityScore(draft, nearDuplicate), computeSimilarityScore(nearDuplicate, draft));
  assert.ok(simDuplicate >= 0.45, `expected nearDuplicate >= 0.45, got ${simDuplicate}`);
  assert.ok(simDuplicate > simPartial, `expected duplicate (${simDuplicate}) > partial (${simPartial})`);
  assert.ok(simUnrelated < 0.15, `expected unrelated < 0.15, got ${simUnrelated}`);
});

test('buildSnippet and highlightSnippetSegments focus around matched query terms', () => {
  const longText =
    'Вводная часть документа описывает общую архитектуру сервиса и историю изменений за прошлый год. ' +
    'Ключевой модуль репликации кэша работает через Redis и инвалидирует записи при обновлении задач. ' +
    'Дополнительные заметки по оформлению интерфейса и сборке статических ассетов.';

  const snippet = buildSnippet(longText, 'инвалидация кэша Redis', 120);
  assert.ok(snippet.includes('Redis'), `expected snippet to contain Redis: ${snippet}`);
  assert.ok(snippet.length <= 130);

  const segments = highlightSnippetSegments(snippet, 'Redis кэша');
  assert.ok(segments.some((s) => s.match && /redis/i.test(s.text)));
  assert.equal(segments.map((s) => s.text).join(''), snippet);
});

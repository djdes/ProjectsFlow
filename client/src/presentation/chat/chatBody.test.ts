import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderBody } from './chatBody';

const html = (body: string): string => renderToStaticMarkup(createElement('div', null, renderBody(body)));

test('chat message: a link is clickable and opens in a new tab', () => {
  const out = html('Макет: https://www.figma.com/design/Ab?node-id=1-2&t=x-0 смотрите');
  assert.match(out, /<a href="https:\/\/www\.figma\.com\/design\/Ab\?node-id=1-2&amp;t=x-0" target="_blank" rel="noopener noreferrer"/);
  assert.match(out, /смотрите/);
});

test('chat message: trailing punctuation stays outside the link, www. gets https', () => {
  const out = html('См. (www.site.ru).');
  assert.match(out, /href="https:\/\/www\.site\.ru"/);
  assert.match(out, />www\.site\.ru<\/a><span>\)\.<\/span>/);
});

test('chat message: mentions are still highlighted, plain text untouched', () => {
  const out = html('@Анна посмотри');
  assert.match(out, /<span class="font-medium text-primary-ink">@Анна<\/span>/);
  assert.doesNotMatch(html('просто текст'), /<a /);
});

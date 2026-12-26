// IndexNow: ключ лежит на сайте, а скрипт после выкладки отправляет поисковикам только
// изменившиеся страницы.   node --test scripts/submit-indexnow.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDEXNOW_KEY, buildPayload, extractSitemapUrls, pickUrls } from './submit-indexnow.mjs';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const SITE = 'https://projectsflow.ru';
const POSTS = readdirSync(join(ROOT, 'landing/src/content/blog')).filter((f) => f.endsWith('.md'));
const SLUG = POSTS[0].replace(/\.md$/, '');

// Та же форма, что отдаёт прод: карта лендинга + публичные доски (buildMergedSitemapXml).
const SITEMAP = `<?xml version="1.0"?><urlset>
<url><loc>${SITE}/</loc></url>
<url><loc>${SITE}/blog/</loc></url>
${POSTS.map((f) => `<url><loc>${SITE}/blog/${f.replace(/\.md$/, '')}/</loc></url>`).join('\n')}
<url><loc>${SITE}/p/some-board</loc></url>
<url><loc>https://evil.example/blog/x/</loc></url>
<url><loc>http://projectsflow.ru/insecure</loc></url>
</urlset>`;
const URLS = extractSitemapUrls(SITEMAP, SITE);

test('файл ключа лежит в landing/public и содержит тот же ключ', () => {
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
  assert.equal(readFileSync(join(ROOT, 'landing/public', `${INDEXNOW_KEY}.txt`), 'utf8'), INDEXNOW_KEY);
});

test('из карты берутся только https-адреса своего сайта', () => {
  assert.equal(URLS.length, POSTS.length + 3);
  assert.ok(URLS.every((u) => u.startsWith(`${SITE}/`)));
});

test('правка статьи → статья и список журнала', () => {
  const r = pickUrls([`landing/src/content/blog/${SLUG}.md`], URLS, SITE);
  assert.equal(r.mode, 'some');
  assert.deepEqual(r.urls.sort(), [`${SITE}/blog/`, `${SITE}/blog/${SLUG}/`].sort());
});

test('правка лендинга → главная и /blog/, без статей и досок', () => {
  const r = pickUrls(['landing/src/data/pricing.ts'], URLS, SITE);
  assert.deepEqual(r.urls.sort(), [`${SITE}/`, `${SITE}/blog/`].sort());
});

test('правки кабинета и сервера ничего не шлют', () => {
  const r = pickUrls(['client/src/main.tsx', 'server/src/index.ts', 'db/200_x.sql', ''], URLS, SITE);
  assert.deepEqual(r, { mode: 'none', urls: [] });
});

test('удалённая статья (нет в карте) не отправляется', () => {
  const r = pickUrls(['landing/src/content/blog/net-takoy-stati.md'], URLS, SITE);
  assert.deepEqual(r.urls, [`${SITE}/blog/`]);
});

test('--all и первая выкладка скрипта → лендинг и журнал, но не доски пользователей', () => {
  for (const r of [pickUrls([], URLS, SITE, true), pickUrls(['scripts/submit-indexnow.mjs'], URLS, SITE)]) {
    assert.equal(r.mode, 'all');
    assert.equal(r.urls.length, POSTS.length + 2);
    assert.ok(!r.urls.some((u) => u.includes('/p/')));
  }
});

test('тело запроса по протоколу IndexNow', () => {
  assert.deepEqual(buildPayload([`${SITE}/`], SITE), {
    host: 'projectsflow.ru',
    key: INDEXNOW_KEY,
    keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`,
    urlList: [`${SITE}/`],
  });
});

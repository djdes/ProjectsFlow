import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import cookieParser from 'cookie-parser';
import {
  LANDING_LANG_COOKIE,
  decideRootLandingLocale,
  isBotUserAgent,
  parseAcceptLanguage,
  prefersMarkdown,
  resolveLandingMarkdownFile,
  sendLandingHtmlWithAuth,
  sendMarkdownFile,
  setLandingLangCookie,
  shouldRedirectToEnglishLanding,
} from './promoDelivery.js';

test('parseAcceptLanguage orders by q-weight, extracts primary subtags and skips q=0 / wildcard', () => {
  assert.deepEqual(parseAcceptLanguage('en-US,en;q=0.9,ru;q=0.8'), ['en', 'ru']);
  assert.deepEqual(parseAcceptLanguage('fr-FR;q=0.5, de-DE;q=0.9, *;q=0.1'), ['de', 'fr']);
  assert.deepEqual(parseAcceptLanguage('en-GB;q=0, ru-RU;q=0.7'), ['ru']);
  assert.deepEqual(parseAcceptLanguage(undefined), []);
});

test('shouldRedirectToEnglishLanding redirects English/European and preserves Russian/CIS-ru', () => {
  assert.equal(shouldRedirectToEnglishLanding('en-US,en;q=0.9'), true);
  assert.equal(shouldRedirectToEnglishLanding('de-DE,de;q=0.9,en;q=0.8'), true);
  assert.equal(shouldRedirectToEnglishLanding('fr-FR,fr;q=0.8'), true);
  assert.equal(shouldRedirectToEnglishLanding('uk-UA,en;q=0.8'), true);
  assert.equal(shouldRedirectToEnglishLanding('ru-RU,ru;q=0.9,en;q=0.8'), false);
  assert.equal(shouldRedirectToEnglishLanding('be-BY,ru;q=0.9'), false);
  assert.equal(shouldRedirectToEnglishLanding('kk-KZ,ru;q=0.9'), false);
  assert.equal(shouldRedirectToEnglishLanding('uz-UZ,ru;q=0.8'), false);
  assert.equal(shouldRedirectToEnglishLanding('ja-JP,ja;q=0.9'), false);
  assert.equal(shouldRedirectToEnglishLanding(undefined), false);
});

test('isBotUserAgent detects search, social and AI crawlers without matching normal browsers', () => {
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)'), true);
  assert.equal(isBotUserAgent('ClaudeBot/1.0'), true);
  assert.equal(isBotUserAgent('GPTBot/1.0'), true);
  assert.equal(isBotUserAgent('TelegramBot (like TwitterBot)'), true);
  assert.equal(isBotUserAgent('curl/8.7.1'), true);
  assert.equal(
    isBotUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ),
    false,
  );
  assert.equal(isBotUserAgent(undefined), false);
});

test('decideRootLandingLocale respects query param, cookie, bots, hasEnLanding and Accept-Language', () => {
  const browserUa =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

  assert.deepEqual(
    decideRootLandingLocale({ acceptLanguage: 'en-US,en;q=0.9', userAgent: browserUa, hasEnLanding: true }),
    { action: 'redirect_en' },
  );
  assert.deepEqual(
    decideRootLandingLocale({ acceptLanguage: 'ru-RU,en;q=0.9', userAgent: browserUa, hasEnLanding: true }),
    { action: 'serve_ru' },
  );
  assert.deepEqual(
    decideRootLandingLocale({
      acceptLanguage: 'en-US',
      userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)',
      hasEnLanding: true,
    }),
    { action: 'serve_ru' },
  );
  assert.deepEqual(
    decideRootLandingLocale({
      acceptLanguage: 'en-US',
      userAgent: browserUa,
      cookieLang: 'ru',
      hasEnLanding: true,
    }),
    { action: 'serve_ru' },
  );
  assert.deepEqual(
    decideRootLandingLocale({
      acceptLanguage: 'en-US',
      userAgent: browserUa,
      cookieLang: 'en',
      hasEnLanding: true,
    }),
    { action: 'serve_ru' },
  );
  assert.deepEqual(
    decideRootLandingLocale({
      queryLang: 'ru',
      acceptLanguage: 'en-US',
      userAgent: browserUa,
      hasEnLanding: true,
    }),
    { action: 'serve_ru', setCookie: 'ru' },
  );
  assert.deepEqual(
    decideRootLandingLocale({
      queryLang: 'en',
      acceptLanguage: 'ru-RU',
      userAgent: browserUa,
      hasEnLanding: true,
    }),
    { action: 'redirect_en', setCookie: 'en' },
  );
  assert.deepEqual(
    decideRootLandingLocale({ acceptLanguage: 'en-US', userAgent: browserUa, hasEnLanding: false }),
    { action: 'serve_ru' },
  );
});

test('resolveLandingMarkdownFile resolves /en, /en/index.md, /en/llms.txt and HTTP delivery honors Accept-Language & Vary', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-landing-i18n-'));
  const landingDist = path.join(tmpRoot, 'dist');
  fs.mkdirSync(path.join(landingDist, 'en'), { recursive: true });
  fs.writeFileSync(path.join(landingDist, 'index.html'), '<!doctype html><html lang="ru"><body>RU</body></html>');
  fs.writeFileSync(path.join(landingDist, 'index.md'), '# ProjectsFlow RU\n');
  fs.writeFileSync(path.join(landingDist, 'en', 'index.html'), '<!doctype html><html lang="en"><body>EN</body></html>');
  fs.writeFileSync(path.join(landingDist, 'en', 'index.md'), '# ProjectsFlow EN\n');
  fs.writeFileSync(path.join(landingDist, 'en', 'llms.txt'), '# ProjectsFlow\n\n> EN llms\n');

  try {
    assert.equal(resolveLandingMarkdownFile(landingDist, '/en'), path.join(landingDist, 'en', 'index.md'));
    assert.equal(resolveLandingMarkdownFile(landingDist, '/en/'), path.join(landingDist, 'en', 'index.md'));
    assert.equal(resolveLandingMarkdownFile(landingDist, '/en/index.md'), path.join(landingDist, 'en', 'index.md'));
    assert.equal(resolveLandingMarkdownFile(landingDist, '/en/llms.txt'), path.join(landingDist, 'en', 'llms.txt'));
    assert.equal(resolveLandingMarkdownFile(landingDist, '/en/../secret.md'), null);

    const app = express();
    app.use(cookieParser());
    app.get('*.md', async (req, res) => {
      const f = resolveLandingMarkdownFile(landingDist, req.path);
      if (!f) {
        res.status(404).send('# Not Found\n');
        return;
      }
      await sendMarkdownFile(res, f, { explicitMdTwin: true });
    });
    app.get('/', async (req, res) => {
      if (prefersMarkdown(req.headers.accept)) {
        const f = resolveLandingMarkdownFile(landingDist, '/');
        if (f) {
          await sendMarkdownFile(res, f);
          return;
        }
      }
      const decision = decideRootLandingLocale({
        queryLang: typeof req.query.lang === 'string' ? req.query.lang : undefined,
        cookieLang: typeof req.cookies?.[LANDING_LANG_COOKIE] === 'string' ? req.cookies[LANDING_LANG_COOKIE] : undefined,
        acceptLanguage: req.headers['accept-language'],
        userAgent: req.headers['user-agent'],
        hasEnLanding: fs.existsSync(path.join(landingDist, 'en', 'index.html')),
      });
      if (decision.setCookie) setLandingLangCookie(res, decision.setCookie);
      if (decision.action === 'redirect_en') {
        res.setHeader('Vary', 'Accept-Language, Accept, Cookie');
        res.setHeader('Cache-Control', 'no-cache');
        res.redirect(302, '/en/');
        return;
      }
      await sendLandingHtmlWithAuth(res, path.join(landingDist, 'index.html'), false, {
        vary: 'Accept-Language, Accept, Cookie',
      });
    });
    app.get('/en', async (req, res) => {
      if (prefersMarkdown(req.headers.accept)) {
        const f = resolveLandingMarkdownFile(landingDist, req.path);
        if (f) {
          await sendMarkdownFile(res, f);
          return;
        }
      }
      await sendLandingHtmlWithAuth(res, path.join(landingDist, 'en', 'index.html'), false);
    });

    const server = await new Promise<ReturnType<typeof app.listen>>((ok) => {
      const s = app.listen(0, () => ok(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const browserUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0';

    try {
      // 1. First visit with English Accept-Language -> 302 to /en/ with Vary: Accept-Language, Accept, Cookie
      const enRedirect = await fetch(`${baseUrl}/`, {
        redirect: 'manual',
        headers: { 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': browserUa },
      });
      assert.equal(enRedirect.status, 302);
      assert.equal(enRedirect.headers.get('location'), '/en/');
      assert.equal(enRedirect.headers.get('vary'), 'Accept-Language, Accept, Cookie');

      // 2. Explicit ?lang=ru overrides Accept-Language and sets pf_landing_lang=ru cookie
      const explicitRu = await fetch(`${baseUrl}/?lang=ru`, {
        redirect: 'manual',
        headers: { 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': browserUa },
      });
      assert.equal(explicitRu.status, 200);
      assert.match(explicitRu.headers.get('set-cookie') ?? '', /pf_landing_lang=ru/);
      assert.match(await explicitRu.text(), /<html lang="ru">/);

      // 3. With pf_landing_lang=ru cookie, English Accept-Language stays on Russian
      const withCookie = await fetch(`${baseUrl}/`, {
        redirect: 'manual',
        headers: {
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent': browserUa,
          Cookie: `${LANDING_LANG_COOKIE}=ru`,
        },
      });
      assert.equal(withCookie.status, 200);
      assert.match(await withCookie.text(), /<html lang="ru">/);

      // 4. Bot with English Accept-Language gets canonical Russian without redirect
      const botRes = await fetch(`${baseUrl}/`, {
        redirect: 'manual',
        headers: { 'Accept-Language': 'en-US', 'User-Agent': 'Googlebot/2.1' },
      });
      assert.equal(botRes.status, 200);

      // 5. Markdown negotiation on /en and explicit /en/index.md
      const enMdNeg = await fetch(`${baseUrl}/en`, {
        headers: { Accept: 'text/markdown, text/html;q=0.5' },
      });
      assert.equal(enMdNeg.status, 200);
      assert.match(await enMdNeg.text(), /# ProjectsFlow EN/);

      const enMdExplicit = await fetch(`${baseUrl}/en/index.md`);
      assert.equal(enMdExplicit.status, 200);
      assert.equal(enMdExplicit.headers.get('x-robots-tag'), 'noindex, follow');
      assert.match(await enMdExplicit.text(), /# ProjectsFlow EN/);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

import { withAnalytics } from '../seo/analytics.js';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { Request, Response } from 'express';
import type { PublicBoardsIndexEntry } from '../../application/project/PublicBoardSnapshotCache.js';

export const LANDING_LANG_COOKIE = 'pf_landing_lang';
export type LandingLang = 'ru' | 'en';

const CIS_RU_LANGS = new Set(['ru', 'be', 'kk', 'ky', 'uz', 'tg', 'tk', 'hy', 'az']);

const EN_EUROPEAN_LANGS = new Set([
  'en',
  'de',
  'fr',
  'es',
  'it',
  'pt',
  'nl',
  'pl',
  'cs',
  'sk',
  'hu',
  'ro',
  'bg',
  'hr',
  'sl',
  'sr',
  'bs',
  'mk',
  'sq',
  'el',
  'da',
  'sv',
  'nb',
  'nn',
  'no',
  'fi',
  'et',
  'lv',
  'lt',
  'ga',
  'mt',
  'is',
  'ca',
  'eu',
  'gl',
  'cy',
  'uk',
]);

const BOT_UA_RE =
  /\b(bot|crawler|spider|slurp|mediapartners-google|adsbot-google|apis-google|google-inspectiontool|googleother|yandex\w*|bingpreview|facebookexternalhit|facebot|twitterbot|linkedinbot|telegrambot|whatsapp|discordbot|slackbot|applebot|chatgpt-user|oai-searchbot|anthropic-ai|claude-web|perplexity|curl|wget|lighthouse|pagespeed)\b|googlebot|bingbot|duckduckbot|baiduspider|gptbot|claudebot|ccbot|bytespider|semrushbot|ahrefsbot|petalbot|dotbot|mj12bot/i;

/**
 * Разбор заголовка Accept (RFC 9110): true только тогда, когда клиент явно
 * запросил `text/markdown` / `text/x-markdown` с весом q > 0 и не ниже `text/html`.
 */
export function prefersMarkdown(acceptHeader: string | undefined): boolean {
  if (!acceptHeader) return false;
  let mdQ = -1;
  let htmlQ = -1;

  for (const rawPart of acceptHeader.split(',')) {
    const segments = rawPart.trim().split(';');
    const mime = (segments[0] ?? '').trim().toLowerCase();
    if (!mime) continue;
    let q = 1;
    for (let i = 1; i < segments.length; i++) {
      const kv = (segments[i] ?? '').trim().split('=');
      if (kv[0]?.trim().toLowerCase() === 'q') {
        const parsed = Number.parseFloat(kv[1]?.trim() ?? '1');
        if (Number.isFinite(parsed)) q = Math.max(0, Math.min(1, parsed));
      }
    }
    if (mime === 'text/markdown' || mime === 'text/x-markdown') {
      mdQ = Math.max(mdQ, q);
    } else if (mime === 'text/html' || mime === 'application/xhtml+xml') {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  return mdQ > 0 && mdQ >= htmlQ;
}

/**
 * Определяет поисковых роботов, превью-краулеров и AI-ботов, для которых корневой `/`
 * не должен делать языковой 302-редирект.
 */
export function isBotUserAgent(userAgent: string | undefined): boolean {
  if (!userAgent) return false;
  return BOT_UA_RE.test(userAgent);
}

/**
 * Разбирает заголовок Accept-Language (RFC 9110) в упорядоченный по убыванию веса `q`
 * список первичных языковых субтегов (например, `en-US` → `en`). Элементы с `q=0` и `*` пропускаются.
 */
export function parseAcceptLanguage(acceptLanguage: string | undefined): string[] {
  if (!acceptLanguage) return [];
  const parsed: Array<{ primary: string; q: number; index: number }> = [];

  const parts = acceptLanguage.split(',');
  for (let idx = 0; idx < parts.length; idx++) {
    const rawPart = parts[idx] ?? '';
    const segments = rawPart.trim().split(';');
    const tag = (segments[0] ?? '').trim().toLowerCase().replace(/_/g, '-');
    if (!tag || tag === '*') continue;
    let q = 1;
    for (let i = 1; i < segments.length; i++) {
      const kv = (segments[i] ?? '').trim().split('=');
      if (kv[0]?.trim().toLowerCase() === 'q') {
        const val = Number.parseFloat(kv[1]?.trim() ?? '1');
        if (Number.isFinite(val)) q = Math.max(0, Math.min(1, val));
      }
    }
    if (q <= 0) continue;
    const primary = tag.split('-')[0] ?? '';
    if (!primary || !/^[a-z]{2,3}$/.test(primary)) continue;
    parsed.push({ primary, q, index: idx });
  }

  parsed.sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of parsed) {
    if (!seen.has(item.primary)) {
      seen.add(item.primary);
      result.push(item.primary);
    }
  }
  return result;
}

/**
 * true, если основной язык браузера — не русский/СНГ-ru, а английский или европейский.
 */
export function shouldRedirectToEnglishLanding(acceptLanguage: string | undefined): boolean {
  const langs = parseAcceptLanguage(acceptLanguage);
  const primary = langs[0];
  if (!primary) return false;
  if (CIS_RU_LANGS.has(primary)) return false;
  return EN_EUROPEAN_LANGS.has(primary);
}

export interface RootLandingDecisionInput {
  readonly queryLang?: string | undefined;
  readonly cookieLang?: string | undefined;
  readonly acceptLanguage?: string | undefined;
  readonly userAgent?: string | undefined;
  readonly hasEnLanding: boolean;
}

export type RootLandingDecision =
  | { readonly action: 'serve_ru'; readonly setCookie?: 'ru' }
  | { readonly action: 'redirect_en'; readonly setCookie?: 'en' };

/**
 * Безопасное решение по языку первого визита на `GET /` для анонимного HTML-запроса:
 * - `?lang=ru` → сохраняем cookie `pf_landing_lang=ru` и отдаём русский лендинг;
 * - `?lang=en` → сохраняем cookie `pf_landing_lang=en` и 302 на `/en/`;
 * - если cookie `pf_landing_lang` уже задана → не редиректим (уважаем прямой визит на `/`);
 * - боты/краулеры всегда получают канонический `/`;
 * - первый визит с английским/европейским основным языком → 302 на `/en/`.
 */
export function decideRootLandingLocale(input: RootLandingDecisionInput): RootLandingDecision {
  const queryLang = input.queryLang?.trim().toLowerCase();
  if (queryLang === 'ru') {
    return { action: 'serve_ru', setCookie: 'ru' };
  }
  if (queryLang === 'en' && input.hasEnLanding) {
    return { action: 'redirect_en', setCookie: 'en' };
  }

  const cookieLang = input.cookieLang?.trim().toLowerCase();
  if (cookieLang === 'ru' || cookieLang === 'en') {
    return { action: 'serve_ru' };
  }

  if (!input.hasEnLanding) {
    return { action: 'serve_ru' };
  }
  if (isBotUserAgent(input.userAgent)) {
    return { action: 'serve_ru' };
  }
  if (shouldRedirectToEnglishLanding(input.acceptLanguage)) {
    return { action: 'redirect_en' };
  }
  return { action: 'serve_ru' };
}

export function setLandingLangCookie(res: Response, lang: LandingLang): void {
  res.cookie(LANDING_LANG_COOKIE, lang, {
    path: '/',
    maxAge: 365 * 24 * 60 * 60 * 1000,
    sameSite: 'lax',
    httpOnly: false,
  });
}

/**
 * Пропускает обращение к БД в `sessionFromCookie` на всех не-`/api` путях
 * (лендинг, блог, статика, *.md, /llms*.txt, /sitemap.xml, SPA-оболочка)
 * и на публичных read-only эндпоинтах досок, где `req.user` не используется.
 *
 * Исключение внутри `/api/public/boards`: `/:slug/tasks/:taskId/access` и
 * `POST /:slug/clone` используют `req.user` — для них сессия резолвится штатно.
 */
export function shouldSkipSessionLookup(req: Pick<Request, 'method' | 'path'>): boolean {
  const p = req.path || '/';
  if (!p.startsWith('/api/') && p !== '/api') return true;
  if (p.startsWith('/api/public/intake/')) return true;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (p === '/api/health') return true;
  if (p.startsWith('/api/public/boards/')) {
    if (/\/tasks\/[^/]+\/access\/?$/.test(p)) return false;
    return true;
  }
  return false;
}

/**
 * Сопоставляет публичный путь (или `.md`-двойник) с собранным Markdown/llms-файлом в `landingDist`.
 */
export function resolveLandingMarkdownFile(landingDist: string, rawPath: string): string | null {
  const clean = (rawPath || '/').replace(/\/+$/, '') || '/';
  let rel: string | null = null;
  if (clean === '/' || clean === '/landing' || clean === '/index.md' || clean === '/landing.md') {
    rel = 'index.md';
  } else if (clean === '/en' || clean === '/en/index.md' || clean === '/en.md') {
    rel = 'en/index.md';
  } else if (clean === '/en/blog' || clean === '/en/blog.md') {
    rel = 'en/blog.md';
  } else if (clean === '/en/llms.txt') {
    rel = 'en/llms.txt';
  } else if (clean === '/en/llms-full.txt') {
    rel = 'en/llms-full.txt';
  } else if (clean === '/blog' || clean === '/blog.md') {
    rel = 'blog.md';
  } else {
    const m = clean.match(/^\/((?:resources|pricing)|(?:blog|features|tools|knowledge|templates|compare|solutions|glossary)(?:\/[a-z0-9-]+)?)(?:\.md)?$/);
    if (m?.[1]) rel = m[1] + '.md';
  }
  if (!rel) return null;
  const abs = resolve(landingDist, rel);
  if (!abs.startsWith(landingDist + sep)) return null;
  return existsSync(abs) ? abs : null;
}

export async function sendMarkdownFile(
  res: Response,
  filePath: string,
  opts?: { explicitMdTwin?: boolean },
): Promise<void> {
  const content = await readFile(filePath, 'utf8');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Vary', 'Accept');
  res.setHeader('Cache-Control', opts?.explicitMdTwin ? 'public, max-age=300' : 'no-cache');
  if (opts?.explicitMdTwin) {
    res.setHeader('X-Robots-Tag', 'noindex, follow');
  }
  res.status(200).send(content);
}

/**
 * Отдаёт собранную Astro-страницу с `Vary` и при наличии
 * сессионной cookie подставляет `data-auth="authed"` прямо в тег `<html>` (0 SQL, 0 мигания CTA).
 */
export async function sendLandingHtmlWithAuth(
  res: Response,
  filePath: string,
  isAuthed: boolean,
  enrichOrOpts?: ((html: string) => string) | { readonly vary?: string; readonly enrich?: (html: string) => string },
): Promise<void> {
  const enrich = typeof enrichOrOpts === 'function' ? enrichOrOpts : enrichOrOpts?.enrich;
  const vary = typeof enrichOrOpts === 'function' ? undefined : enrichOrOpts?.vary;
  let html = await readFile(filePath, 'utf8');
  if (isAuthed) {
    html = html.replace(/<html\b(?![^>]*\bdata-auth=)/i, '<html data-auth="authed"');
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Vary', vary ?? 'Accept, Cookie');
  res.status(200).send(withAnalytics(enrich ? enrich(html) : html));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildMergedSitemapXml(
  landingDist: string,
  indexedBoards: readonly PublicBoardsIndexEntry[],
  siteOrigin = 'https://projectsflow.ru',
): Promise<string | null> {
  const staticSitemapPath = resolve(landingDist, 'sitemap.xml');
  const base = siteOrigin.replace(/\/+$/, '');
  const extraEntries = indexedBoards
    .map((b) => {
      const lastmod = b.updatedAt.slice(0, 10);
      return `  <url><loc>${escapeXml(`${base}/p/${b.slug}`)}</loc><lastmod>${escapeXml(lastmod)}</lastmod></url>`;
    })
    .join('\n');

  if (existsSync(staticSitemapPath)) {
    const raw = await readFile(staticSitemapPath, 'utf8');
    if (!extraEntries) return raw;
    return raw.replace('</urlset>', `${extraEntries}\n</urlset>`);
  }

  if (!extraEntries) return null;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${extraEntries}\n</urlset>\n`;
}

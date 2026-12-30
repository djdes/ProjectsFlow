// Manual workstation command. This never loads the server's environment or sends a token to the site.
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'parse5';
import { ProviderClient, origin, sitemapUrl, reportError } from '../server/src/infrastructure/seo/providerClient.ts';
import { WebmasterReports } from '../server/src/infrastructure/seo/webmasterReports.ts';

async function publicCode(request) {
  const page = await request(origin, {
    redirect:'error', signal:AbortSignal.timeout(15000), headers:{Accept:'text/html','Accept-Language':'ru'},
  });
  if (page.status !== 200 || !/^text\/html\b/i.test(page.headers.get('content-type') ?? '')) {
    await page.body?.cancel();
    return;
  }
  const doc = parse(await page.text());
  const html = doc.childNodes.find(node => node.tagName === 'html');
  const head = html?.childNodes.find(node => node.tagName === 'head');
  const tags = head?.childNodes.filter(node => node.tagName === 'meta' &&
    node.attrs.some(attr => attr.name === 'name' && attr.value === 'yandex-verification'));
  if (tags?.length === 1) return tags[0].attrs.find(attr => attr.name === 'content')?.value;
}

async function comparePages(api,request) {
  const response = await request(sitemapUrl,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if (response.status !== 200 || !/^(?:text|application)\/xml\b/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw new Error();
  }
  const xml = await response.text();
  const urls = new Set();
  for (const [,url] of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    // Match canonical public pages only. Do not fetch any URL from XML or the provider's sample.
    if (/^https:\/\/projectsflow\.ru\/(?:[a-z0-9-]+\/)*$/.test(url) && !url.startsWith(origin + 'p/')) urls.add(url);
  }
  if (!urls.has(origin) || !urls.has(origin+'blog/')) throw new Error();
  const {available,fetched,dates} = await api.searchSamples(urls);
  const pages = Array.from(urls,url => ({url,version:dates.get(url) ?? null}));
  return {status:'pages',available,fetched,matched:dates.size,pages};
}

export async function saveComparison(result, directory = '.cache/reports') {
  const rows = ['URL;В выборке Яндекса;Дата версии страницы'];
  for (const {url,version} of result.pages) {
    rows.push([url,version ? 'Есть' : 'Нет в выборке',version ?? ''].join(';'));
  }
  await mkdir(directory,{recursive:true,mode:0o700});
  const name = resolve(directory,'ProjectsFlow-Webmaster-'+new Date().toISOString().replace(/[:.]/g,'-')+'.csv');
  await writeFile(name,'\uFEFF'+rows.join('\r\n')+'\r\n',{flag:'wx',mode:0o600});
  return name;
}

export async function webmaster(action, token, request = fetch) {
  const client = new ProviderClient({SEO_WEBMASTER_TOKEN:token},request);
  const api = new WebmasterReports(client);
  if (!api.configured()) throw new Error('Для команды нужен локальный SEO_WEBMASTER_TOKEN.');
  if (!['status','add','verify','sitemap','pages'].includes(action)) throw new Error('Укажите status, add, verify, sitemap или pages.');
  try {
    if (action === 'pages') return await comparePages(api,request);
    if (action === 'sitemap') {
      const result = await api.submitSitemap();
      return { status:result.added ? 'sitemapSubmitted' : 'sitemapPresent' };
    }
    const published = action === 'verify' ? await publicCode(request) : undefined;
    const state = await api.setup(action,published);
    if (state.status === 'needsTag' && state.publicCode === token) throw new Error();
    return state;
  } catch (e) {
    throw new Error(reportError(e).message);
  }
}

function describe(result) {
  switch (result.status) {
    case 'absent': return 'Сайт отсутствует. Для добавления выполните npm run seo:webmaster -- add.';
    case 'needsTag': return 'Публичный код SEO_YANDEX_VERIFICATION — ' + result.publicCode +
      '. Сверьте его с метатегом главной страницы после выкладки и выполните npm run seo:webmaster -- verify.';
    case 'pending': return 'Подтверждение уже началось. Проверьте статус позднее.';
    case 'submitted': return 'Яндекс принял запрос подтверждения. Проверьте статус командой npm run seo:webmaster.';
    case 'verified': return 'Права подтверждены. ' + (result.sitemap ? 'Карта уже добавлена.' :
      'В списке добавленных вручную карты нет. Для регистрации выполните npm run seo:webmaster -- sitemap.');
    case 'pages': return 'В выборке Яндекса найдены ' + result.matched + ' из ' + result.pages.length +
      ' адресов карты сайта. Прочитано примеров ' + result.fetched + ' из ' + result.available +
      '. По отсутствующим URL статус индексации неизвестен.';
    case 'sitemapSubmitted': return 'Яндекс принял запрос на добавление карты сайта.';
    case 'sitemapPresent': return 'Карта уже добавлена.';
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const action = process.argv.length > 3 ? 'invalid' : process.argv[2] ?? 'status';
    const result = await webmaster(action,process.env.SEO_WEBMASTER_TOKEN);
    console.log('projectsflow.ru — ' + describe(result));
    if (result.status === 'pages') console.log('Файл сверки —',await saveComparison(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

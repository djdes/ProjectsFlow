import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { get, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IndexNowGateway } from '../../infrastructure/seo/IndexNowGateway.js';
import { IndexNotice } from '../../application/seo/IndexNotice.js';
import { PublicPageProbe } from '../../infrastructure/seo/PublicPageProbe.js';
import { SiteCheck } from '../../application/seo/SiteCheck.js';
import { SeoService } from '../../application/seo/SeoService.js';
import { editArticle, type Edit, type Article, publicArticles } from '../../domain/seo/Article.js';
import { identity, type StoredReport } from '../../domain/seo/Reports.js';
import { SearchReports } from '../../infrastructure/seo/SearchReports.js';
import { LocalSeoFiles } from '../../infrastructure/seo/LocalSeoFiles.js';
import { includeEditorialLinks, includeEditorialSitemap, mountArticles } from './public.js';
import { analyticsHead } from './analytics.js';
import { seoRouter } from './admin.js';

const edit: Edit = {
  slug: 'first', locale: 'ru', title: 'Пробный материал', description: 'Проверяем доступность опубликованного материала.',
  body: '## Проверка\n\n<script>alert(1)</script>\n\n' + 'Текст редактора. '.repeat(8), action: 'publish',
  revision: 0, sourceRevision: 0,
};

test('a draft does not replace the live copy, future edits can be cancelled, stale translations are hidden', () => {
  const post = editArticle(undefined, edit, 10);
  const en = editArticle(undefined, { ...edit, locale:'en', sourceRevision:1 }, 11, post);
  const later = editArticle(post, { ...edit, revision:1, title:'Новый заголовок', publishAt:20 }, 12);
  const draft = editArticle(later, { ...edit, action:'draft', revision:2, title:'Черновик' }, 13);
  assert.deepEqual(publicArticles([draft,en], 19).map(p => p.title), [edit.title,edit.title]);
  assert.deepEqual(publicArticles([draft,en], 20).map(p => p.title), ['Новый заголовок']);
  assert.equal(publicArticles([draft,en], 20)[0]!.firstPublishedAt,10);
  const cancel = editArticle(draft, { ...edit, action:'cancel', revision:3 }, 18);
  assert.equal(publicArticles([cancel,en], 20).length, 2);
  assert.throws(() => editArticle(later, edit, 20), /изменилась/);
  assert.throws(() => editArticle(undefined, { ...edit, locale:'en', sourceRevision:1 }, 21, draft), /перевод/);
});

test('SEO admin API requires authentication and platform admin, public endpoints never read SQL', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'seo-test-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  await writeFile(join(dir, 'rss.xml'), '<channel><item>static</item></channel>');
  for (const file of ['llms.txt','llms-full.txt','blog.md']) await writeFile(join(dir,file),'# Test');
  await mkdir(join(dir,'en'));
  for (const file of ['llms.txt','llms-full.txt','blog.md']) await writeFile(join(dir,'en',file),'# Journal');
  await writeFile(join(dir, '.seo-audit.json'), JSON.stringify({ builtAt: '2026-01-01', pages: [] }));
  const db = new Map<string, Article>();
  const records = new Map<string, StoredReport>();
  let now = 100;
  let reads = 0;
  const seo = new SeoService({
    async articles() { reads++; return [...db.values()]; },
    async save(article) { db.set(article.slug + article.locale, article); },
    async list(kind) { return [...records.values()].filter(r => r.kind !== 'summary').filter(r => r.kind === kind); },
    async summaries() { return [...records.values()].filter(r => r.kind === 'summary'); },
    async record(rows) { for (const r of rows) records.set(identity(r), r); },
  }, new LocalSeoFiles(dir, join(dir, 'cache')), new SearchReports({}), () => now);
  await seo.initialize();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.get('role');
    if (role) req.user = { id: 'editor', isAdmin: role === 'admin' } as typeof req.user;
    next();
  });
  app.use('/api/admin/seo', seoRouter(seo));
  mountArticles(app, seo, dir, false);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const api = (path: string, value?: unknown, role = 'admin') => fetch(base + '/api/admin/seo/' + path, {
    method: value ? 'POST' : 'GET', headers: { role, 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  for (const role of ['', 'user']) {
    for (const [path, data] of [['health'], ['articles'], ['articles', edit], ['records/links'], ['records', []], ['sync', {}],
      ['connections', {}], ['sitemap', {engine:'google'}], ['report-file', {}], ['check', {}], ['indexnow', {}]] as const) {
      assert.equal((await api(path, data, role)).status, role ? 403 : 401);
    }
  }
  assert.equal(db.size, 0);
  assert.equal((await api('indexnow', {})).status, 503);
  assert.equal((await api('check', {})).status, 503);
  assert.deepEqual(await (await api('connections', {})).json(), {sources:[]});
  assert.equal((await api('sitemap', {engine:'webmaster'})).status, 503);
  assert.equal((await api('sitemap', {engine:'google', url:'https://other.ru/'})).status, 400);
  assert.equal((await api('sync', {provider:'webmaster',from:'2026-01-01',to:'2026-01-31'})).status, 503);
  assert.equal((await api('articles', { ...edit, slug: '../bad' })).status, 400);
  assert.equal((await api('articles', { ...edit, publishAt: 200 })).status, 200);
  assert.equal((await api('articles', edit)).status, 409);
  const url = base + '/blog/posts/first/';
  assert.equal((await fetch(url)).status, 404);
  assert.doesNotMatch(await (await fetch(base + '/llms-full.txt')).text(), /Пробный/);
  assert.doesNotMatch(await (await fetch(base + '/rss.xml')).text(), /Пробный/);
  now = 200;
  assert.equal((await api('articles', { ...edit, locale: 'uz', sourceRevision: 1 })).status, 200);
  assert.equal((await api('articles', { ...edit, locale: 'en', title:'English translation', sourceRevision:1 })).status,200);
  const html = await (await fetch(url)).text();
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /hreflang="uz"/);
  assert.match(html, /first\.md/);
  const md = await fetch(url.slice(0,-1)+'.md');
  assert.match(md.headers.get('x-robots-tag') ?? '', /noindex/);
  assert.match(md.headers.get('content-type') ?? '', /text\/markdown/);
  const text = await md.text();
  assert.ok(text.includes(edit.body.trim()));
  const alt = await fetch(url, {headers:{ Accept:'text/markdown' }});
  assert.equal(await alt.text(),text);
  assert.equal(alt.headers.get('x-robots-tag'), null);
  for (const path of ['/blog/','/blog.md','/llms.txt','/llms-full.txt']) {
    const listing = await (await fetch(base + path,{headers:{Accept:'text/markdown'}})).text();
    assert.ok(listing.includes(edit.title),path);
    assert.equal(listing.includes(edit.body.trim()),path === '/llms-full.txt');
  }
  assert.match(await (await fetch(base + '/uz/blog/posts/first/')).text(), /lang="uz"/);
  const en = await (await fetch(base + '/en/blog/posts/first/')).text();
  assert.match(en,/href="\/en\/blog\/"/);
  assert.match(en,/href="\/en\/"/);
  for (const path of ['/en/blog/','/en/blog.md','/en/llms.txt','/en/llms-full.txt']) {
    const r = await fetch(base + path,{headers:{Accept:'text/markdown'}});
    const listing = await r.text();
    assert.ok(listing.includes('English translation'),path);
    assert.ok(!listing.includes(edit.title),path);
    if (path.endsWith('.md')) assert.match(r.headers.get('x-robots-tag') ?? '',/noindex/);
  }
  const journal = includeEditorialLinks('<div id="editorial-posts"></div>',seo.published(),'en');
  assert.match(journal,/English translation/);
  assert.ok(!journal.includes(edit.title));
  assert.match(await (await fetch(base + '/rss.xml')).text(), /Пробный/);
  assert.match(includeEditorialLinks('<div id="editorial-posts"></div>', seo.published()), /Пробный/);
  assert.match(includeEditorialSitemap('<urlset></urlset>', seo.published()), /\/uz\/blog\/posts\/first\//);
  const localized = includeEditorialSitemap('<urlset></urlset>', seo.published());
  for (const locale of ['ru','en','uz','x-default']) {
    assert.equal(localized.split('hreflang="' + locale + '"').length,4);
  }
  assert.equal((await (await api('health')).json()).pages.length, 3);
  assert.equal((await api('articles', { ...edit, action: 'withdraw', revision: 1 })).status, 200);
  assert.equal((await fetch(url)).status, 404);
  assert.equal((await fetch(base + '/uz/blog/posts/first/')).status, 404);
  assert.equal((await fetch(base + '/uz/blog/posts/first.md')).status, 404);
  assert.doesNotMatch(await (await fetch(base + '/llms.txt')).text(), /Пробный/);
  assert.equal(reads, 1);
  const row = { date: '2026-11-02', from: '2026-11-01', kind:'queries', query:'поиск', provider:'manual', clicks:1, impressions:5, position:7 };
  assert.equal((await api('records', [row, {...row, clicks:6}])).status, 400);
  assert.equal(records.size, 0);
  assert.equal((await api('records', [row])).status, 200);
  assert.equal((await api('records', [{...row, clicks:2}])).status, 200);
  assert.equal((await (await api('records/queries')).json()).rows[0].clicks, 2);
  assert.equal(records.size, 1);
  assert.equal((await api('sync', {provider:'google',from:row.from,to:row.date})).status, 503);
  assert.equal((await api('records', [{...row, provider:'google'}])).status, 400);
  const file = { format:'projectsflow-seo-1',host:'projectsflow.ru',capturedAt:'2026-11-03T00:00:00.000Z',
    from:row.from, to:row.date, sources:[{provider:'google',detail:'https://projectsflow.ru/'}], rows:[{...row,provider:'google'}] };
  for (const patch of [{host:'other.ru'},{token:'private'},{rows:[{...file.rows[0],provider:'webmaster'}]},
    {rows:[{...file.rows[0],date:'2025-11-01'}]},{sources:[{provider:'google',detail:'test',ready:true}]}]) {
    assert.equal((await api('report-file', {...file,...patch})).status,400);
  }
  assert.equal(records.size,1);
  assert.equal((await api('report-file',file)).status,200);
  assert.equal((await api('report-file',file)).status,200);
  assert.equal(records.size,3);
  assert.equal((await (await api('health')).json()).summaries[0].capturedAt,file.capturedAt);
  const imported = (await (await api('records/queries')).json()).rows[1];
  assert.equal(imported.imported,true);
  assert.notEqual(identity(imported),identity({...imported,imported:undefined}));
  const metrics = [{label:'Страниц в поиске Яндекса',value:17},{label:'Исключено из поиска',value:0}];
  const wm = {provider:'webmaster',detail:'https://projectsflow.ru/',metrics};
  for (const invalid of [{...wm,provider:'google'},{...wm,metrics:[{label:'x',value:-1}]},{...wm,token:'private'}]) {
    assert.equal((await api('report-file',{...file,sources:[invalid],rows:[]})).status,400);
  }
  const wmFile = {...file,sources:[wm],rows:[]};
  const upload = await api('report-file',wmFile);
  assert.equal(upload.status,200);
  assert.deepEqual((await upload.json()).summaries[0].metrics,metrics);
  const loaded = await (await api('health')).json();
  assert.deepEqual(loaded.summaries.find((s: {provider:string}) => s.provider === 'webmaster').metrics,metrics);
});

test('release inventory blocks stale HTML and Markdown and redirects index.html to a canonical local path', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'seo-release-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const pages = ['/','/features/','/features/kanban/','/blog/','/en/','/en/blog/'].map(path => ({path}));
  await writeFile(join(dir,'.seo-audit.json'),JSON.stringify({pages}));
  const app = express();
  const seo = new SeoService({
    async articles() { return []; }, async save() {}, async list() { return []; }, async record() {}, async summaries() { return []; },
  },new LocalSeoFiles(dir,dir),new SearchReports({}));
  mountArticles(app,seo,dir,true);
  app.use((_req,res) => { res.send('old files'); });
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const visit = (path: string, host = 'www.projectsflow.ru') => new Promise<IncomingMessage>((resolve,reject) => {
    get(base + path, { headers:{ host } }, res => { res.resume(); resolve(res); }).on('error',reject);
  });
  for (const [path, destination] of [
    ['/', '/'], ['/features/kanban?from=www','/features/kanban/?from=www'],
    ['/en/blog/index.html?a=1&b=2','/en/blog/?a=1&b=2'], ['/features/kanban.md','/features/kanban.md'],
  ]) {
    const r = await visit(path);
    assert.equal(r.statusCode,301,path);
    assert.equal(r.headers.location,'https://projectsflow.ru' + destination);
  }
  assert.equal((await visit('/features/old')).statusCode,404);
  assert.equal((await visit('/', 'www.projectsflow.ru.example')).statusCode,200);
  for (const path of ['/admin/seo','/api/health','/login','/projects/123']) {
    assert.equal((await visit(path)).statusCode,200,path);
  }
  for (const path of ['/en/', '/en/blog/']) {
    const r = await fetch(base + path + 'index.html?lang=en',{redirect:'manual'});
    assert.equal(r.status,301);
    assert.equal(r.headers.get('location'),path + '?lang=en');
  }
  for (const path of ['/blog/removed/','/blog/removed.md','/blog/removed/index.html','/features/old']) {
    const r = await fetch(base + path);
    assert.equal(r.status,404,path);
    assert.equal(r.headers.get('x-robots-tag'),'noindex');
  }
  for (const path of ['/features/kanban/','/features/kanban.md','/features/','/features','/admin','/projects/123']) {
    assert.equal((await fetch(base + path)).status,200,path);
  }
  for (const path of ['/','/blog/','/features/kanban/']) {
    const r = await fetch(base + path + 'index.html?keep=1',{redirect:'manual'});
    assert.equal(r.status,301);
    assert.equal(r.headers.get('location'),path + '?keep=1');
  }
});

test('read-only provider responses retain metric units and redact rejected requests', async () => {
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.topvisor.com') {
      if (url.pathname.endsWith('/get/projects_2/projects')) return Response.json({result:[
        {id:1,url:'projectsflow.ru',searchers:[{key:0,regions:[{index:2,name:'Россия'}]}]},
      ]});
      assert.match(url.pathname, /\/get\/positions_2\/history/);
      return Response.json({ result: { keywords: [{ name:'a', positionsData:{
        '2026-12-01:1:2': {position:'4'}, '2026-12-02:1:2': {position:'--'}, '2026-12-02:1:8': {position:1},
      } }] } });
    }
    if (url.pathname.startsWith('/management/v1/counter/')) return Response.json({counter:{id:1,site:'projectsflow.ru'}});
    if (url.hostname === 'api-metrika.yandex.net') return Response.json({ data:[{dimensions:[{name:'a'}], metrics:[13]}] });
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer mock');
    return Response.json({ rows:[{keys:['a'], clicks:3, impressions:9, position:5.25}] });
  };
  const env = {
    SEO_GSC_TOKEN: 'mock', SEO_GSC_SITE: 'sc-domain:projectsflow.ru', SEO_METRIKA_TOKEN:'test', SEO_METRIKA_COUNTER:'1',
    SEO_TOPVISOR_TOKEN:'test', SEO_TOPVISOR_USER:'test', SEO_TOPVISOR_PROJECT:'1', SEO_TOPVISOR_REGION:'2',
  };
  const reports = new SearchReports(env, fake);
  const range = ['2026-12-01','2026-12-02'] as const;
  assert.deepEqual((await reports.load('topvisor', ...range)).map(r => r.kind === 'positions' && r.position), [4,0]);
  assert.deepEqual((await reports.load('google', ...range)).map(r => r.kind === 'queries' && r.clicks), [3]);
  assert.deepEqual((await reports.load('metrika', ...range)).map(r => r.kind === 'queries' && r.visits), [13]);
  await assert.rejects(new SearchReports(env, async () => new Response('secret',{status:401})).load('google',...range),
    e => e instanceof Error && !e.message.includes('secret') && e.message.includes('401'));
});

test('analytics is off by default, accepts only public IDs and ignores report secrets', () => {
  assert.equal(analyticsHead({ SEO_METRIKA_COUNTER:'1234567', SEO_GSC_TOKEN:'internal' }), '');
  assert.equal(analyticsHead({ SEO_PUBLIC_GA4:'G-1"><script>', SEO_YANDEX_VERIFICATION:'x<script>' }), '');
  const head = analyticsHead({ SEO_PUBLIC_GA4:'G-ABCDEF', SEO_PUBLIC_METRIKA:'1234567', SEO_METRIKA_TOKEN:'secret' });
  assert.match(head, /seo-analytics.js/);
  assert.doesNotMatch(head, /secret/);
});

test('site check compares public IDs, loader and IndexNow proof without sending analytics or following redirects', async () => {
  const settings = { ym:'1234567', ga:'', google:'', yandex:'example-tag', proof:'example-proof' };
  const page = {path:'/', title:'Сайт', h1:'Главная', description:'Тест', bytes:20, links:[], schemas:[]};
  const loader = '<script src="/seo-analytics.js" data-ym="1234567" data-ga=""></script>';
  let head = loader + '<meta name="yandex-verification" content="example-tag">';
  let fail = false;
  const calls: string[] = [];
  const probe = new PublicPageProbe(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://projectsflow.ru');
    assert.equal(init?.redirect,'manual');
    assert.equal(init?.method ?? 'GET','GET');
    calls.push(url.pathname);
    if (url.pathname === '/seo-analytics.js') return fail ? Response.redirect('https://example.org/') :
      new Response('/* loader */',{ headers:{'content-type':'application/javascript; charset=utf-8'} });
    if (url.pathname === '/example-proof.txt') return new Response(fail ? 'wrong proof' : settings.proof + '\n');
    return new Response('<title>Сайт</title><link rel="canonical" href="' + url.href + '">' +
      '<meta property="og:image" content="/og.png"><meta name="description" content="Тест">' +
      head + '<h1>Главная</h1>', {headers:{'content-type':'text/html'}});
  },settings);
  assert.deepEqual((await probe.inspect(page)).warnings,[]);
  assert.deepEqual(calls,['/','/seo-analytics.js','/example-proof.txt']);
  fail = true;
  head = loader.replace('1234567','7654321');
  const result = await probe.inspect(page);
  assert.equal(result.status,200);
  for (const word of ['ID счётчиков','Вебмастера','скрипт аналитики','IndexNow']) {
    assert.ok(result.warnings.some(w => w.includes(word)));
  }
  assert.doesNotMatch(JSON.stringify(result),/example-proof|wrong proof|7654321/);
  for (head of ['',loader + loader]) {
    assert.deepEqual((await probe.inspect({...page,path:'/blog/'})).warnings,['Проверьте число подключений аналитики']);
  }
  assert.deepEqual(calls.slice(6),['/blog/','/blog/']);
});

test('site check is confined to the public site, reports response metadata and reuses the result for an hour', async () => {
  let calls = 0;
  let active = 0;
  let peak = 0;
  const probe = new PublicPageProbe(async (input, init) => {
    calls++;
    assert.equal(init?.redirect,'manual');
    assert.equal(new URL(String(input)).origin, 'https://projectsflow.ru');
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return new Response('<title>Вход</title><h1>Вход</h1>', {
      headers: { 'content-type':'text/html', 'x-robots-tag':'noindex' },
    });
  });
  const page = {path:'/blog/', title:'Журнал', h1:'Журнал', description:'Тест', bytes:20, links:[], schemas:[]};
  const pages = Array.from({length:9},(_,i) => ({...page,path:'/blog/item-'+i+'/'}));
  const service = new SiteCheck(probe);
  assert.equal((await probe.inspect({...page, path:'//example.org/'})).status,0);
  assert.equal(service.start(pages),true);
  assert.equal(service.start(pages),false);
  for (let i=0; i<20 && service.status().running; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls,9);
  assert.equal(service.status().completed,9);
  assert.equal(peak,3);
  assert.equal(service.start(pages),false);
  const issues = service.status().results[pages[0]!.path]!.warnings;
  for (const warning of ['Проверьте canonical','Запрещена индексация','Проверьте H1','Нет og:image']) assert.ok(issues.includes(warning));
});

test('IndexNow previews only changes, fails on stale confirmation and never sends arbitrary links', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'seo-notice-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  let submissions = 0;
  let code = 202;
  let urls: string[] = [];
  const gateway = new IndexNowGateway('proof-2026',dir,async (input, init) => {
    submissions++;
    assert.equal(input,'https://api.indexnow.org/indexnow');
    assert.equal(new Headers(init?.headers).get('user-agent'),'ProjectsFlow/1.0 (+https://projectsflow.ru/)');
    assert.equal(init?.redirect,'error');
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(body).sort(), ['host','key','urlList']);
    assert.equal(body.host,'projectsflow.ru');
    assert.equal(body.key,'proof-2026');
    urls = body.urlList;
    return new Response(null,{status:code});
  });
  const index = new IndexNotice(gateway);
  const page = {title:'Test', h1:'Test', description:'', bytes:50, links:[], schemas:[], fingerprint:'a'.repeat(64)};
  const audit = {builtAt:'2026-01-01', pages:[{...page,path:'/'},{...page,path:'/blog/'}]};
  const post = publicArticles([editArticle(undefined,edit,10)],11);
  const initial = await index.preview(audit,[]);
  assert.deepEqual(initial.changes,['/','/blog/']);
  await assert.rejects(index.send(audit,post,initial.version),/изменился/);
  assert.equal(submissions,0);
  const ready = await index.preview(audit,post);
  assert.deepEqual(await index.send(audit,post,ready.version),{status:202,count:3});
  assert.deepEqual(urls,['https://projectsflow.ru/','https://projectsflow.ru/blog/','https://projectsflow.ru/blog/posts/first/']);
  const unchanged = await new IndexNotice(gateway).preview(audit,post);
  assert.deepEqual(unchanged.changes,[]);
  assert.equal(unchanged.lastStatus,202);
  await assert.rejects(index.send(audit,post,unchanged.version),/10 000/);
  assert.equal(submissions,1);
  const removed = await index.preview(audit,[]);
  assert.deepEqual(removed.removed,['/blog/posts/first/']);
  code = 429;
  await assert.rejects(index.send(audit,[],removed.version),/429/);
  assert.deepEqual((await index.preview(audit,[])).removed,removed.removed);
  code = 200;
  assert.equal((await index.send(audit,[],removed.version)).count,2);
  assert.deepEqual((await index.preview(audit,[])).removed,[]);
  await assert.rejects(index.preview({...audit,pages:[...audit.pages,{...page,path:'//other.ru/'}]},[]),/сборку/);
  assert.throws(() => new IndexNowGateway('../bad-key',dir));
});

test('IndexNow prefers the latest confirmed state, preserves newer journals and fails on damaged data', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'seo-first-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  const production = IndexNowGateway.production('proof-2026',dir);
  const state = await production.previous();
  assert.ok(state);
  assert.equal(state.status,200);
  assert.equal(state.at,1798573555263);
  assert.equal(Object.keys(state.paths).length,238);
  assert.ok(Object.keys(state.paths).every(path => /^\/(?:[a-z0-9-]+\/)*$/.test(path)));
  assert.ok(state.paths['/'] && state.paths['/blog/']);
  const page = {title:'T', h1:'T', description:'', bytes:20, links:[], schemas:[], fingerprint:'a'.repeat(64)};
  const audit = {builtAt:'2026-12-29', pages:[{...page,path:'/'},{...page,path:'/blog/'}]};
  const first = new IndexNotice(new IndexNowGateway('proof-2026',dir,async () => new Response(null,{status:200})));
  await first.send(audit,[],(await first.preview(audit,[])).version);
  const initial = await new IndexNowGateway('proof-2026',dir).previous();
  assert.ok(initial);
  await writeFile(join(dir,'indexnow.json'),JSON.stringify({...initial,at:state.at-1}));
  assert.deepEqual(await production.previous(),state);
  const recent = {...initial,at:state.at+1,status:202};
  await writeFile(join(dir,'indexnow.json'),JSON.stringify(recent));
  assert.deepEqual(await production.previous(),recent);
  await writeFile(join(dir,'indexnow.json'), '{');
  await assert.rejects(production.previous(), /прочитать предыдущую отправку/);
  const nextDir = join(dir,'new');
  const sent: string[][] = [];
  const gateway = new IndexNowGateway('proof-2026',nextDir,async (_,init) => {
    sent.push(JSON.parse(String(init?.body)).urlList);
    return new Response(null,{status:202});
  },initial);
  const index = new IndexNotice(gateway);
  assert.deepEqual((await index.preview(audit,[])).changes,[]);
  const updated = {...audit,pages:[...audit.pages,{...page,path:'/tools/'}]};
  const preview = await index.preview(updated,[]);
  assert.equal(preview.lastStatus,200);
  assert.deepEqual(preview.changes,['/tools/']);
  assert.deepEqual(sent,[]);
  await index.send(updated,[],preview.version);
  assert.deepEqual(sent,[['https://projectsflow.ru/tools/']]);
  const after = await new IndexNotice(gateway).preview(updated,[]);
  assert.deepEqual(after.changes,[]);
  assert.equal(after.lastStatus,202);
});

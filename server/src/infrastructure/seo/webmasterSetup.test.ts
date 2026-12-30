import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const endpoint = 'https://api.webmaster.yandex.net/v4/user';
const hosts = endpoint + '/14/hosts';
const host = 'https:projectsflow.ru:443';
const base = hosts + '/' + host;
const site = 'https://projectsflow.ru/';
const secret = 'testing-private-token';
const code = 'fedcba9876543210';
const meta = '<meta name="yandex-verification" content="' + code + '">';

function fixture() {
  const calls: string[] = [];
  const writes: string[] = [];
  const data = {
    host: () => Response.json({host_id:host, verified:false}),
    page: '<head>' + meta + '</head>',
    state: 'NONE',
    added: false,
  };
  const request: typeof fetch = async (input,init) => {
    const url = String(input);
    calls.push(url);
    const headers = new Headers(init?.headers);
    assert.equal(init?.redirect,'error');
    if (url === site) {
      assert.equal(headers.has('Authorization'),false);
      return new Response(data.page,{headers:{'Content-Type':'text/html'}});
    }
    assert.equal(headers.get('Authorization'),'OAuth ' + secret);
    if (init?.method === 'POST') {
      writes.push(url);
      if (url === hosts) {
        assert.deepEqual(JSON.parse(String(init.body)),{host_url:site});
        return Response.json({host_id:host},{status:201});
      }
      if (url === base + '/verification?verification_type=META_TAG') {
        return Response.json({verification_state:'IN_PROGRESS'});
      }
      if (url === base + '/user-added-sitemaps') {
        assert.deepEqual(JSON.parse(String(init.body)),{url:site + 'sitemap.xml'});
        data.added = true;
        return new Response(null,{status:204});
      }
      throw Error('unexpected write');
    }
    if (url === endpoint) return Response.json({user_id:14});
    if (url === base) return data.host();
    if (url === base + '/verification') return Response.json({
      verification_uin:code,verification_state:data.state,applicable_verifiers:['META_TAG'],
    });
    if (url === base + '/user-added-sitemaps') return Response.json({
      sitemaps:data.added ? [{sitemap_url:site + 'sitemap.xml'}] : [],
    });
    throw Error('unexpected read');
  };
  return { data, calls, writes, request };
}

test('local Webmaster setup is read-only by default and adds only an explicitly missing property', async () => {
  const {webmaster} = await import('../../../../scripts/seo-webmaster.mjs');
  const {data,calls,writes,request} = fixture();
  await assert.rejects(webmaster('status','',request),/SEO_WEBMASTER_TOKEN/);
  await assert.rejects(webmaster('force',secret,request),/status/);
  assert.deepEqual(calls,[]);
  data.host = () => Response.json({error_code:'HOST_NOT_FOUND'},{status:404});
  assert.deepEqual(await webmaster('status',secret,request),{status:'absent'});
  assert.deepEqual(writes,[]);
  assert.deepEqual(await webmaster('add',secret,request),{status:'needsTag',publicCode:code});
  data.host = () => Response.json({host_id:host,verified:false});
  assert.equal((await webmaster('add',secret,request)).status,'needsTag');
  assert.deepEqual(writes,[hosts]);
});

test('Webmaster fails closed on other sites, unexpected 404s, invalid data and permission failures', async () => {
  const {webmaster} = await import('../../../../scripts/seo-webmaster.mjs');
  const {data,writes,request} = fixture();
  for (const [status,body] of [
    [200,{host_id:'https:other.example:443',verified:true}],
    [200,null],[404,{error_code:'HOST_NOT_VERIFIED'}],[403,{error_code:'HOST_NOT_FOUND',message:secret}],
  ] as const) {
    data.host = () => Response.json(body,{status});
    await assert.rejects(webmaster('add',secret,request),error => !String(error).includes(secret));
  }
  assert.deepEqual(writes,[]);
});

test('Webmaster verifies only a single exact tag in the public head and never restarts a running verification', async () => {
  const {webmaster} = await import('../../../../scripts/seo-webmaster.mjs');
  const {data,writes,request} = fixture();
  for (const page of ['<body>'+meta+'</body>',meta+meta,meta.replace(code,'other-code'),'<script>'+meta+'</script>']) {
    data.page = page;
    assert.equal((await webmaster('verify',secret,request)).status,'needsTag');
  }
  data.page = '<head>'+meta+'</head>';
  data.state = 'IN_PROGRESS';
  assert.equal((await webmaster('verify',secret,request)).status,'pending');
  assert.deepEqual(writes,[]);
  data.state = 'NONE';
  assert.deepEqual(await webmaster('verify',secret,request),{status:'submitted',state:'IN_PROGRESS'});
  assert.deepEqual(writes,[base+'/verification?verification_type=META_TAG']);
});

test('Webmaster registers the canonical sitemap only on a verified site and does not resubmit it', async () => {
  const {webmaster} = await import('../../../../scripts/seo-webmaster.mjs');
  const {data,writes,request} = fixture();
  await assert.rejects(webmaster('sitemap',secret,request),/Подтвердите права/);
  data.host = () => Response.json({host_id:host,verified:true});
  assert.deepEqual(await webmaster('status',secret,request),{status:'verified',sitemap:false});
  assert.deepEqual(writes,[]);
  assert.equal((await webmaster('sitemap',secret,request)).status,'sitemapSubmitted');
  assert.equal((await webmaster('sitemap',secret,request)).status,'sitemapPresent');
  assert.deepEqual(await webmaster('status',secret,request),{status:'verified',sitemap:true});
  assert.deepEqual(writes,[base+'/user-added-sitemaps']);
});

test('Webmaster keeps site totals available without query history and does not invent missing severity counts', async () => {
  const {collectReport} = await import('../../../../scripts/seo-report.mjs');
  const {SearchReports} = await import('./SearchReports.js');
  const {data,request,writes} = fixture();
  data.host = () => Response.json({host_id:host,verified:true});
  let available = true;
  const reports = new SearchReports({SEO_WEBMASTER_TOKEN:secret}, async (input,init) => {
    if (String(input) === base+'/summary') {
      return available ? Response.json({searchable_pages_count:17,excluded_pages_count:0,site_problems:{CRITICAL:2}}) :
        new Response(secret,{status:503});
    }
    if (String(input).startsWith(base+'/search-queries/popular?')) return new Response(secret,{status:404});
    return request(input,init);
  });
  const result = await collectReport(reports,new Date('2026-11-29T04:05:06Z'));
  assert.deepEqual(result.data.sources[0].metrics,[
    {label:'Страниц в поиске Яндекса',value:17},{label:'Исключено из поиска',value:0},
    {label:'Критичные проблемы',value:2},
  ]);
  assert.match(result.data.sources[0].detail,/запросов недоступны/);
  assert.deepEqual(result.data.rows,[]);
  assert.ok(!JSON.stringify(result).includes(secret));
  available = false;
  const [connected] = await reports.inspect();
  assert.ok(connected?.ready);
  assert.equal(connected.metrics,undefined);
  assert.equal(connected.sitemap,false);
  assert.match(connected.detail,/статистика индексации недоступна/);
  assert.deepEqual(writes,[]);
});

test('Webmaster samples are intersected with the canonical sitemap, paged, and exported without private data', async t => {
  const {webmaster,saveComparison} = await import('../../../../scripts/seo-webmaster.mjs');
  const dir = await mkdtemp(join(tmpdir(),'seo-pages-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const {data,request,writes} = fixture();
  const offsets: number[] = [];
  const http: typeof fetch = async (input,init) => {
    const url = new URL(String(input));
    if (url.href === site+'sitemap.xml') {
      assert.equal(init?.redirect,'error');
      assert.equal(new Headers(init.headers).has('Authorization'),false);
      const urls = [site,site+'blog/',site+'tools/',site+'p/shared/',site+'blog/', 'https://other.example/'];
      return new Response('<urlset>'+urls.map(u=>'<url><loc>'+u+'</loc></url>').join('')+'</urlset>',
        {headers:{'Content-Type':'application/xml; charset=utf-8'}});
    }
    if (url.href.startsWith(base+'/search-urls/in-search/samples?')) {
      assert.equal(new Headers(init?.headers).get('Authorization'),'OAuth '+secret);
      assert.equal(url.searchParams.get('limit'),'100');
      const offset = Number(url.searchParams.get('offset'));
      offsets.push(offset);
      const rows = offset === 0 ? [site,site+'blog/?token=private','https://other.example/',site+'p/shared/'] :
        [site+'blog/',site];
      return Response.json({count:6,samples:rows.map(url=>({
        url,title:'private',last_access:offset ? '2026-12-01T04:00:00,000+0300' : '2026-11-29T04:00:00,000+0300',
      }))});
    }
    return request(input,init);
  };
  await assert.rejects(webmaster('pages',secret,http),/Подтвердите права/);
  assert.deepEqual(offsets,[]);
  data.host = () => Response.json({host_id:host,verified:true});
  const result = await webmaster('pages',secret,http);
  assert.deepEqual(offsets,[0,4]);
  assert.deepEqual(writes,[]);
  assert.equal(result.matched,2);
  assert.equal(result.fetched,6);
  assert.deepEqual(result.pages,[
    {url:site,version:'2026-12-01'},{url:site+'blog/',version:'2026-12-01'},{url:site+'tools/',version:null},
  ]);
  const csv = await readFile(await saveComparison(result,dir),'utf8');
  assert.match(csv,/tools\/;Нет в выборке;\r\n/);
  assert.doesNotMatch(csv,/private|other\.example|shared|token/);
});

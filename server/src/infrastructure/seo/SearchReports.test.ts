import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SearchReports } from './SearchReports.js';

const site = 'https://projectsflow.ru/';
const map = site + 'sitemap.xml';
const dates = ['2026-12-01', '2026-12-12'] as const;
const metrika = { SEO_METRIKA_TOKEN:'private', SEO_METRIKA_COUNTER:'10' };
const topvisor = { SEO_TOPVISOR_TOKEN:'private', SEO_TOPVISOR_USER:'44', SEO_TOPVISOR_PROJECT:'55', SEO_TOPVISOR_REGION:'5, 1,7,2,1' };
const google = { SEO_GSC_TOKEN: 'private', SEO_GSC_SITE: site };
const webmaster = { SEO_WEBMASTER_TOKEN: 'private' };
const topvisorProject = { id:55, url:'projectsflow.ru', searchers:[
  { key:0, regions:[{index:5,name:'Россия'},{index:1,name:'Москва'}] },
  { key:1, regions:[{index:7,name:'Россия'},{index:2,name:'Москва'}] },
] };

test('only ProjectsFlow resources can supply reports, even with working shared credentials', async () => {
  let calls = 0;
  const reports = new SearchReports({ ...google,...topvisor,...metrika, SEO_GSC_SITE:'https://other.ru/' }, async input => {
    calls++;
    const url = new URL(String(input));
    if (url.pathname === '/management/v1/counter/10') return Response.json({counter:{id:10,site:'other.ru'}});
    if (url.pathname.endsWith('/get/projects_2/projects')) return Response.json({result:[{...topvisorProject,url:'projectsflow.ru.evil.com'}]});
    throw Error('unexpected report request');
  });
  assert.deepEqual(reports.configured(),['metrika','topvisor']);
  await assert.rejects(reports.load('google', ...dates), /не настроен/);
  await assert.rejects(reports.load('metrika', ...dates), /не принадлежит/);
  await assert.rejects(reports.load('topvisor', ...dates), /не принадлежит/);
  assert.equal(calls,2);
  const mismatch = new SearchReports({...metrika,SEO_PUBLIC_METRIKA:'12345'},async () => { throw Error('no network'); });
  await assert.rejects(mismatch.load('metrika', ...dates), /разные счётчики/);
});

test('Topvisor reads only the selected enabled regions and skips missing checks and other projects', async () => {
  const calls: string[] = [];
  const reports = new SearchReports(topvisor, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin,'https://api.topvisor.com');
    assert.equal(init?.redirect,'error');
    const params = JSON.parse(String(init?.body));
    calls.push(url.pathname);
    if (url.pathname.endsWith('/get/projects_2/projects')) {
      assert.deepEqual(params.filters,[{name:'id',operator:'EQUALS',values:[55]}]);
      return Response.json({result:[topvisorProject]});
    }
    assert.equal(params.project_id,55);
    if (url.pathname.endsWith('/get/keywords_2/keywords')) return Response.json({result:[
      {name:'доска',group_name:'P1',target:site+'features/kanban/'},
      {name:'чужой адрес',group_name:'P2',target:'//other.ru/private'},
    ]});
    assert.deepEqual(params.regions_indexes,[5,1,7,2]);
    assert.ok(url.pathname.endsWith('/get/positions_2/history'));
    return Response.json({result:{keywords:[{name:'без проверок'},{ name:'доска',positionsData:{
      '2026-12-01:55:5':{position:'1'},'2026-12-01:55:1':{position:'--'},'2026-12-01:55:7':{position:6},
      '2026-12-01:55:2':{position:'7'},'2026-12-01:56:2':{position:3},'2026-11-30:55:2':{position:9},
      '2026-12-02:55:2':{position:''},'2026-12-01:55:3':{position:2},
    }}]}});
  });
  const [detail] = await reports.inspect();
  assert.deepEqual(detail?.targets?.map(r => r.path),['/features/kanban/','']);
  const rows = await reports.load('topvisor',...dates);
  assert.deepEqual(rows.map(row => row.kind === 'positions' && [row.position, row.regionTitle]),
    [[1,'Яндекс · Россия'],[0,'Яндекс · Москва'],[6,'Google · Россия'],[7,'Google · Москва']]);
  assert.equal(calls.length,4);
  assert.ok(calls.every(path => path.startsWith('/v2/json/get/')));
});

test('Metrika uses exact goals from the correct counter and does not expose authorization errors', async () => {
  const reports = new SearchReports({...metrika,...google}, async (input,init) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') return new Response('private',{status:403});
    assert.equal(new Headers(init?.headers).get('Authorization'),'OAuth private');
    if (url.pathname.endsWith('/counter/10')) return Response.json({counter:{id:10,site:'projectsflow.ru'}});
    if (url.pathname.endsWith('/goals')) return Response.json({goals:[
      {id:123,type:'action',conditions:[{type:'exact',url:'registration_click'}]},
      {id:124,type:'action',conditions:[{type:'contain',url:'template_download'}]},
      {id:125,type:'action',conditions:[{type:'exact',url:'calculator_used'}]},
      {id:126,type:'url',conditions:[{type:'exact',url:'template_download'}]},
    ]});
    assert.equal(url.searchParams.get('ids'),'10');
    assert.equal(url.searchParams.get('metrics'),'ym:s:visits,ym:s:goal123reaches,ym:s:goal125reaches');
    return Response.json({totals:[10,0,3]});
  });
  const result = await reports.inspect();
  assert.equal(result[0]?.ready,false);
  assert.match(result[0]!.detail,/403/);
  assert.equal(result[1]?.ready,true);
  assert.deepEqual(result[1]?.metrics?.map(m => m.value),[10,0,3]);
  assert.match(result[1]!.detail,/2 из 3/);
  assert.doesNotMatch(JSON.stringify(result),/private/);
});

test('Webmaster keeps the actual reporting interval and missing indicators distinct from zeros', async () => {
  const reports = new SearchReports(webmaster,async (input,init) => {
    const u = new URL(String(input));
    assert.equal(new Headers(init?.headers).get('Authorization'),'OAuth private');
    if (u.pathname === '/v4/user') return Response.json({user_id:11});
    assert.equal(u.pathname,'/v4/user/11/hosts/https:projectsflow.ru:443/search-queries/popular');
    assert.deepEqual(u.searchParams.getAll('query_indicator'),['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION']);
    assert.equal(u.searchParams.get('date_from'),dates[0]);
    assert.equal(u.searchParams.get('date_to'),dates[1]);
    return Response.json({date_from:'2026-12-03',date_to:'2026-12-09',queries:[
      {query_text:'доска',indicators:{TOTAL_SHOWS:22,TOTAL_CLICKS:0,AVG_SHOW_POSITION:8.6}},
      {query_text:'агент',indicators:{TOTAL_SHOWS:3}},
    ]});
  });
  const result = await reports.load('webmaster',...dates);
  assert.deepEqual(result[0],{kind:'queries',provider:'webmaster',query:'доска',from:'2026-12-03',
    date:'2026-12-09',impressions:22,clicks:0,position:8.6});
  assert.equal(result[1]?.kind === 'queries' && result[1].clicks,undefined);
});

test('sitemaps go to the two verified properties only, unverified and duplicate submissions never write', async () => {
  const writes: string[] = [];
  let verified = false;
  const reports = new SearchReports({...webmaster,...google},async (input,init) => {
    const url = String(input);
    assert.equal(init?.redirect,'error');
    const gsc = 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(site);
    const ya = 'https://api.webmaster.yandex.net/v4/user';
    const host = 'https:projectsflow.ru:443';
    const wm = ya + '/11/hosts/' + host;
    if (init?.method === 'PUT' || init?.method === 'POST') {
      if (init.method === 'POST') {
        assert.equal(url,wm + '/user-added-sitemaps');
        assert.deepEqual(JSON.parse(String(init.body)),{url:map});
        writes.push('webmaster');
      } else {
        assert.equal(url,gsc + '/sitemaps/' + encodeURIComponent(map));
        writes.push('google');
      }
      return new Response(null,{status:204});
    }
    if (url === ya) return Response.json({user_id:11});
    if (url === wm) return Response.json({host_id:host,verified});
    if (url === wm + '/user-added-sitemaps') return Response.json({sitemaps:writes.includes('webmaster') ? [{sitemap_url:map}] : []});
    if (url === gsc) return Response.json({siteUrl:site,permissionLevel:verified?'siteOwner':'siteUnverifiedUser'});
    if (url === gsc + '/sitemaps') return Response.json(writes.includes('google') ? {sitemap:[{path:map}]} : {});
    throw Error('unexpected URL');
  });
  assert.deepEqual((await reports.inspect()).map(c=>c.ready),[false,false]);
  for (const engine of ['google','webmaster'] as const) {
    await assert.rejects(reports.submitSitemap(engine),/Подтвердите права/);
  }
  assert.deepEqual(writes,[]);
  verified = true;
  for (const engine of ['google','webmaster'] as const) {
    assert.deepEqual(await reports.submitSitemap(engine),{added:true});
    assert.deepEqual(await reports.submitSitemap(engine),{added:false});
  }
  assert.deepEqual((await reports.inspect()).map(c=>c.sitemap),[true,true]);
  assert.deepEqual(writes,['google','webmaster']);
});

test('public deployment settings are strictly enumerated and cannot inject private variables', async () => {
  const {publicSeoConfig} = await import('../../../../scripts/seo-public-config.mjs');
  assert.equal(publicSeoConfig({...metrika,...google,...topvisor,SEO_PUBLIC_METRIKA:'12345',SEO_INDEXNOW_KEY:'example-proof'}),
    'SEO_PUBLIC_METRIKA=12345\nSEO_INDEXNOW_KEY=example-proof\n');
  for (const value of ['G-ABCDE\nNODE_OPTIONS=bad','G-ABCDE#hello','<script>']) {
    assert.throws(()=>publicSeoConfig({SEO_PUBLIC_GA4:value}),/Invalid public SEO setting/);
  }
  assert.throws(()=>publicSeoConfig({SEO_INDEXNOW_KEY:'llms-full'}),/Invalid public SEO setting/);
});

test('release generates a public-only configuration file loaded by production Node arguments', async t => {
  const dir = await mkdtemp(join(tmpdir(),'pf-public-seo-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,'server','dist'),{recursive:true});
  await mkdir(join(dir,'scripts'));
  const src = new URL('../../../../scripts/seo-public-config.mjs',import.meta.url);
  const script = join(dir,'scripts','seo-public-config.mjs');
  await copyFile(src,script);
  const env = { ...process.env, ...metrika, SEO_PUBLIC_METRIKA:'12345',SEO_INDEXNOW_KEY:'proof-example' };
  execFileSync(process.execPath,[script],{cwd:dir,env});
  const content = await readFile(join(dir,'server','dist','.env.seo-public'),'utf8');
  assert.doesNotMatch(content,/private|TOKEN|PASSWORD|COUNTER/);
  await writeFile(join(dir,'.env'),'SEO_PUBLIC_METRIKA=\nSEO_METRIKA_TOKEN=from-server\n');
  const {default:config} = await import('../../../../ecosystem.config.cjs');
  const command = 'console.log(JSON.stringify([process.env.SEO_PUBLIC_METRIKA,process.env.SEO_METRIKA_TOKEN,process.env.SEO_INDEXNOW_KEY]))';
  const output = execFileSync(process.execPath,[...config.apps[0].node_args.split(' '),'-e',command],
    {cwd:dir,env:{},encoding:'utf8'});
  assert.deepEqual(JSON.parse(output),['12345','from-server','proof-example']);
});

test('portable report excludes secrets and unavailable accounts even when a provider fails', async () => {
  const {collectReport} = await import('../../../../scripts/seo-report.mjs');
  const reports = new SearchReports({...metrika,...google}, async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') return new Response('private',{status:403});
    if (url.pathname.endsWith('/counter/10')) return Response.json({counter:{id:10,site:'projectsflow.ru',owner_login:'private'}});
    if (url.pathname.endsWith('/goals')) return Response.json({goals:[]});
    if (url.searchParams.has('dimensions')) return Response.json({ data:[{dimensions:[{name:'команда'}],metrics:[3]}] });
    return Response.json({totals:[10]});
  });
  const {data,skipped} = await collectReport(reports,new Date('2026-11-29T04:05:06Z'));
  assert.deepEqual(skipped,['google']);
  assert.doesNotMatch(JSON.stringify(data),/private|google|owner_login/);
  assert.equal(data.sources[0].provider,'metrika');
  assert.deepEqual(data.rows,[{provider:'metrika',kind:'queries',query:'команда',visits:3,from:'2026-11-01',date:'2026-11-28'}]);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { linkCalendar, rankHistory, siteLinks, type Rank } from './seoInsights';
import type { Observation } from '@/domain/seo';

test('site graph counts distinct sources, shortest paths, and unreachable cycles', () => {
  const graph = siteLinks([
    { path:'/', links:['/','/a/','/b/','/b/','/missing/'] },
    { path:'/a/', links:['/b/','/c/'] },
    { path:'/b/', links:['/a/','/a/','/c/'] },
    { path:'/c/', links:['/','/c/'] },
    { path:'/d/', links:['/e/'] },
    { path:'/e/', links:['/d/'] },
  ]);
  assert.equal(graph.total,9);
  assert.equal(graph.weak,3);
  assert.equal(graph.index.get('/')?.depth,0);
  assert.equal(graph.index.get('/b/')?.depth,1);
  assert.equal(graph.index.get('/c/')?.depth,2);
  assert.equal(graph.index.get('/d/')?.depth,null);
  assert.deepEqual(graph.index.get('/a/')?.sources,['/','/b/']);
  assert.equal(graph.index.has('/missing/'),false);
});

test('movement compares the last two measurements per search phrase, region and source', () => {
  const one: Rank = {kind:'positions',provider:'topvisor',region:'2',query:'запрос',date:'2026-03-15',page:'/a/',position:9};
  const two: Rank = {...one,date:'2026-03-19',page:'/b/',position:11};
  const history = rankHistory([two,{...one,region:'1'},one,{...two,provider:'manual'}]);
  assert.deepEqual(history.dates,['2026-03-15','2026-03-19']);
  assert.equal(history.lines.length,3);
  assert.equal(history.lines.filter(r => r.change.alert).length,1);
  assert.ok(history.lines[0].changedPage);
  assert.match(history.lines[0].change.text,/↓ 2/);
  assert.equal(rankHistory([one,{...two,position:0}]).lines[0].change.alert,true);
  assert.equal(rankHistory([{...one,position:0},two]).lines[0].change.alert,false);
});
test('calendar covers 30 dates across the year boundary and ignores removed placements', () => {
  const row: Observation = {kind:'links',provider:'manual',date:'2027-01-01',source:'a',target:'b',anchor:'тест',cost:3.1,status:'planned'};
  const calendar = linkCalendar([row,{...row,status:'removed'},{...row,cost:0.2,status:'replace'}],'2026-12-31');
  assert.equal(calendar.length,30);
  assert.equal(calendar[29].day,'2027-01-29');
  assert.equal(calendar[1].cost,3.3);
  assert.equal(calendar[1].attention,true);
  assert.equal(calendar[1].items.length,2);
  assert.deepEqual(linkCalendar([],''),[]);
});

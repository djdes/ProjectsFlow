// Inspect the HTML that will actually ship. No browser, DB or network required.
import { readFile, mkdir, writeFile, readdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import sharp from 'sharp';
import assert from 'node:assert/strict';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const site = 'https://projectsflow.ru';
const read = file => readFile(join(dist, file), 'utf8');
const xml = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sitemap = await read('sitemap.xml');
const paths = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => {
  assert.match(url, /^https:\/\/projectsflow\.ru\/(?:[a-z0-9-]+\/)*$/);
  return new URL(url).pathname;
});
assert.equal(new Set(paths).size, paths.length, 'Duplicate sitemap URL');
const built = (await readdir(dist, { recursive: true })).filter(file => /(^|[\\/])index\.html$/.test(file))
  .map(file => '/' + file.split(sep).join('/').slice(0, -10));
assert.deepEqual([...paths].sort(), built.sort(), 'Sitemap must match generated pages');
const modified = new Map([...sitemap.matchAll(/<loc>[^<]+?<\/loc><lastmod>[^<]+?<\/lastmod>/g)].map(([entry]) => {
  const [, url, date] = entry.match(/<loc>(.*?)<\/loc><lastmod>(.*?)<\/lastmod>/);
  assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(date).toISOString().slice(0,10), date, url + ' invalid lastmod');
  assert.ok(Date.parse(date) <= Date.now(), url + ' future lastmod');
  return [new URL(url).pathname, date];
}));
const rss = await read('rss.xml');
const articles = paths.filter(path => /^\/blog\/[^/]+\/$/.test(path));
assert.deepEqual([...rss.matchAll(/<guid isPermaLink="true">(.*?)<\/guid>/g)].map(m => m[1]).sort(),
  articles.map(p => site + p).sort(), 'RSS and blog disagree');
const robots = await read('robots.txt');
assert.ok(robots.includes('Sitemap: ' + site + '/sitemap.xml'));
// The site uses one wildcard group with literal prefix rules. Fail closed if its format changes.
assert.deepEqual([...robots.matchAll(/^User-agent:\s*(.+)$/gmi)].map(m => m[1].trim()), ['*']);
const rules = [...robots.matchAll(/^(Allow|Disallow):[ \t]*(\/\S*)/gmi)].map(([, action, prefix]) => {
  assert.doesNotMatch(prefix, /[*$]/);
  return { allowed: action.toLowerCase() === 'allow', prefix };
}).sort((a,b) => b.prefix.length - a.prefix.length || Number(b.allowed) - Number(a.allowed));
for (const path of paths) {
  assert.notEqual(rules.find(r => path.startsWith(r.prefix))?.allowed, false, 'Blocked by robots.txt: ' + path);
}
for (const journal of ['blog/', 'en/blog/']) {
  assert.ok((await read(journal + 'index.html')).includes('<div id="editorial-posts"></div>'), journal + ' editorial insertion point missing');
}
assert.doesNotMatch(sitemap, /<changefreq>/);

function* walk(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* walk(child);
}
function text(node) {
  return [...walk(node)].filter(n => n.nodeName === '#text').map(n => n.value).join('').trim();
}
function attr(node, key) {
  return node?.attrs?.find(a => a.name === key)?.value ?? '';
}

// The same card is used in Open Graph, Twitter and structured data.
async function card(path, title, section) {
  const parts = [];
  for (const word of title.split(/\s+/)) {
    if (!parts.length || parts.at(-1).length + word.length > 26) parts.push(word);
    else parts[parts.length - 1] += ' ' + word;
  }
  const size = Math.min(60, Math.floor(390 / parts.length), Math.floor(1480 / Math.max(...parts.map(p => p.length))));
  const lines = parts.map((line, i) => `<text x="72" y="${190 + (i + 1) * size * 1.15}" font-size="${size}" font-weight="bold">${xml(line)}</text>`).join('');
  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs><radialGradient id="light" cx="100%" cy="0%" r="80%"><stop stop-color="#533d91"/><stop offset="1" stop-color="#0c0b10"/></radialGradient></defs>
  <rect width="1200" height="630" fill="url(#light)"/><g fill="#fff" font-family="DejaVu Sans, Arial, sans-serif">
  <path d="M96 51 71 87h18l-3 21 27-36H95Z"/><text x="130" y="94" font-size="39" font-weight="bold">ProjectsFlow</text>
  <text x="72" y="177" font-size="28" fill="#b3dfff">${xml(section)}</text>${lines}
  </g><g stroke="#c7c4ff" fill="none" stroke-width="3"><circle cx="1054" cy="111" r="67"/><circle cx="1020" cy="111" r="67"/></g></svg>`;
  const file = join(dist, path);
  await mkdir(dirname(file), { recursive: true });
  await sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toFile(file);
}
const sections = { blog: 'Журнал', tools: 'Инструменты', templates: 'Шаблоны', features: 'Возможности',
  knowledge: 'База знаний', solutions: 'Решения', compare: 'Сравнения', glossary: 'Словарь', resources: 'Библиотека' };
const report = [];
const anchors = new Map();
const targets = [];
const images = new Set();
const app = new Set(['/terms', '/privacy', '/login', '/register', '/rss.xml']);
for (const path of paths) {
  const html = await read(path + 'index.html');
  const nodes = [...walk(parse(html))];
  const tags = name => nodes.filter(n => n.tagName === name);
  const meta = key => attr(tags('meta').find(n => attr(n,'name') === key || attr(n,'property') === key), 'content');
  const link = rel => tags('link').filter(n => attr(n,'rel') === rel);
  const title = text(tags('title')[0]);
  const description = meta('description');
  assert.equal(tags('h1').length, 1, path + ' H1');
  const h1 = text(tags('h1')[0]).replace(/\s+/g, ' ');
  assert.ok(title && description && h1, path + ' metadata');
  assert.equal(meta('og:title'), title);
  assert.equal(meta('og:description'), description);
  assert.equal(meta('twitter:title'), title);
  assert.equal(meta('twitter:description'), description);
  assert.ok((title.match(/ProjectsFlow/g) ?? []).length <= 1, path + ' repeated brand');
  assert.ok(!meta('robots').includes('noindex'), path + ' noindex');
  assert.deepEqual(link('canonical').map(n => attr(n,'href')), [site + path], path + ' canonical');
  assert.equal(meta('og:url'), site + path);
  const og = meta('og:image');
  assert.equal(og, site + (path === '/' ? '/og.png' : '/og' + path.slice(0, -1) + '.png'));
  assert.ok(!images.has(og), og);
  images.add(og);
  assert.equal(meta('twitter:image'), og);
  if (path !== '/') await card(new URL(og).pathname, h1, sections[path.split('/')[1]] ?? 'ProjectsFlow');
  const alternate = link('alternate');
  const markdown = path === '/' || path === '/en/' ? path + 'index.md' : path.slice(0,-1) + '.md';
  assert.deepEqual(alternate.filter(n => attr(n,'type') === 'text/markdown').map(n => attr(n,'href')),
    [site + markdown], path + ' Markdown');
  const materials = tags('a').filter(a => a.attrs.some(item => item.name === 'data-resource-link')).map(a => attr(a,'href'));
  if (materials.length) {
    const body = await read(markdown);
    assert.equal(new Set(materials).size, materials.length, path + ' repeated material');
    for (const href of materials) {
      assert.notEqual(href,path,path + ' links to itself');
      assert.ok(body.includes('](' + site + href + ')'), path + ' Markdown missing ' + href);
    }
  }
  if (['/','/en/','/blog/','/en/blog/'].includes(path)) {
    const ru = path.endsWith('/blog/') ? '/blog/' : '/';
    const variants = {ru, en:'/en' + ru, 'x-default':ru};
    const entry = sitemap.split('<url>').find(section => section.startsWith('<loc>' + site + path + '</loc>'))?.split('</url>')[0];
    for (const [locale, url] of Object.entries(variants)) {
      assert.deepEqual(alternate.filter(n => attr(n,'hreflang') === locale).map(n => attr(n,'href')),
        [site + url], path + ' hreflang ' + locale);
      assert.ok(entry?.includes('hreflang="' + locale + '" href="' + site + url + '"'), path + ' sitemap ' + locale);
    }
  }
  for (const node of alternate) {
    const target = new URL(attr(node, 'href'), site);
    if (target.origin === site) await access(join(dist, target.pathname));
  }
  const structured = tags('script').filter(n => attr(n,'type') === 'application/ld+json')
    .flatMap(n => JSON.parse(text(n)));
  const schemas = structured.map(s => s['@type']);
  const collection = structured.find(s => s['@type'] === 'CollectionPage');
  if (/^\/(?:templates|tools|knowledge|solutions|features|compare|glossary)\/$/.test(path)) {
    assert.ok(collection, path + ' collection');
    const cards = tags('a').filter(a => attr(a.parentNode,'class') === 'shelf');
    const list = collection.mainEntity;
    assert.equal(list?.['@type'], 'ItemList', path + ' list schema');
    assert.equal(list.numberOfItems, cards.length, path + ' list length');
    assert.deepEqual(list.itemListElement, cards.map((card,i) => ({
      '@type':'ListItem', name: text(card.childNodes.find(n => n.tagName === 'h2')),
      position:i+1, url:site + attr(card,'href'),
    })), path + ' list and HTML disagree');
  }
  for (const offer of structured.find(s => s['@type'] === 'SoftwareApplication')?.offers ?? []) {
    const url = new URL(offer.url);
    assert.equal(url.origin, site, path + ' offer domain');
    assert.equal(url.pathname, path === '/en/' ? '/en/' : '/pricing/', path + ' offer page');
    targets.push([path, url.pathname, url.hash.slice(1)]);
  }
  if (schemas.includes('Article')) {
    assert.equal(meta('og:type'), 'article', path + ' article preview');
    assert.equal(meta('article:modified_time'), modified.get(path) ?? '', path + ' preview date');
  }
  const hasTranslation = alternate.some(n => attr(n,'hreflang') === 'en');
  assert.equal(Boolean(meta('og:locale:alternate')), hasTranslation, path + ' translated preview');
  if (schemas.includes('BlogPosting')) {
    const blog = structured.find(s => s['@type'] === 'BlogPosting');
    assert.equal(meta('article:published_time'), blog.datePublished, path + ' publication date');
    assert.equal(modified.get(path), blog.dateModified.slice(0,10), path + ' article lastmod');
  }
  if (modified.has(path) && !schemas.includes('BlogPosting')) {
    const date = modified.get(path);
    assert.ok(tags('time').some(n => attr(n,'datetime') === date), path + ' visible lastmod');
    if (!schemas.includes('DefinedTerm')) assert.ok(structured.some(s => s.dateModified === date), path + ' dateModified');
    assert.ok((await read(markdown)).includes('Обновлено ' + date.split('-').reverse().join('.')), path + ' Markdown date');
  }
  if (/^\/templates\/[^/]+\/$/.test(path)) {
    const fields = tags('textarea');
    const examples = tags('dd').map(text);
    assert.ok(fields.length >= 1 && fields.length === examples.length, path + ' template inputs');
    const body = await read(markdown);
    for (const example of examples) {
      assert.ok(example.length && !example.includes('[…]') && body.includes(example), path + ' Markdown example');
    }
    const blank = text(tags('pre')[0]);
    assert.equal(blank.split('[…]').length - 1, fields.length, path + ' blank template');
    const link = tags('a').find(n => attr(n,'download'));
    assert.equal(attr(link,'download'), path.split('/')[2] + '.md', path + ' download name');
    assert.equal(decodeURIComponent(attr(link,'href').split(',').slice(1).join(',')), blank, path + ' download');
  }
  if (/^\/tools\/[^/]+\/$/.test(path)) {
    const body = await read(markdown);
    const scenarios = tags('button').filter(n => attr(n, 'data-values'));
    assert.ok(scenarios.length >= 2, path + ' worked scenarios');
    for (const scenario of scenarios) {
      const values = JSON.parse(attr(scenario, 'data-values'));
      const inputs = tags('input').filter(n => attr(n,'type') === 'number');
      assert.equal(values.length, inputs.length, path + ' scenario size');
      inputs.forEach((input,i) => assert.ok(Number.isFinite(values[i]) && values[i] >= Number(attr(input,'min')) &&
        values[i] <= Number(attr(input,'max')), path + ' scenario range'));
      const result = scenario.parentNode.childNodes.find(n => n.tagName === 'strong');
      assert.ok(body.includes(text(result)),path + ' Markdown calculation');
    }
  }
  assert.ok(schemas.length && (path === '/' || schemas.includes('BreadcrumbList')), path + ' structured data');
  anchors.set(path, new Set(nodes.map(n => attr(n, 'id')).filter(Boolean)));
  const links = new Set();
  for (const a of tags('a')) {
    const href = attr(a, 'href');
    if (!href) continue;
    const url = new URL(href, site + path);
    if (url.origin !== site || app.has(url.pathname)) continue;
    if (url.hash) targets.push([path, url.pathname, decodeURIComponent(url.hash.slice(1))]);
    links.add(url.pathname);
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([
    title, description, h1, schemas, [...links], text(tags('main')[0]).replace(/\s+/g,' '),
  ])).digest('hex');
  report.push({ path, title, description, h1, schemas, fingerprint, bytes: Buffer.byteLength(html), links: [...links] });
}
for (const field of ['title','description']) {
  const seen = new Set();
  for (const page of report) {
    assert.ok(!seen.has(page[field]), `${page.path} duplicate ${field}`);
    seen.add(page[field]);
  }
}
const byPath = new Map(report.map(p => [p.path, p]));
const reachable = new Set(['/']);
for (const path of reachable) {
  for (const link of byPath.get(path).links) {
    assert.ok(byPath.has(link), `${path} → ${link} missing or non-canonical`);
    reachable.add(link);
  }
}
assert.deepEqual([...reachable].sort(), built, 'Unreachable pages');
for (const [source, path, id] of targets) assert.ok(anchors.get(path)?.has(id), `${source} → ${path}#${id}`);
await writeFile(join(dist, '.seo-audit.json'), JSON.stringify({ builtAt: new Date().toISOString(), pages: report }));
const incoming = new Map(paths.map(path => [path,0]));
for (const page of report) {
  for (const link of page.links) {
    if (link !== page.path) incoming.set(link, incoming.get(link) + 1);
  }
}
const weak = [...incoming].filter(([,n]) => n < 2);
console.log('SEO: pages with fewer than two incoming links:', weak.length, weak.slice(0,10).map(([path]) => path).join(' '));
console.log(`SEO: ${paths.length} pages, ${articles.length} RSS entries, ${images.size} social cards, all links OK`);

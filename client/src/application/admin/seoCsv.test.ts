import assert from 'node:assert/strict';
import test from 'node:test';
import { csv, importCsv, toObservation } from './seoCsv';

test('SEO import accepts quoted separators, UTF-8 BOM and decimal comma in the link register', () => {
  const text = '\uFEFFdate;source;target;anchor;status;cost\r\n2026-12-01;https://example.org/a;https://projectsflow.ru/;"Курс; ""А""";placed;12,5';
  assert.deepEqual(importCsv(text,'links',true), [{
    date:'2026-12-01',source:'https://example.org/a',target:'https://projectsflow.ru/',anchor:'Курс; "А"',
    status:'placed', cost:12.5, provider:'gogetlinks',kind:'links',
  }]);
});
test('SEO rejects malformed rows and protects spreadsheet exports from formulas', () => {
  assert.throws(() => importCsv('wrong\nvalue','links',true));
  assert.throws(() => toObservation('positions',{position:''},false));
  assert.equal(csv([['  =2+2','@A1','normal']]), "\uFEFF\"'  =2+2\";\"'@A1\";\"normal\"");
});

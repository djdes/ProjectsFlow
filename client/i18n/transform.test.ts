import assert from 'node:assert/strict';
import test from 'node:test';
import { problem } from './cli.ts';
import { idOf, isTranslatable, transform } from './transform.ts';

const run = (source: string): { keys: string[]; code: string } => {
  const result = transform(source, '/client/src/x.tsx');
  return { keys: result?.messages.map((m) => m.key) ?? [], code: result?.code.toString() ?? source };
};

test('literals, attributes and templates become messages', () => {
  const { keys, code } = run("const a = 'Удалить'; const b = <i title=\"Закрыть\" />; const c = `Удалить ${n + 1} из ${m}?`;");
  assert.deepEqual(keys, ['Удалить', 'Закрыть', 'Удалить {0} из {1}?']);
  assert.ok(code.includes(`const a = (__t("${idOf('Удалить')}","Удалить"));`));
  assert.ok(code.includes(`title={(__t("${idOf('Закрыть')}","Закрыть"))}`));
  assert.ok(code.includes('[(n + 1),(m)]'));
});

test('JSX text with values and elements is one message; nested texts are translated on their own', () => {
  const { keys } = run('const a = <p>\n  Нажмите <b>Сохранить</b>, чтобы {count} задач{" "}\n  {/* note */}\n  ушли.\n</p>;');
  assert.deepEqual(keys, ['Нажмите {0}, чтобы {1} задач ушли.', 'Сохранить'].sort((a) => (a.startsWith('С') ? -1 : 1)));
});

test('a value before the text belongs to the phrase, a leading icon does not', () => {
  assert.deepEqual(run('const a = <p>{n} задач</p>;').keys, ['{0} задач']);
  assert.deepEqual(run('const a = <p><Icon /> Создать</p>;').keys, ['Создать']);
  assert.deepEqual(run('const a = <p><Icon />{" "}Доски ({n} из {m})\n</p>;').keys, ['Доски ({0} из {1})']);
});

test('spaces at the edges stay outside the message', () => {
  const { keys, code } = run("const a = 'Всего: ' + n;");
  assert.deepEqual(keys, ['Всего:']);
  assert.ok(code.includes('+" "'));
});

test('plural() keeps its forms and gets the message id', () => {
  const { keys, code } = run("const a = plural(n, 'задача', 'задачи', 'задач');");
  assert.deepEqual(keys, ['задача|задачи|задач']);
  assert.ok(code.includes(`'задач',"${idOf('задача|задачи|задач')}")`));
});

test('data is left alone: keys, comparisons, lookups, types, ignored lines', () => {
  const source = [
    "type A = 'Тип';", "const a = { 'Ключ': 1 };", "if (x === 'Да') f();", "x.includes('поиск');", "x.replace(/ё/g, 'е');", "console.log('лог');",
    '// i18n-ignore: letters', "const b = 'абв';",
  ].join('\n');
  assert.deepEqual(run(source).keys, []);
});

test('a context separates equal words', () => {
  const { keys, code } = run("// i18n-context: worker role\nconst a = 'Исполнитель';\n\nconst b = 'Исполнитель';");
  assert.deepEqual(keys, ['Исполнитель ⟨worker role⟩', 'Исполнитель']);
  assert.ok(!code.includes('"Исполнитель ⟨'), 'the context is never shown');
});

test('Intl formatters follow the interface language, case folding does not', () => {
  const { code } = run("new Intl.DateTimeFormat('ru-RU', {}); d.toLocaleString('ru'); s.toLocaleLowerCase('ru-RU');");
  assert.equal(code.match(/__INTL_LOCALE/g)?.length, 3, 'import + two formatters');
  assert.ok(code.includes("toLocaleLowerCase('ru-RU')"));
});

test('admin screens and tests are not translated', () => {
  assert.equal(isTranslatable('C:\\r\\client\\src\\presentation\\pages\\HomePage.tsx'), true);
  assert.equal(isTranslatable('/r/client/src/presentation/components/admin/A.tsx'), false);
  assert.equal(isTranslatable('/r/client/src/lib/x.test.ts'), false);
});

test('a translation must keep the placeholders and give every plural form of its language', () => {
  assert.equal(problem('en', '{0} из {1}', false, '{0} of {1}'), null);
  assert.ok(problem('en', '{0} из {1}', false, '{0} of'));
  assert.ok(problem('en', 'Ответ <!-- x {0} -->', false, 'Answer <!-- y {0} -->'), 'service markers stay');
  assert.equal(problem('en', 'а|б|в', true, { one: 'a', other: 'b' }), null);
  assert.ok(problem('pl', 'а|б|в', true, { one: 'a', other: 'b' }));
});

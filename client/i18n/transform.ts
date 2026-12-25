import { createHash } from 'node:crypto';
import MagicString from 'magic-string';
import ts from 'typescript';

// Finds the Russian texts of a source file and (for the build) wraps them in t()/tx() from
// src/lib/i18n/runtime.ts. Used by the Vite plugin and by scripts/i18n.ts, so the catalogs and
// the bundle always agree on what a message is. A text that is data, not interface, is left out
// with a comment `i18n-ignore` on its line or the line above; `i18n-ignore-file` skips the file.
// `i18n-context: worker role` in the same place separates equal words with different meanings.

export type Message = { readonly key: string; readonly plural: boolean; readonly line: number };
export type Transformed = { readonly messages: Message[]; readonly code: MagicString };

const RUSSIAN = /[а-яё]/i;
const RUNTIME = '@/lib/i18n/runtime';

/** Non-breaking spaces are typography of the Russian text, not part of the message. */
export const keyOf = (text: string): string => text.replace(/\u00a0/g, ' ').trim();
export const idOf = (key: string): string => createHash('sha256').update(key).digest('base64url').slice(0, 8);

/** Admin screens are internal; tests, the i18n code and the inlined boot script are not UI modules. */
export function isTranslatable(file: string): boolean {
  const path = file.replaceAll('\\', '/');
  return /\/src\/.*\.tsx?$/.test(path) && !/\.(test|spec|d)\.tsx?$|\/src\/(lib\/i18n|boot)\/|\/components\/admin\/|\/AdminPage\.tsx$/.test(path);
}

// The first argument of these is looked for in data, never shown.
const LOOKUPS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'replace', 'replaceAll', 'match', 'has', 'get', 'test', 'localeCompare']);
const FORMATTERS = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']);
const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
]);
const ENTITIES: Record<string, string> = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…' };

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) return String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    const char = ENTITIES[name];
    if (char === undefined) throw new Error(`i18n: unknown entity ${whole}`);
    return char;
  });
}

/** JSX whitespace rules: line breaks with their indentation disappear, the rest stays. */
function jsxText(raw: string): string {
  const lines = raw.split(/\r?\n/);
  return decodeEntities(
    lines
      .map((line, i) => {
        let text = line.replace(/\t/g, ' ');
        if (i > 0) text = text.replace(/^ +/, '');
        if (i < lines.length - 1) text = text.replace(/ +$/, '');
        return text;
      })
      .filter(Boolean)
      .join(' '),
  );
}

export function transform(source: string, file: string): Transformed | null {
  if (!RUSSIAN.test(source) && !/['"]ru(-RU)?['"]/.test(source)) return null;
  if (source.includes('i18n-ignore-file')) return null;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const code = new MagicString(source);
  const messages: Message[] = [];
  const used = new Set<string>();
  const lines = source.split('\n');
  const lineOf = (node: ts.Node): number => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
  const ignored = (node: ts.Node): boolean => {
    const line = lineOf(node);
    return [lines[line], lines[line - 1]].some((text) => text?.includes('i18n-ignore'));
  };
  const add = (text: string, node: ts.Node, plural = false): string => {
    const line = lineOf(node);
    const context = [lines[line], lines[line - 1]].map((row) => /i18n-context: ([^*]+?)\s*(?:\*\/.*)?$/.exec(row?.trimEnd() ?? '')?.[1]).find(Boolean);
    const key = (plural ? text : keyOf(text)) + (context ? ` ⟨${context}⟩` : '');
    messages.push({ key, plural, line: line + 1 });
    return JSON.stringify(idOf(key));
  };
  const edges = (text: string): [string, string, string] => {
    const [, lead = '', body = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
    return [lead, body, trail];
  };
  /** Opening and closing halves around the arguments of a message. */
  const call = (text: string, node: ts.Node, args: boolean): [string, string] => {
    const [lead, body, trail] = edges(text);
    used.add('t');
    const open = `${lead ? `${JSON.stringify(lead)}+` : ''}__t(${add(body, node)},${JSON.stringify(body)}`;
    return [`(${open}${args ? ',[' : ''}`, `${args ? ']' : ''})${trail ? `+${JSON.stringify(trail)}` : ''})`];
  };

  /** Texts and values between them become one message: «Удалить {0} задач». */
  function visitJsxChildren(children: readonly ts.JsxChild[]): void {
    let start = children.findIndex(isRussianText);
    if (start < 0 || children.some(isSpread)) {
      children.forEach(visit);
      return;
    }
    let end = children.findLastIndex(isRussianText);
    // Values and punctuation next to the text belong to the phrase: `{count} задач ({rest})`.
    const joins = (c: ts.JsxChild | undefined): boolean => isValue(c) || (!!c && ts.isJsxText(c));
    while (joins(children[start - 1])) start -= 1;
    while (joins(children[end + 1])) end += 1;
    while (isBlank(children[start])) start += 1;
    while (isBlank(children[end])) end -= 1;
    children.slice(0, start).forEach(visit);
    wrapRun(children.slice(start, end + 1));
    children.slice(end + 1).forEach(visit);
  }
  const isSpread = (c: ts.JsxChild | undefined): boolean => !!c && ts.isJsxExpression(c) && !!c.dotDotDotToken;
  const isRussianText = (c: ts.JsxChild | undefined): boolean => !!c && ts.isJsxText(c) && RUSSIAN.test(c.text) && !ignored(c);
  const isBlank = (c: ts.JsxChild | undefined): boolean =>
    !!c && ((ts.isJsxText(c) && !c.text.trim()) || (ts.isJsxExpression(c) && !!c.expression && ts.isStringLiteralLike(c.expression) && !c.expression.text.trim()));
  function isValue(c: ts.JsxChild | undefined): boolean {
    if (!c || !ts.isJsxExpression(c) || !c.expression || c.dotDotDotToken) return false;
    let plain = true;
    (function walk(n: ts.Node): void {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) plain = false;
      else ts.forEachChild(n, walk);
    })(c.expression);
    return plain;
  }
  function wrapRun(run: readonly ts.JsxChild[]): void {
    const first = run[0]!;
    const from = first.pos;
    const to = run[run.length - 1]!.end;
    let text = '';
    const args: Array<{ from: number; to: number }> = [];
    for (const child of run) {
      if (ts.isJsxText(child)) text += jsxText(child.text);
      else if (ts.isJsxExpression(child)) {
        if (!child.expression) continue; // {/* comment */}
        if (ts.isStringLiteralLike(child.expression) && !RUSSIAN.test(child.expression.text)) {
          text += child.expression.text; // {' '}
          continue;
        }
        text += `{${args.length}}`;
        args.push({ from: child.expression.getStart(sf), to: child.expression.end });
        visit(child.expression);
      } else {
        text += `{${args.length}}`;
        args.push({ from: child.getStart(sf), to: child.end });
        visit(child);
      }
    }
    if (args.length === 0) {
      const [open, close] = call(text, first, false);
      code.overwrite(from, to, `{${open}${close}}`);
      return;
    }
    const [lead, body, trail] = edges(text);
    used.add('tx');
    let cursor = from;
    args.forEach((arg, i) => {
      const glue = i === 0 ? `{__tx(${add(body, first)},${JSON.stringify(body)},[(` : '),(';
      if (arg.from > cursor) code.overwrite(cursor, arg.from, glue);
      else code.appendLeft(cursor, glue);
      cursor = arg.to;
    });
    const close = `)]${lead || trail ? `,${JSON.stringify(lead)},${JSON.stringify(trail)}` : ''})}`;
    if (to > cursor) code.overwrite(cursor, to, close);
    else code.appendRight(cursor, close);
  }

  function visit(node: ts.Node): void {
    if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      if (ts.isJsxElement(node)) visit(node.openingElement);
      visitJsxChildren(node.children);
      return;
    }
    if (ts.isJsxText(node)) return;
    if (ts.isJsxAttribute(node)) {
      const value = node.initializer;
      if (/^(className|id|key|data-.*)$/.test(node.name.getText(sf)) && value && ts.isStringLiteral(value)) return;
      if (value && ts.isStringLiteral(value)) {
        if (RUSSIAN.test(value.text) && !ignored(value)) {
          const [open, close] = call(decodeEntities(value.text), value, false);
          code.overwrite(value.getStart(sf), value.end, `{${open}${close}}`);
        }
        return;
      }
    }
    if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name);
      visit(node.initializer);
      return;
    }
    if (ts.isCaseClause(node)) {
      node.statements.forEach(visit);
      return;
    }
    if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind)) {
      for (const side of [node.left, node.right]) if (!ts.isStringLiteralLike(side)) visit(side);
      return;
    }
    if (ts.isElementAccessExpression(node)) {
      visit(node.expression);
      if (!ts.isStringLiteralLike(node.argumentExpression)) visit(node.argumentExpression);
      return;
    }
    if (ts.isTaggedTemplateExpression(node)) return;
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = node.expression;
      const args = node.arguments ?? [];
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
      const owner = ts.isPropertyAccessExpression(callee) ? callee.expression.getText(sf) : '';
      if (owner === 'console' || name === 'RegExp') return;
      if (name === 'plural' && args.length === 4) {
        const forms = args.slice(1);
        if (!forms.every(ts.isStringLiteralLike)) throw new Error(`i18n: plural() needs three literal forms, ${file}:${lineOf(node) + 1}`);
        visit(args[0]!);
        code.appendLeft(args[3]!.end, `,${add(forms.map((form) => (form as ts.StringLiteral).text).join('|'), node, true)}`);
        return;
      }
      visit(callee);
      args.forEach((arg, i) => {
        // `.replace(/ё/g, 'е')` normalises letters for a search.
        if (name.startsWith('replace') && ts.isStringLiteralLike(arg) && arg.text.length === 1) return;
        if (i === 0 && ts.isStringLiteralLike(arg)) {
          if (LOOKUPS.has(name)) return;
          if ((arg.text === 'ru-RU' || arg.text === 'ru') && (owner === 'Intl' || FORMATTERS.has(name))) {
            used.add('INTL_LOCALE');
            code.overwrite(arg.getStart(sf), arg.end, '__INTL_LOCALE');
            return;
          }
        }
        visit(arg);
      });
      return;
    }
    if (ts.isStringLiteralLike(node)) {
      if (!RUSSIAN.test(node.text) || ignored(node)) return;
      const [open, close] = call(node.text, node, false);
      code.overwrite(node.getStart(sf), node.end, `${open}${close}`);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const quasis = [node.head, ...node.templateSpans.map((span) => span.literal)];
      if (!quasis.some((quasi) => RUSSIAN.test(quasi.text)) || ignored(node)) {
        node.templateSpans.forEach((span) => visit(span.expression));
        return;
      }
      const text = quasis.map((quasi, i) => (i === 0 ? '' : `{${i - 1}}`) + quasi.text).join('');
      const [open, close] = call(text, node, true);
      node.templateSpans.forEach((span, i) => {
        const prev = i === 0 ? node.head : node.templateSpans[i - 1]!.literal;
        code.overwrite(prev.getStart(sf), span.expression.getStart(sf), i === 0 ? `${open}(` : '),(');
        visit(span.expression);
      });
      const tail = node.templateSpans[node.templateSpans.length - 1]!;
      code.overwrite(tail.expression.end, tail.literal.end, `)${close}`);
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  if (used.size > 0) code.prepend(`import { ${[...used].map((name) => `${name} as __${name}`).join(', ')} } from '${RUNTIME}';`);
  return { messages, code };
}

/** Error texts of the server come to the client ready-made; the client looks them up by the text. */
export const SERVER = ' ⟨server⟩';

/** `message: '…'`, `new SomeError('…')` and `super('…')` of a server file. */
export function serverMessages(source: string, file: string): Message[] {
  if (!RUSSIAN.test(source)) return [];
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: Message[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (!node) return;
    let text = '';
    if (ts.isStringLiteralLike(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join('');
    else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(add);
    if (RUSSIAN.test(text)) found.push({ key: text + SERVER, plural: false, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
  };
  (function visit(node: ts.Node): void {
    if (ts.isPropertyAssignment(node) && node.name.getText(sf) === 'message') add(node.initializer);
    if (ts.isNewExpression(node) && /Error$/.test(node.expression.getText(sf))) node.arguments?.forEach(add);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.SuperKeyword) node.arguments.forEach(add);
    ts.forEachChild(node, visit);
  })(sf);
  return found;
}

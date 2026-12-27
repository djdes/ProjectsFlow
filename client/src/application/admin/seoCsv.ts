import type { Kind, Observation } from '@/domain/seo';

export const columns = {
  positions: ['date','query','region','position','page'],
  queries: ['from','date','query','impressions','clicks','position'],
  competitors: ['date','domain','visits','organic','topics'],
  links: ['date','source','target','anchor','status','cost'],
} as const;

export const numeric = new Set(['visits','impressions','clicks','position','organic','cost']);
type Field = typeof columns[Kind][number];
export type Values = Partial<Record<Field, string>>;

export function toObservation(kind: Kind, values: Values, ggl: boolean): Observation {
  const fields: Record<string, string | number> = {};
  for (const name of columns[kind]) {
    const raw = values[name]?.trim() ?? '';
    if (numeric.has(name)) {
      if (!/^\d+(?:[.,]\d+)?$/.test(raw)) throw new Error('В числовом поле ожидается неотрицательное число.');
      fields[name] = Number(raw.replace(',', '.'));
    } else fields[name] = raw;
  }
  return { ...fields, kind, provider: ggl && kind === 'links' ? 'gogetlinks' : 'manual' } as Observation;
}

// Single-line fields only. Quoted separators and escaped double quotes are supported.
function readRow(line: string, separator: string) {
  const cells: string[] = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i+1] === '"') { value += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === separator) { cells.push(value.trim()); value = ''; }
    else value += char;
  }
  if (quoted) throw new Error('Проверьте кавычки. Каждая запись должна занимать одну строку.');
  cells.push(value.trim());
  return cells;
}

export function importCsv(text: string, kind: Kind, ggl: boolean): Observation[] {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const separator = header.includes(';') ? ';' : ',';
  const fields = readRow(header, separator);
  if (!columns[kind].every(name => fields.includes(name))) throw new Error('Неверные заголовки. Скачайте шаблон CSV.');
  if (lines.length < 1 || lines.length > 500) throw new Error('В файле должно быть от 1 до 500 записей.');
  return lines.map((line, i) => {
    const values = readRow(line, separator);
    if (values.length !== fields.length) throw new Error(`Проверьте строку ${i + 2} в файле.`);
    return toObservation(kind, Object.fromEntries(fields.map((key,j) => [key, values[j]])), ggl);
  });
}

export function csv(rows: (string | number)[][]): string {
  return '\uFEFF' + rows.map(row => row.map(cell => {
    const text = String(cell).replaceAll('"','""');
    return '"' + (/^[\s]*[=+\-@]/.test(text) ? "'" : '') + text + '"';
  }).join(';')).join('\r\n');
}

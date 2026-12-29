import { useMemo, useRef, useState } from 'react';
import { Positions, Placements } from './ReportInsights';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useContainer } from '@/infrastructure/di/container';
import type { Kind, Observation, Provider, Records } from '@/domain/seo';
import { columns, csv, importCsv, numeric, toObservation, type Values } from '@/application/admin/seoCsv';
import { names, Status, useSeoData } from './shared';

const captions: Record<string, string> = {
  from:'Начало', date:'Дата', region:'Регион', page:'Страница', query:'Запрос',
  position:'Позиция', impressions:'Показы', clicks:'Клики', visits:'Визиты', domain:'Домен',
  topics:'Темы', organic:'Органика, %', source:'Страница размещения', target:'Целевая страница',
  status:'Статус', cost:'Стоимость, ₽', anchor:'Текст ссылки', provider:'Источник', ctr:'CTR',
};
const statusNames: Record<string,string> = {
  planned:'Запланирована', pending:'На проверке', placed:'Размещена', replace:'Нужна замена', removed:'Снята',
};
const providers: Record<Kind, Provider[]> = { queries:['google','webmaster','metrika'], positions:['topvisor'], links:[], competitors:[] };
const help: Record<Kind, string> = {
  queries: 'Показы и клики в поиске за доступный период. Вебмастер возвращает до 500 фраз, Google и Метрика — до 1 000. Метрика учитывает визиты.',
  positions: 'История уже выполненных проверок Топвизора. Загружается до 500 фраз за раз. Нулевая позиция означает, что фраза не попала в проверенную глубину.',
  competitors: 'Заносите оценки месячных посещений и долю органического трафика по доменам. Используйте один источник и одинаковые периоды.',
  links: 'Реестр размещений. Для изменения статуса повторите адреса и текст ссылки с тем же источником. Покупки и платежи здесь не выполняются.',
};
const iso = (days: number) => {
  const local = new Date();
  local.setDate(local.getDate() - days);
  return new Date(local.getTime() - local.getTimezoneOffset()*60000).toISOString().slice(0,10);
};
const initial = () => ({ date: iso(0), from: iso(27), status:'planned' });
const label = (row: Observation, name: string) => {
  if (name === 'provider') return names[row.provider] + (row.imported ? ' · из файла' : '');
  if (name === 'region' && row.kind === 'positions') return row.regionTitle ?? row.region;
  if (name === 'status' && row.kind === 'links') return statusNames[row.status];
  if (name === 'ctr' && row.kind === 'queries' && row.impressions && row.clicks != null) return (row.clicks * 100 / row.impressions).toFixed(2) + '%';
  if (name === 'position' && row.kind === 'positions' && !row.position) return 'Вне выдачи';
  const value = Object.getOwnPropertyDescriptor(row, name)?.value;
  return String(typeof value === 'number' ? Math.round(value * 100) / 100 : value ?? '—');
};

function download(name: string, rows: (string | number)[][]) {
  const href = URL.createObjectURL(new Blob([csv(rows)], {type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = href;
  link.download = name + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function ReportPanel({ kind }: { kind: Kind }) {
  const { seoRepository } = useContainer();
  const state = useSeoData<Records>(() => seoRepository.list(kind));
  const [fields, setFields] = useState<Values>(initial);
  const [ggl, setGgl] = useState(false);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [from, setFrom] = useState(() => iso(30));
  const [to, setTo] = useState(() => iso(1));
  const [limit, setLimit] = useState(100);
  const [file, setFile] = useState<File>();
  const cols = ['provider', ...columns[kind], ...(kind === 'queries' ? ['ctr', 'visits'] : [])];
  const editor = useRef<HTMLDetailsElement>(null);
  const rows = state.data?.rows;
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (rows ?? []).filter(r => (!source || r.provider === source) &&
      (!term || Object.values(r).some(v => String(v).toLowerCase().includes(term)) ||
        names[r.provider].toLowerCase().includes(term) || r.kind === 'links' && statusNames[r.status].toLowerCase().includes(term)));
  }, [source, query, rows]);
  const store = (items: Observation[]) => seoRepository.record(items).then(r => `Обработано записей — ${r.count}`);
  return <div className="grid min-w-0 gap-4">
    <p className="text-muted-foreground">{help[kind]}</p>
    <Status state={state} />
    {state.data && providers[kind].length > 0 && <fieldset disabled={state.busy} className="flex min-w-0 flex-wrap items-end gap-3">
      <label>С<Input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
      <label>По<Input type="date" value={to} min={from} max={iso(0)} onChange={e => setTo(e.target.value)} /></label>
      {providers[kind].map(provider => state.data?.providers.includes(provider)
        ? <Button key={provider} disabled={!from || !to || from > to || Date.parse(to) - Date.parse(from) > 30 * 86400000}
          onClick={() => void state.load(async () => {
            const { count } = await seoRepository.sync(provider, from, to);
            if (count) return names[provider] + ' · получено записей — ' + count;
            return provider === 'topvisor' ? 'За период нет проверок. Платный съём не запускается.' :
              names[provider] + ' · за период нет доступных поисковых фраз.';
          })}>
          Загрузить · {names[provider]}</Button>
        : <span className="text-xs text-muted-foreground" key={provider}>{names[provider]} · нет подключения</span>)}
      <p className="w-full text-xs text-muted-foreground">Период для загрузки — до 31 дня включительно.</p>
    </fieldset>}
    {kind === 'links' && <Placements rows={visible} today={iso(0)} choose={date => {
      setFields(current => ({...current,date}));
      if (editor.current) {
        editor.current.open = true;
        editor.current.querySelector<HTMLInputElement>('input[type=url]')?.focus();
      }
    }} />}
    <details ref={editor} className="min-w-0 rounded-xl border border-border p-3">
      <summary className="cursor-pointer font-medium">Добавить запись или импортировать CSV</summary>
      <fieldset disabled={state.busy} className="mbs-3 grid min-w-0 gap-3">
        {kind === 'links' && <label className="flex items-center gap-2"><input type="checkbox" checked={ggl} onChange={e => setGgl(e.target.checked)} />Источник GoGetLinks</label>}
        <form className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={e => { e.preventDefault(); void state.load(async () => store([toObservation(kind, fields, ggl)])); }}>
          {columns[kind].map(name => <label key={name} className="grid min-w-0 gap-1">{captions[name]}
            {name === 'status' ? <select className="h-10 rounded-md border border-input bg-background px-2"
              value={fields.status} onChange={e => setFields({...fields,status:e.target.value})}>
              {Object.entries(statusNames).map(([v,n]) => <option key={v} value={v}>{n}</option>)}
            </select> : <Input required={name !== 'page' && name !== 'topics'}
              type={['date','from'].includes(name) ? 'date' : numeric.has(name) ? 'number' : ['source','target'].includes(name) ? 'url' : 'text'}
              min={numeric.has(name) ? 0 : undefined} max={name === 'organic' ? 100 : undefined}
              step={numeric.has(name) ? (['cost','organic'].includes(name) || (kind === 'queries' && name === 'position') ? .01 : 1) : undefined}
              value={fields[name] ?? ''} onChange={e => setFields({...fields,[name]:e.target.value})} />}
          </label>)}
          <Button type="submit">Сохранить запись</Button>
        </form>
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-bs border-border pbs-3">
          <Button variant="outline" onClick={() => download(kind+'-template', [[...columns[kind]]])}>Шаблон CSV</Button>
          <Input className="max-w-xs" type="file" aria-label="Файл CSV" accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0])} />
          <Button disabled={!file || file.size > 200000} onClick={() => void state.load(async () => store(importCsv(await file!.text(),kind,ggl)))}>Импортировать</Button>
        </div>
        <p className="text-xs text-muted-foreground">UTF-8, до 500 строк и 200 КБ. Дата в формате ГГГГ-ММ-ДД. {kind === 'links' && 'Статусы — planned, pending, placed, replace, removed.'}</p>
      </fieldset>
    </details>
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по отчёту" aria-label="Поиск по отчёту" className="max-w-xs" />
      <select aria-label="Источник отчёта" value={source} onChange={e => setSource(e.target.value)} className="h-10 max-w-full rounded-md border border-input bg-background px-2">
        <option value="">Все источники</option>{[...new Set(rows?.map(r => r.provider))].map(p => <option key={p} value={p}>{names[p]}</option>)}
      </select>
      <Button variant="outline" disabled={!visible.length}
        onClick={() => download(kind,[cols.map(c => captions[c]), ...visible.map(r => cols.map(c => label(r,c)))])}>Скачать отчёт</Button>
      <span className="text-muted-foreground">Записей — {visible.length}{rows?.length === 5000 && ' из последних 5 000'}</span>
    </div>
    {kind === 'positions' && <Positions rows={visible} />}
    {visible.length > 0 ? <div className="min-w-0 overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-start text-sm">
        <thead className="bg-muted"><tr>{cols.map(c => <th className="px-3 py-2 text-start font-medium" key={c}>{captions[c]}</th>)}
          {kind === 'links' && <th>Действия</th>}</tr></thead>
        <tbody>{visible.slice(0,limit).map((row,i) => <tr key={i} className="border-bs border-border">
          {cols.map(c => <td className="min-w-24 max-w-xs px-3 py-2 tabular-nums [overflow-wrap:anywhere]" key={c}>{label(row,c)}</td>)}
          {row.kind === 'links' && <td className="p-2"><select aria-label={'Статус ссылки ' + row.anchor} className="bg-background" value={row.status} disabled={state.busy}
            onChange={e => { const status = e.target.value as typeof row.status; void state.load(() => store([{...row,status}])); }}>
            {Object.entries(statusNames).map(([v,n]) => <option key={v} value={v}>{n}</option>)}
          </select></td>}
        </tr>)}</tbody>
      </table>
    </div> : state.data && <p className="text-muted-foreground">Нет записей. Измените фильтр или добавьте данные.</p>}
    {visible.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 100)}>Показать ещё</Button>}
  </div>;
}

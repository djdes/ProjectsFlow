import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { linkCalendar, rankHistory } from '@/application/admin/seoInsights';
import type { Observation } from '@/domain/seo';
import { names } from './shared';

export function Positions({ rows }: { rows: Observation[] }) {
  const { dates, lines } = useMemo(() => rankHistory(rows), [rows]);
  const [alerts, setAlerts] = useState(false);
  const [limit, setLimit] = useState(50);
  const flagged = lines.filter(r => r.change.alert);
  const shown = alerts ? flagged : lines;
  if (!lines.length) return null;
  return <section className="grid min-w-0 gap-2" aria-label="Динамика позиций">
    <h3 className="font-medium">Динамика позиций · {lines.length}</h3>
    <p className="text-xs text-muted-foreground">До семи последних дат. Изменения рассчитаны по двум последним замерам каждой фразы. Прочерк означает отсутствие замера, «вне» — за пределами проверенной глубины.</p>
    <label className="flex items-center gap-2"><input type="checkbox" checked={alerts} onChange={e => setAlerts(e.target.checked)} />
      Падение на 5 мест, выход из топ-10 или из выдачи · {flagged.length}</label>
    <div className="min-w-0 overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-start text-sm">
        <thead className="bg-muted"><tr><th className="px-3 py-2 text-start">Запрос и регион</th>
          <th className="px-3 text-start">Изменение</th>
          {dates.map(day => <th className="px-3 font-medium" key={day}>{day.slice(8)}.{day.slice(5,7)}</th>)}
          <th className="px-3 text-start">Страница</th></tr></thead>
        <tbody>{shown.slice(0,limit).map(({current, previous, days, key, change, changedPage}) =>
          <tr key={key} className="border-bs border-border">
            <td className="min-w-44 max-w-xs px-3 py-2 [overflow-wrap:anywhere]">{current.query}
              <small className="block text-muted-foreground">{names[current.provider]}{current.imported && ' · из файла'} · {current.regionTitle ?? current.region} · {current.date}</small>
            </td>
            <td className="min-w-28 px-3"><span className={change.alert ? 'text-destructive' : undefined}>{change.text}</span></td>
            {dates.map(day => {
              const point = days.get(day);
              return <td key={day} title={day} className="px-2 text-center tabular-nums">{point ? point.position || 'вне' : '—'}</td>;
            })}
            <td className="min-w-48 max-w-xs px-3 [overflow-wrap:anywhere]">{current.page || '—'}
              {changedPage && <small className="block text-muted-foreground">Раньше · {previous.page}</small>}</td>
          </tr>)}</tbody>
      </table>
    </div>
    {!shown.length && <p>Падений по этим условиям нет.</p>}
    {shown.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 50)}>Ещё фразы</Button>}
  </section>;
}

export function Placements({rows,today,choose}: {rows: Observation[]; today:string; choose: (day: string) => void}) {
  const [start, setStart] = useState(today);
  const calendar = linkCalendar(rows,start);
  const rub = (n: number) => n.toLocaleString('ru-RU',{maximumFractionDigits:2}) + ' ₽';
  return <details className="min-w-0 rounded-lg border border-border p-3">
    <summary className="cursor-pointer font-medium">План размещений на 30 дней</summary>
    <div className="my-3 flex flex-wrap items-end gap-3">
      <label>Начало периода<Input type="date" value={start} onChange={e => setStart(e.target.value)}/></label>
      <p>Размещений · {calendar.reduce((n, d) => n + d.items.length,0)} · {rub(calendar.reduce((n,d) => n + d.cost,0))}</p>
    </div>
    <p className="mb-2 text-xs text-muted-foreground">Выберите день, чтобы заполнить дату записи. Снятые ссылки исключены. Сумма учитывает текущие фильтры.</p>
    <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {calendar.map(d => <button key={d.day} type="button" className="min-w-0 rounded-lg border border-border p-2 text-start tabular-nums hover:bg-hover"
        aria-label={'Добавить размещение на ' + d.day} onClick={() => choose(d.day)}>
        <span className="block text-muted-foreground">{d.day.slice(8)}.{d.day.slice(5,7)}</span>
        <span className="text-xs [overflow-wrap:anywhere]">{d.items.length ? d.items.length + ' · ' + rub(d.cost) : '+ Добавить'}</span>
        {d.attention && <span className="block text-xs text-destructive">Замена</span>}
      </button>)}
    </div>
  </details>;
}

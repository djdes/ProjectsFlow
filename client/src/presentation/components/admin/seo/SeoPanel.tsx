import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useContainer } from '@/infrastructure/di/container';
import type { Health } from '@/domain/seo';
import { ArticleEditor } from './ArticleEditor';
import { ReportPanel } from './ReportPanel';
import { Connections } from './Connections';
import { useSeoData, Status, names } from './shared';

const tabs = [
  { value: 'health', label: 'Состояние сайта' }, { value: 'articles', label: 'Публикации' },
  { value: 'positions', label: 'Позиции' }, { value: 'queries', label: 'Запросы' },
  { value: 'competitors', label: 'Конкуренты' }, { value: 'links', label: 'Ссылки' },
] as const;

export default function SeoPanel() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(item => item.value === params.get('section'))?.value ?? 'health';
  return <section className="grid min-w-0 gap-4 text-sm" aria-label="Поисковая оптимизация">
    <div className="min-w-0 overflow-x-auto pbe-1">
      <SegmentedControl options={tabs} value={tab} onChange={section => setParams({ tab:'seo', section })} />
    </div>
    {tab === 'health' ? <SiteHealth /> : tab === 'articles' ? <ArticleEditor /> : <ReportPanel key={tab} kind={tab} />}
  </section>;
}

function SiteHealth() {
  const { seoRepository } = useContainer();
  const state = useSeoData<Health>(() => seoRepository.health());
  const [filter, setFilter] = useState('');
  const [warnings, setWarnings] = useState(false);
  const index = state.data?.index;
  const pages = state.data?.pages ?? [];
  const flagged = pages.filter(p => p.warnings.length > 0);
  const rows = (warnings ? flagged : pages).filter(p => (p.title + ' ' + p.path).toLowerCase().includes(filter.trim().toLowerCase()));
  return <div className="grid min-w-0 gap-4">
    <Status state={state} />
    {state.data && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Страницы', pages.length], ['Замечания по страницам', flagged.length],
          ['Внутренние переходы', pages.reduce((n,p) => n + p.links.length,0)],
          ['Настроено источников', state.data.providers.length]].map(([label, count]) =>
          <div className="rounded-xl border border-border p-3" key={label}>
            <p className="text-muted-foreground">{label}</p><p className="text-xl font-semibold tabular-nums">{count}</p>
          </div>)}
      </div>
      <p className="text-muted-foreground">
        Сборка от {new Date(state.data.builtAt).toLocaleString('ru-RU')} и текущие публикации.
        {' '}Проверки HTML, заголовков, ссылок, карты сайта и метаданных. Длина текста показана для редакторской проверки.
        {' '}Настроенные источники — {state.data.providers.map(p => names[p]).join(', ') || 'нет'}.
      </p>
      <Connections health={state.data} onImported={state.reload} />
      {index ? <details className="min-w-0 rounded-lg border border-border p-3">
        <summary className="cursor-pointer">IndexNow · новых и изменённых {index.changes.length} · снятых {index.removed.length}</summary>
        <p className="my-2 text-muted-foreground">Адреса передаются поисковым системам по вашему подтверждению. Попадание в выдачу не гарантируется.</p>
        {index.lastAt && <p>Последняя отправка · {new Date(index.lastAt).toLocaleString('ru-RU')} · HTTP {index.lastStatus}</p>}
        <ul className="my-2 max-h-56 overflow-y-auto [overflow-wrap:anywhere]">
          {index.changes.map(path => <li key={path}>{path}</li>)}
          {index.removed.map(path => <li key={path} className="text-destructive">Снята · {path}</li>)}
        </ul>
        <Button variant="outline" disabled={state.busy || !index.changes.length && !index.removed.length} onClick={() => {
          if (!window.confirm('Передать показанные адреса в IndexNow?')) return;
          void state.load(async () => {
            const result = await seoRepository.indexNow(index.version);
            return 'IndexNow принял адресов — ' + result.count + (result.status === 202 ? '. Ожидается проверка ключа.' : '.');
          });
        }}>Отправить в IndexNow</Button>
      </details> : <p className="text-xs text-muted-foreground">IndexNow · нет подключения</p>}
      {state.data.check && <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={state.busy || state.data.check.running}
          onClick={() => void state.load(async () => (await seoRepository.check()).started ?
            'Проверка запущена. Нажмите «Обновить», чтобы увидеть результат.' : 'Уже проверяли в течение часа. Показан последний отчёт.')}>
          Проверить сайт</Button>
        <span className="text-muted-foreground">{state.data.check.started ?
          (state.data.check.running ? 'Проверяется' : 'Проверено') + ' · ' + state.data.check.completed + ' из ' +
          state.data.check.total + ' · ' + new Date(state.data.check.started).toLocaleString('ru-RU') : 'Обход доступен раз в час'}</span>
      </div>}
      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label="Найти страницу" placeholder="Заголовок или путь" className="max-w-sm" value={filter} onChange={e => setFilter(e.target.value)} />
        <label className="flex items-center gap-2"><input type="checkbox" checked={warnings} onChange={e => setWarnings(e.target.checked)} />Только с замечаниями</label>
        <Button variant="outline" onClick={state.reload}>Обновить</Button>
        <a className="text-primary" href="/sitemap.xml" target="_blank" rel="noreferrer">Карта сайта ↗</a>
      </div>
      <div className="min-w-0 divide-y divide-border">
        {rows.length === 0 && <p>Подходящих страниц нет.</p>}
        {rows.map(p => <details className="py-2 [overflow-wrap:anywhere]" key={p.path}>
          <summary className="cursor-pointer">
            {p.title} <span className="text-xs text-muted-foreground">{p.path} · {Math.ceil(p.bytes / 1024)} КБ
              {p.probe && ' · HTTP ' + (p.probe.status || '—') + ' · ' + p.probe.ms + ' мс'}</span>
            {p.warnings.length > 0 && <span className="ms-2 text-destructive">{p.warnings.join(' · ')}</span>}
          </summary>
          <div className="grid gap-1 py-2 ps-4 text-muted-foreground">
            <p>H1 — {p.h1}</p><p>Описание — {p.description}</p>
            <p>Разметка — {p.schemas.join(', ')} · Ссылок — {p.links.length}</p>
            <a href={p.path} target="_blank" rel="noreferrer" className="text-primary">Открыть страницу ↗</a>
          </div>
        </details>)}
      </div>
    </>}
  </div>;
}

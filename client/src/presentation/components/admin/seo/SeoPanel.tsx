import { useMemo, useState } from 'react';
import { siteLinks } from '@/application/admin/seoInsights';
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
  const [weak, setWeak] = useState(false);
  const graph = useMemo(() => siteLinks(state.data?.pages ?? []), [state.data?.pages]);
  const index = state.data?.index;
  const pages = state.data?.pages ?? [];
  const flagged = pages.filter(p => p.warnings.length > 0);
  const term = filter.trim().toLowerCase();
  const rows = (warnings ? flagged : pages).filter(p => {
    const item = graph.index.get(p.path)!;
    if (weak && item.sources.length >= 2 && item.depth != null) return false;
    return (p.title + ' ' + p.path).toLowerCase().includes(term);
  });
  return <div className="grid min-w-0 gap-4">
    <Status state={state} />
    {state.data && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Страницы', pages.length], ['Замечания по страницам', flagged.length],
          ['Внутренние переходы', graph.total],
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
        <label className="flex items-center gap-2"><input type="checkbox" checked={weak} onChange={e => setWeak(e.target.checked)} />
          Мало ссылок или нет пути с главной · {graph.weak}</label>
        <Button variant="outline" onClick={state.reload}>Обновить</Button>
        <a className="text-primary" href="/sitemap.xml" target="_blank" rel="noreferrer">Карта сайта ↗</a>
      </div>
      <div className="min-w-0 divide-y divide-border">
        {rows.length === 0 && <p>Подходящих страниц нет.</p>}
        {rows.map(page => <PageRow key={page.path} page={page} links={graph.index.get(page.path)!} />)}
      </div>
    </>}
  </div>;
}

function PageRow({ page, links }: { page: Health['pages'][number]; links: { sources: string[]; depth: number | null; outgoing: Set<string> } }) {
  // Avoid mounting thousands of links for collapsed audit results.
  const [open, setOpen] = useState(false);
  return <details className="py-2 [overflow-wrap:anywhere]" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer">
      {page.title} <span className="text-xs text-muted-foreground">{page.path} · {Math.ceil(page.bytes / 1024)} КБ
        {page.probe && ' · HTTP ' + (page.probe.status || '—') + ' · ' + page.probe.ms + ' мс'}</span>
      {page.warnings.length > 0 && <span className="ms-2 text-destructive">{page.warnings.join(' · ')}</span>}
    </summary>
    {open && <div className="grid gap-1 py-2 ps-4 text-muted-foreground">
      <p>H1 — {page.h1}</p><p>Описание — {page.description}</p>
      <p>Разметка — {page.schemas.join(', ')} · Исходящих ссылок — {links.outgoing.size}</p>
      <p>Переходов с главной — {links.depth ?? 'нет пути'}</p>
      <details>
        <summary className="cursor-pointer">Ссылаются страницы · {links.sources.length}</summary>
        <ul className="mt-1 max-h-52 overflow-auto">
          {links.sources.map(path => <li key={path}>
            <a className="text-primary" href={path} target="_blank" rel="noreferrer">{path} ↗</a>
          </li>)}
        </ul>
      </details>
      <a href={page.path} target="_blank" rel="noreferrer" className="text-primary">Открыть страницу ↗</a>
    </div>}
  </details>;
}

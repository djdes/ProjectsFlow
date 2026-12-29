import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useContainer } from '@/infrastructure/di/container';
import { actionErrorMessage } from '@/lib/actionFeedback';
import type { Connection, Health, RemoteProvider, SearchEngine } from '@/domain/seo';
import { names } from './shared';

const providers: RemoteProvider[] = ['metrika', 'topvisor', 'google', 'webmaster'];

export function Connections({ health, onImported }: { health: Health; onImported: () => void }) {
  const { seoRepository } = useContainer();
  const [results, setResults] = useState<Connection[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [file, setFile] = useState<File>();
  const analytics = health.analytics;
  const paths = new Set(health.pages.map(p => p.path));

  async function importFile() {
    if (busy || !file) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (!file.name.endsWith('.pfseo') || file.size > 4 * 1024 * 1024) {
        setError('Выберите файл .pfseo размером до 4 МБ.');
        return;
      }
      const report = JSON.parse(await file.text());
      if (report?.format !== 'projectsflow-seo-1' || report.host !== 'projectsflow.ru' ||
          !Array.isArray(report.sources) || !Array.isArray(report.rows)) {
        setError('Ожидается выгрузка отчётов projectsflow.ru.');
        return;
      }
      const { count } = await seoRepository.importReport(report);
      setMessage('Сводок из файла — ' + report.sources.length + '. Записей в отчётах — ' + count + '.');
      setResults([]);
      onImported();
    } catch (e) { setError(e instanceof SyntaxError ? 'Файл выгрузки повреждён.' : actionErrorMessage(e)); }
    finally { setBusy(false); }
  }

  async function run(engine?: SearchEngine) {
    if (busy) return;
    if (engine && !window.confirm('Передать https://projectsflow.ru/sitemap.xml в ' + names[engine] + '?')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (engine) {
        const { added } = await seoRepository.submitSitemap(engine);
        setResults(current => current.map(r => r.provider === engine ? { ...r, sitemap: true } : r));
        setMessage(added ? 'Карта сайта принята. Индексация может занять время.' : 'Карта сайта уже зарегистрирована.');
      } else {
        setResults([]);
        const { sources } = await seoRepository.connections();
        setResults(sources);
        setMessage('Доступ подтверждён для ' + sources.filter(s => s.ready).length + ' из ' + sources.length + ' источников.');
      }
    } catch (e) { setError(actionErrorMessage(e)); }
    finally { setBusy(false); }
  }

  return <details className="min-w-0 rounded-lg border border-border p-3">
    <summary className="cursor-pointer font-medium">Счётчики и поисковые системы</summary>
    {analytics && <div className="my-3 grid gap-1">
      <p>Аналитика по согласию · Метрика {analytics.ym || '—'} · GA4 {analytics.ga || '—'}</p>
      <p className="text-muted-foreground">Метки подтверждения прав в HTML · Google {analytics.googleTag ? 'есть' : '—'} · Яндекс {analytics.yandexTag ? 'есть' : '—'}</p>
    </div>}
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={busy || !health.providers.length} onClick={() => void run()}>Проверить подключения</Button>
      <span className="text-xs text-muted-foreground">Чтение отчётов без запуска платных проверок</span>
    </div>
    <details className="mb-3">
      <summary className="cursor-pointer">Загрузить локальный отчёт</summary>
      <p className="my-2 text-muted-foreground">Файл .pfseo с данными только для projectsflow.ru. Ключи сервисов остаются на компьютере, где создан отчёт.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="file" accept=".pfseo" aria-label="Локальный отчёт SEO" className="min-w-0 max-w-xs"
          onChange={event => setFile(event.target.files?.[0])} />
        <Button variant="outline" disabled={!file || busy} onClick={() => void importFile()}>Импортировать отчёт</Button>
      </div>
    </details>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {(busy || message) && <p role="status">{busy ? 'Выполняется запрос…' : message}</p>}
    <div className="divide-y divide-border">
      {providers.map(provider => {
        const remote = results.find(item => item.provider === provider);
        const saved = health.summaries?.find(item => item.provider === provider);
        const source = remote?.ready ? remote : saved;
        const configured = health.providers.includes(provider);
        return <div key={provider} className="grid min-w-0 gap-2 py-3 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-baseline gap-2">
            <strong>{names[provider]}</strong>
            <span className={remote && !remote.ready ? 'text-destructive' : 'text-muted-foreground'}>
              {remote?.detail ?? (configured ? 'Доступ ещё не проверен' : 'Доступ к API не настроен')}
            </span>
          </div>
          {saved && !remote?.ready && <p>Из файла · {new Date(saved.capturedAt).toLocaleString('ru-RU')} · {saved.detail}</p>}
          {source?.metrics && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {source.metrics.map(metric => <div key={metric.label} className="rounded-lg bg-muted p-2">
              <p className="text-xs text-muted-foreground">{metric.label}</p>
              <p className="font-semibold tabular-nums">{metric.value.toLocaleString('ru-RU')}</p>
            </div>)}
          </div>}
          {remote?.ready && (provider === 'webmaster' || provider === 'google') && remote.sitemap !== undefined &&
            <div>{remote.sitemap ? 'Карта сайта зарегистрирована' :
              <Button variant="outline" disabled={busy} onClick={() => void run(provider)}>Отправить карту сайта · {names[provider]}</Button>}
            </div>}
          {source?.targets && <details className="min-w-0">
            <summary className="cursor-pointer">Целевые страницы · фраз {source.targets.length} · требуют сверки {source.targets.filter(t => !paths.has(t.path)).length}</summary>
            <ul className="mt-2 grid max-h-80 gap-2 overflow-auto text-sm">
              {source.targets.map(({ query, group, path }, i) => <li key={i} className="grid gap-1 md:grid-cols-3">
                <span className="text-muted-foreground">{group}</span>
                <span>{query}</span>
                {paths.has(path) ? <a href={path} target="_blank" rel="noreferrer" className="text-primary">{path} ↗</a> :
                  <span className="text-destructive">{path ? 'Нет в каталоге · ' + path : 'Проверьте ссылку'}</span>}
              </li>)}
            </ul>
          </details>}
        </div>;
      })}
    </div>
  </details>;
}

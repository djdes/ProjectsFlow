// Run locally with --import tsx. Never load a third-party app's whole environment into the server.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SearchReports } from '../server/src/infrastructure/seo/SearchReports.ts';
import { reportFile } from '../server/src/presentation/seo/schemas.ts';

export async function collectReport(reports, now = new Date()) {
  const iso = daysAgo => new Date(now.getTime() - daysAgo * 86400000).toISOString().slice(0,10);
  const from = iso(28);
  const to = iso(1);
  const sources = [];
  const rows = [];
  const skipped = [];
  for (const { provider, ready, detail, metrics, targets } of await reports.inspect()) {
    if (!ready) {
      skipped.push(provider);
      continue;
    }
    try {
      const records = await reports.load(provider, from, to);
      sources.push({ provider, detail, metrics, targets });
      rows.push(...records);
    } catch {
      if (provider === 'webmaster' && metrics?.length) {
        sources.push({ provider, detail:detail + ' · данные запросов недоступны', metrics });
        continue;
      }
      skipped.push(provider);
    }
  }
  const parsed = reportFile.safeParse({
    format:'projectsflow-seo-1', host:'projectsflow.ru', capturedAt:now.toISOString(), from, to, sources, rows,
  });
  if (!parsed.success) throw new Error('Проверьте доступы ProjectsFlow, размер и формат данных.');
  return { data: parsed.data, skipped };
}

export async function saveReport(env, directory = '.cache/reports') {
  const { data, skipped } = await collectReport(new SearchReports(env));
  const content = JSON.stringify(data);
  if (Buffer.byteLength(content) > 4 * 1024 * 1024) throw new Error('Выгрузка больше 4 МБ. Выберите меньше источников.');
  const file = resolve(directory, 'ProjectsFlow-' + data.capturedAt.replace(/[:.]/g,'-') + '.pfseo');
  await mkdir(directory, { recursive:true, mode:0o700 });
  await writeFile(file, content, { mode:0o600, flag:'wx' });
  return { file, sources:data.sources.map(s => s.provider), count:data.rows.length, skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { file, sources, count, skipped } = await saveReport(process.env);
    console.log('Источники —', sources.join(', '), '· записей —', count);
    if (skipped.length) console.warn('Нет доступа или данных подходящего формата —', skipped.join(', '));
    console.log('Файл для импорта в /admin/seo —', file);
  } catch {
    console.error('Не удалось создать отчёт. Проверьте права на projectsflow.ru, формат и объём данных.');
    process.exitCode = 1;
  }
}

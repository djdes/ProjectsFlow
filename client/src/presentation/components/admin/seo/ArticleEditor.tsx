import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useContainer } from '@/infrastructure/di/container';
import { languages, type Article, type Editorial, type Language, type Edit } from '@/domain/seo';
import { Status, useSeoData } from './shared';

const path = (slug: string, locale: Language) => `${locale === 'ru' ? '' : '/' + locale}/blog/posts/${slug}/`;
const empty = { title: '', description: '', body: '' };
const date = (ms: number) => new Date(ms).toLocaleString('ru-RU');

export function ArticleEditor() {
  const { seoRepository } = useContainer();
  const state = useSeoData<Editorial>(() => seoRepository.articles());
  const [slug, setSlug] = useState('');
  const [locale, setLocale] = useState<Language>('ru');
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(empty);
  const [time, setTime] = useState('');
  const [dirty, setDirty] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const articles = state.data?.articles ?? [];
  const selected = articles.find(a => a.slug === slug && a.locale === locale);
  const original = articles.find(a => a.slug === slug && a.locale === 'ru');
  const [openedAt] = useState(Date.now);
  const release = time ? Date.parse(time) : openedAt;
  const source = original?.scheduled && original.scheduled.at <= release ? original.scheduled : original?.live;
  const visible = (a: Article) => state.data?.visible.includes(path(a.slug, a.locale));
  const open = (a?: Article, lang: Language = a?.locale ?? 'ru') => {
    if (dirty && !window.confirm('Оставить несохранённые изменения и открыть другую запись?')) return;
    const target = articles.find(row => row.slug === a?.slug && row.locale === lang);
    setSlug(a?.slug ?? '');
    setLocale(lang);
    setDraft(target?.draft ?? empty);
    setRevision(target?.revision ?? 0);
    setTime('');
    setConfirmed(false);
    setDirty(false);
    setReviewed(0);
  };
  const submit = (action: Edit['action']) => {
    if (state.busy) return;
    void state.load(async () => {
      const updated = await seoRepository.save({
        slug, locale, revision, sourceRevision: reviewed, ...draft, action,
        ...(action === 'publish' && time ? { publishAt: Date.parse(time) } : {}),
      });
      setRevision(updated.revision);
      setDraft(updated.draft);
      setTime('');
      setConfirmed(false);
      setDirty(false);
      return action === 'draft' ? 'Черновик сохранён' : action === 'withdraw' ? 'Публикация снята' :
        action === 'cancel' ? 'Отложенный выпуск отменён' : time ? 'Выпуск запланирован' : 'Статья опубликована';
    });
  };
  const canPublish = draft.title.trim().length >= 5 && draft.description.trim().length >= 30 && draft.body.trim().length >= 100 &&
    (locale === 'ru' || (source && reviewed === source.revision)) && (!time || release > openedAt);
  return <div className="grid min-w-0 gap-4">
    <Status state={state} />
    <p className="text-muted-foreground">Здесь хранятся публикации редакции. Статьи из репозитория обновляются при сборке сайта.</p>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(210px,1fr)_minmax(0,2fr)]">
      <div className="grid min-w-0 content-start gap-2">
        <Button variant="outline" disabled={state.busy} onClick={() => open()}>Новая статья</Button>
        {articles.map(a => <button key={path(a.slug,a.locale)} type="button" disabled={state.busy}
          className="rounded-lg border border-border p-3 text-start [overflow-wrap:anywhere] hover:bg-hover aria-pressed:bg-active"
          aria-pressed={a.slug === slug && a.locale === locale && revision > 0} onClick={() => open(a)}>
          <span className="block font-medium">{a.draft.title}</span>
          <span className="text-xs text-muted-foreground">{a.locale.toUpperCase()} · {visible(a) ? 'На сайте' :
            a.live ? 'Нужна сверка перевода' : 'Черновик'}</span>
          {a.scheduled && <span className="block text-xs">Выпуск {date(a.scheduled.at)}</span>}
        </button>)}
      </div>
      <form className="min-w-0" onSubmit={e => { e.preventDefault(); submit('draft'); }}>
        <fieldset className="grid min-w-0 gap-3" disabled={state.busy || !state.data} onChange={() => { setDirty(true); setConfirmed(false); }}>
          <div className="flex flex-wrap items-center gap-2">
            {languages.map(lang => <Button key={lang} type="button" variant={lang === locale ? 'secondary' : 'outline'}
              disabled={!original || !revision} onClick={() => open(original, lang)}>{lang.toUpperCase()}</Button>)}
            {selected && visible(selected) && <a className="text-primary" href={path(slug,locale)} target="_blank" rel="noreferrer">На сайте ↗</a>}
          </div>
          <label>Адрес статьи
            <Input required maxLength={96} readOnly={revision !== 0 || locale !== 'ru'} value={slug} pattern="[a-z0-9]+(-[a-z0-9]+)*"
              placeholder="pervaya-zadacha" onChange={e => setSlug(e.target.value)} />
            <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{path(slug, locale)}</span>
          </label>
          {!revision && selected && <p role="alert">Этот адрес уже занят. Откройте статью из списка.</p>}
          <label>Заголовок
            <Input required maxLength={160} value={draft.title} onChange={e => setDraft({...draft,title:e.target.value})} />
          </label>
          <label>Описание для поиска
            <Input maxLength={360} value={draft.description} onChange={e => setDraft({...draft,description:e.target.value})} />
          </label>
          <label>Текст
            <textarea className="block min-h-56 w-full rounded-md border border-input bg-background p-3" maxLength={50000}
              value={draft.body} onChange={e => setDraft({...draft,body:e.target.value})} />
          </label>
          <p className="text-xs text-muted-foreground">Разделяйте абзацы пустой строкой. Для подзаголовка начните абзац с ## и пробела. Для выпуска нужно минимум 5 символов в заголовке, 30 в описании и 100 в тексте.</p>
          <details className="rounded-lg border border-border p-3 [overflow-wrap:anywhere]">
            <summary className="cursor-pointer">Предпросмотр</summary>
            <h2 className="mbs-3 text-xl font-semibold">{draft.title}</h2><p>{draft.description}</p>
            {draft.body.split(/\r?\n\s*\r?\n/).map((text,i) => text.startsWith('## ') ?
              <h3 key={i} className="mbs-3 font-semibold">{text.slice(3)}</h3> : <p className="mbs-3 whitespace-pre-line" key={i}>{text}</p>)}
          </details>
          <label>Время выпуска по часам браузера, если нужно отложить
            <Input type="datetime-local" value={time} onChange={e => setTime(e.target.value)} />
          </label>
          {locale !== 'ru' && (source ? <details open>
            <summary className="cursor-pointer">Оригинал · {source.title}</summary>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{source.description}{'\n'}{source.body}</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={reviewed === source.revision}
              onChange={e => setReviewed(e.target.checked ? source.revision : 0)} />Перевод сверен с этой версией</label>
          </details> : <p>Сначала опубликуйте оригинал на русском языке.</p>)}
          {selected?.scheduled && <p>Запланирован выпуск {date(selected.scheduled.at)}. Новая публикация заменит это расписание.</p>}
          {locale === 'ru' && selected?.live && <p>После обновления оригинала переводы скроются до повторной сверки.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" disabled={!!selected && !revision}>Сохранить черновик</Button>
            <Button type="button" disabled={!canPublish || !slug || (!!selected && !revision)}
              onClick={e => { if (e.currentTarget.form?.reportValidity()) submit('publish'); }}>
              {time ? 'Запланировать' : 'Опубликовать'}</Button>
            {revision > 0 && selected?.scheduled && <Button type="button" variant="outline" disabled={dirty}
              onClick={() => submit('cancel')}>Отменить выпуск</Button>}
            {revision > 0 && selected?.live && <Button type="button" variant="destructive" disabled={dirty}
              onClick={() => confirmed ? submit('withdraw') : setConfirmed(true)}>
              {confirmed ? 'Подтвердить снятие' : 'Снять с публикации'}</Button>}
          </div>
        </fieldset>
      </form>
    </div>
  </div>;
}

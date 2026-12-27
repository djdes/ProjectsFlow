export const languages = ['ru', 'en', 'uz'] as const;
export type Language = typeof languages[number];

export type Copy = { title: string; description: string; body: string };
export type Published = Copy & { at: number; firstPublishedAt: number; revision: number; sourceRevision: number };
export type Article = {
  slug: string; locale: Language; revision: number; updatedMs: number;
  draft: Copy; live: Published | null; scheduled: Published | null;
};
export type Edit = Copy & {
  slug: string; locale: Language; revision: number; sourceRevision: number;
  action: 'draft' | 'publish' | 'withdraw' | 'cancel'; publishAt?: number;
};

export class SeoError extends Error {
  constructor(readonly code: 'conflict' | 'invalid' | 'unavailable' | 'provider' | 'not_found', message: string) {
    super(message);
  }
}

export function asOf(article: Article, now: number): Article {
  const { scheduled } = article;
  return scheduled && scheduled.at <= now ? { ...article, live: scheduled, scheduled: null } : article;
}

export function editArticle(previous: Article | undefined, edit: Edit, now: number, original?: Article): Article {
  if ((previous?.revision ?? 0) !== edit.revision) {
    throw new SeoError('conflict', 'Статья уже изменилась. Загрузите свежую версию.');
  }
  const { slug, locale, title, description, body, action } = edit;
  const revision = edit.revision + 1;
  const draft = { title, description, body };
  if (!previous && action !== 'draft' && action !== 'publish') throw new SeoError('not_found', 'Такой статьи нет.');
  const result: Article = previous
    ? { ...asOf(previous, now), updatedMs: now, revision }
    : { slug, locale, revision, updatedMs: now, draft, scheduled: null, live: null };

  if (action === 'withdraw') return { ...result, live: null, scheduled: null };
  if (action === 'cancel') {
    if (!result.scheduled) throw new SeoError('conflict', 'Отложенной публикации уже нет. Обновите список.');
    return { ...result, scheduled: null };
  }
  if (action === 'draft') return { ...result, draft };
  if (title.length < 5 || description.length < 30 || body.length < 100) {
    throw new SeoError('invalid', 'Для публикации нужны заголовок от 5, описание от 30 и текст от 100 символов.');
  }
  const at = edit.publishAt ?? now;
  if (edit.publishAt != null && at <= now) throw new SeoError('invalid', 'Выберите будущее время или опубликуйте сразу.');
  const source = original && asOf(original, at).live;
  if (locale !== 'ru' && (!source || source.revision !== edit.sourceRevision)) {
    throw new SeoError('conflict', 'Сверьте перевод с опубликованной русской версией.');
  }
  const copy = { ...draft, revision, at, firstPublishedAt: result.live?.firstPublishedAt ?? at,
    sourceRevision: locale === 'ru' ? revision : edit.sourceRevision };
  return at > now ? { ...result, draft, scheduled: copy } : { ...result, draft, scheduled: null, live: copy };
}

export type PublicArticle = Published & Pick<Article, 'slug' | 'locale'>;
export function publicArticles(articles: readonly Article[], now: number): PublicArticle[] {
  const live = articles.flatMap(a => {
    const copy = asOf(a, now).live;
    return copy ? [{ slug: a.slug, locale: a.locale, ...copy }] : [];
  });
  const originals = new Map(live.filter(a => a.locale === 'ru').map(a => [a.slug, a.revision]));
  return live.filter(a => originals.get(a.slug) === a.sourceRevision)
    .sort((a, b) => b.at - a.at || a.slug.localeCompare(b.slug));
}

export function articlePath(a: Pick<Article, 'slug' | 'locale'>): string {
  return `${a.locale === 'ru' ? '' : '/' + a.locale}/blog/posts/${a.slug}/`;
}

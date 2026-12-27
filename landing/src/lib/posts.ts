import { getCollection } from 'astro:content';

// All formats, including Markdown and RSS, share one publication policy.
export function publishedPosts() {
  const now = Date.now();
  return getCollection('blog', ({ data }) => !data.draft && data.date.getTime() <= now)
    .then(posts => posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id)));
}

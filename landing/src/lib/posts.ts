import { getCollection } from 'astro:content';

// All formats, including Markdown and RSS, share one publication policy.
export async function publishedPosts() {
  const now = Date.now();
  const posts = await getCollection('blog', ({ data }) => !data.draft && data.date.getTime() <= now);
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id));
}

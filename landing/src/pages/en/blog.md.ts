import type { APIRoute } from 'astro';
import { enBlogMeta } from '@/data/en/blog';
import { SITE_URL } from '@/data/en/site';
import { publishedPosts } from '@/lib/posts';

export const GET: APIRoute = async () => {
  const posts = await publishedPosts();
  const lines = [
    '# ProjectsFlow Journal',
    '',
    'Practical guides to building and scaling products with AI agents.',
    '',
    `[Journal in English](${SITE_URL}/en/blog/) · [Journal in Russian](${SITE_URL}/blog/)`,
    '',
    '## Articles in Russian',
    '',
  ];
  for (const post of posts) {
    const { title, description } = enBlogMeta(post.id, post.data);
    lines.push(`- [${title.replace(/[[\]]/g, '\\$&')}](${SITE_URL}/blog/${post.id}/) — ${description}`);
  }
  return new Response(lines.join('\n') + '\n', { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};

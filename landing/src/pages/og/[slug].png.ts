// /og/<slug>.png — обложка статьи журнала для превью ссылки (1200×630), по файлу на статью.
// Собирается статикой вместе с лендингом; рисунок — lib/ogCover.ts.
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { readingMinutes } from '@/lib/blog';
import { coverPng } from '@/lib/ogCover';

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
};

export const GET: APIRoute = ({ props }) => {
  const post = props.post as CollectionEntry<'blog'>;
  const png = coverPng({
    title: post.data.title,
    topic: post.data.topic,
    meta: `${readingMinutes(post.body ?? '')} мин чтения`,
  });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};

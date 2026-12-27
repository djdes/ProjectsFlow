import { SITE_URL } from '@/data/site';

export function breadcrumbs(items: [string, string][]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [['ProjectsFlow', '/'] as const, ...items].map(([name, path], i) => ({
      '@type': 'ListItem', name, position: i + 1, item: new URL(path, SITE_URL).href,
    })),
  };
}

export function xml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

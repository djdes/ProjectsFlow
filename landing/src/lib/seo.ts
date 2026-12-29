import { SITE_URL } from '@/data/site';
import type { Plan } from '@/data/pricing';

export function planOffers(plans: readonly Plan[], path: '/pricing/' | '/en/') {
  return plans.map(plan => ({
    '@type': 'Offer', name: plan.name, price: String(plan.priceRub), priceCurrency: 'RUB',
    url: SITE_URL + path + '#' + plan.id, description: plan.tagline,
  }));
}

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

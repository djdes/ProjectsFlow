// English pricing showcase mirroring landing/src/data/pricing.ts.
// Prices stay accurate in RUB (0 / 1,900 / 3,900 ₽) matching backend billing.
import type { Plan } from '../pricing';

export const PLANS: readonly Plan[] = [
  {
    id: 'free',
    name: 'Free',
    priceRub: 0,
    priceNote: 'forever',
    tagline: 'Bring your own Claude subscription',
    features: [
      'connect your own Claude subscription',
      'kanban board, projects, task delegation',
      'full cost visibility, no platform limits',
      'no credit card to get started',
    ],
    cta: 'Start for free',
    highlight: false,
    href: '/register',
  },
  {
    id: 'prime',
    name: 'Prime',
    priceRub: 1900,
    priceNote: 'per month',
    tagline: 'Hosted Claude included, no API keys needed',
    features: [
      'built-in online Claude subscription',
      'generous AI budget with zero key setup',
      'project autopilot & smart rephrasing',
      'priority task queue',
    ],
    cta: 'Upgrade to Prime',
    highlight: true,
    badge: 'Popular',
    trialCta: 'Try 1 hour for free',
    href: '/register?plan=prime',
  },
  {
    id: 'vip',
    name: 'VIP',
    priceRub: 3900,
    priceNote: 'per month',
    tagline: 'Expanded AI budget for teams',
    features: [
      'built-in online Claude subscription',
      'expanded AI budget',
      'everything in Prime with 2× limits',
      'top execution priority',
    ],
    cta: 'Request access',
    highlight: false,
    requestOnly: true,
    href: '/register?plan=vip',
  },
] as const;

export function formatRubEn(value: number): string {
  return value.toLocaleString('en-US');
}

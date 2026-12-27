// English FAQ mirroring landing/src/data/faq.ts — direct, honest, jargon-free answers.
import type { FaqItem } from '../faq';

export const FAQ: readonly FaqItem[] = [
  {
    q: 'Do I need to know how to code?',
    a: 'No. Describe what you want in plain words and the platform handles the implementation. It is built for people who care about shipped results, not wrestling with tooling.',
  },
  {
    q: 'I am not a developer. Will this work for me?',
    a: 'Yes. If you design products and want to turn ideas into working software fast, ProjectsFlow is made for you. No technical background is required.',
  },
  {
    q: 'Do I own everything I build?',
    a: 'Completely. All code and assets belong to you. If you ever decide to leave, you take everything with you — zero lock-in.',
  },
  {
    q: 'How is this better than a regular AI chat?',
    a: 'Chat gives you snippets of text. Here, your idea actually becomes a working product: tasks run to completion, progress stays visible in one place, and you see exact costs.',
  },
  {
    q: 'Do I need my own AI API keys?',
    a: 'Not on Prime or VIP: Claude is built in and ready online with no keys or setup. On the Free plan, you simply connect your own Claude subscription.',
  },
  {
    q: 'How much does it cost?',
    a: 'You can start free with no credit card. Prime is 1,900 ₽/month (with a free 1-hour trial before paying), and VIP is 3,900 ₽/month by request. If a paid plan is not a fit, we refund you.',
  },
  {
    q: 'Is this just another task tracker?',
    a: 'No. Trackers only store tasks. ProjectsFlow actively moves your project toward completion — less management overhead, more shipped software.',
  },
] as const;

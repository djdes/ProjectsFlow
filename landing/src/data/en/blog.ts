// English metadata for blog index (/en/blog/), /en/index.md, and /en/llms*.txt.
// Article bodies live in src/content/blog/*.md (currently in Russian); this map gives
// natural English titles, descriptions, and topic labels for the English journal index.

export interface EnBlogPostMeta {
  readonly title: string;
  readonly description: string;
}

export const EN_TOPIC_LABELS: Readonly<Record<string, string>> = {
  Практика: 'Practice',
  Продукт: 'Product',
  Деньги: 'Finances',
  Автоматизация: 'Automation',
};

export const EN_BLOG_META: Readonly<Record<string, EnBlogPostMeta>> = {
  'ai-vorkery-delegirovanie': {
    title: 'How to delegate tasks to AI workers without losing control',
    description:
      'What an AI worker actually is, how to write clear briefs, where to draw the trust boundary, and how to stay in control through review instead of micromanagement.',
  },
  'bezopasnost-vaib-kodinga': {
    title: 'Vibe-coding security: how not to leak API keys and secrets',
    description:
      'Practical hygiene for AI-assisted development: .gitignore rules, secret rotation, least-privilege tokens, and automated pre-deploy checks.',
  },
  'chto-takoe-vaib-koding': {
    title: 'What is vibe-coding and how to start from scratch',
    description:
      'Vibe-coding in plain language: outcome-first thinking, who it fits, picking your first mini-project, and common beginner mistakes.',
  },
  'claude-vnutri-platformy': {
    title: 'Built-in Claude subscription vs. your own API key',
    description:
      'Comparing hosted Claude inside the platform against bring-your-own-key: where managed access saves time and when your own keys make more sense.',
  },
  'dengi-proekta-prostym-yazykom': {
    title: 'Project profit and spend in plain terms — no accounting jargon',
    description:
      'Two core numbers, per-task cost tracking, the signals to watch on your finance dashboard, and what to do with them.',
  },
  'kakuyu-llm-vybrat': {
    title: 'Claude, ChatGPT, or Gemini: which LLM to choose for building software',
    description:
      'Comparing Claude, ChatGPT, and Gemini on code quality, context handling, agent reliability, and cost — plus a one-hour test to pick your own.',
  },
  'kanban-dlya-odnogo': {
    title: 'Kanban for one: how to run a project solo',
    description:
      'How a simple three-to-four column board clears mental clutter, protects focus, and keeps solo makers from drowning in ideas.',
  },
  'onbording-pervyh-polzovatelej': {
    title: 'User onboarding: how not to lose your first users at the door',
    description:
      'Where newcomers drop off, finding your aha-moment, removing friction, and reading retention signals to know onboarding works.',
  },
  'produkt-za-vykhodnye': {
    title: 'How to build an MVP in a weekend — without writing a line of code',
    description:
      'A step-by-step two-day playbook from idea to a working link you can share: what to include, what to defer, and common traps.',
  },
  'skolko-stoit-zapustit-produkt': {
    title: 'How much it really costs to launch a product solo',
    description:
      'A realistic breakdown of solo launch costs: what you can skip, hidden expenses, and how to avoid overpaying on day one.',
  },
};

export function enTopicLabel(ruTopic: string): string {
  return EN_TOPIC_LABELS[ruTopic] ?? ruTopic;
}

export function enBlogMeta(slug: string, fallback: EnBlogPostMeta): EnBlogPostMeta {
  return EN_BLOG_META[slug] ?? fallback;
}

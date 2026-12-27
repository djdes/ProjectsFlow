// English landing copy (/en/). Also feeds /en/index.md and /en/llms-full.txt so the web page
// and AI-facing Markdown stay in sync. Pricing lives in en/pricing.ts, FAQ in en/faq.ts.
import type { DetailId, Fact, PlatformId, TitledText } from '../home';

export const HERO = {
  badgeStrong: 'Claude built in',
  badgeRest: 'no API keys or setup',
  titleA: 'Describe your idea.',
  titleB: 'Get a shipped product.',
  lead: 'A platform for people building with AI. Describe a task in plain words, workers build it inside your repo, and you watch live and approve the result.',
  note: 'Free plan forever. No credit card required.',
  noteMore: 'Works in your browser, on iPhone, and in Telegram.',
  noteMoreLink: 'See all',
} as const;

/** Statement revealed word-by-word on scroll. */
export const STATEMENT =
  'Trackers just store tasks. ProjectsFlow gets them done: AI workers pick cards from your board, write code, run checks, and bring finished work ready for your approval.';

export const FACTS: readonly Fact[] = [
  { value: '0\u00A0₽', text: 'to start: free plan forever' },
  { value: '1\u00A0hour', text: 'of Prime free, no card needed' },
  { value: 'in\u00A0RUB', text: 'every project cost right in view' },
  { value: '100%\u00A0yours', text: 'code and output: take it anytime' },
];

export const BIG_FEATURES: readonly (TitledText & { readonly id: 'live' | 'autopilot' })[] = [
  {
    id: 'live',
    title: 'LIVE feed: see every action as it happens',
    text: 'Watch what AI reads, edits, and tests in real time. Your comments and worker actions stay in one unified timeline inside the task.',
  },
  {
    id: 'autopilot',
    title: 'Autopilot: your project moves on its own',
    text: 'Turn it on and the platform plans the next steps toward your goal and executes them while you focus elsewhere. Come back to real progress.',
  },
];

export const STEPS: readonly (TitledText & { readonly id: 'idea' | 'workers' | 'checks' | 'accept' })[] = [
  {
    id: 'idea',
    title: 'Describe the idea',
    text: 'Write it in plain language, like texting a teammate. The platform breaks it down into board tasks.',
  },
  {
    id: 'workers',
    title: 'AI picks up the tasks',
    text: 'Workers operate directly in your repository. Every step appears in the task’s LIVE feed.',
  },
  {
    id: 'checks',
    title: 'Verified before you see it',
    text: 'Before asking for review, the worker runs the build and tests and spins up a live preview.',
  },
  {
    id: 'accept',
    title: 'You review and approve',
    text: 'Check the live preview and accept the result. Need tweaks? Leave a note and send it right back.',
  },
];

export const DETAILS: readonly (TitledText & { readonly id: DetailId })[] = [
  { id: 'team', title: 'Team collaboration', text: 'Invite teammates, assign roles, and ship projects together.' },
  { id: 'telegram', title: 'Telegram notifications', text: 'Digests, mentions, and task updates land straight in Telegram.' },
  { id: 'commits', title: 'Commits linked to tasks', text: 'Every commit attaches to its task so you always see what changed and when.' },
  { id: 'finance', title: 'Project finances', text: 'Revenue, expenses, and project profit tracked clearly in one place.' },
  { id: 'monitoring', title: 'Server monitoring', text: 'We watch your servers and alert you before small issues become outages.' },
  { id: 'together', title: 'Everything in one place', text: 'Notes, credentials, and history live next to the work — not scattered across chats.' },
  { id: 'public', title: 'Public roadmap board', text: 'Share live progress with clients or your community via a single link.' },
  { id: 'search', title: 'Instant search', text: 'Press ⌘K to jump to any task or project in a second.' },
];

export const PLATFORMS: readonly { readonly id: PlatformId; readonly name: string; readonly title: string; readonly note: string }[] = [
  { id: 'browser', name: 'Web browser', title: 'Browser', note: 'any desktop' },
  { id: 'iphone', name: 'iPhone as a PWA app', title: 'iPhone', note: 'as an app' },
  { id: 'telegram', name: 'Telegram', title: 'Telegram', note: 'digests & replies' },
  { id: 'mcp', name: 'Claude Code via MCP', title: 'Claude Code', note: 'via MCP' },
  { id: 'github', name: 'GitHub', title: 'GitHub', note: 'commits on tasks' },
];

export const GUARANTEES: readonly (TitledText & { readonly id: 'trial' | 'refund' | 'help' | 'nolockin' })[] = [
  { id: 'trial', title: 'First hour free', text: 'Try Prime for a full hour with no credit card.' },
  { id: 'refund', title: 'Money-back guarantee', text: 'Paid plan not a fit? We refund without hoops.' },
  { id: 'help', title: 'Hands-on help if stuck', text: 'Hit a snag? We jump in and sort it out for free.' },
  { id: 'nolockin', title: 'Zero lock-in', text: 'Everything you build is yours. Leave anytime and take your code.' },
];

export const FINAL = {
  titleA: 'Describe your first task today.',
  titleB: 'See your first result within the hour.',
} as const;

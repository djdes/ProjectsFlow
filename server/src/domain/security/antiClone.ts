// Protection against automated copying of the product: signals seen on a signed-in browser
// session and their score. Pure rules; the state lives in application/security.

export type AntiCloneMode = 'off' | 'observe' | 'enforce';

// ANTI_CLONE_MODE. Without it the protection is on in production only, so development, tests and
// browser smoke runs are not affected.
export function resolveAntiCloneMode(value: string | undefined, nodeEnv: string | undefined): AntiCloneMode {
  if (value === 'off' || value === 'observe' || value === 'enforce') return value;
  return nodeEnv === 'production' ? 'enforce' : 'off';
}

export type CloneSignals = {
  readonly trapped: boolean;
  readonly automationUa: boolean;
  readonly webdriver: boolean;
  // Distinct product areas opened in the window, and within the last minute.
  readonly areas: number;
  readonly burstAreas: number;
  readonly requests: number;
  // Whether the web app's signal header arrived at all, and the real input it counted.
  readonly clientSeen: boolean;
  readonly humanEvents: number;
};

export type CloneReason =
  | 'trap'
  | 'automation_ua'
  | 'webdriver'
  | 'breadth_high'
  | 'breadth_mid'
  | 'burst'
  | 'no_human'
  | 'no_client_signals';

export const CHALLENGE_SCORE = 70;
// About 80% and 55% of the areas listed in application/security/apiArea.ts. Breadth alone never
// reaches CHALLENGE_SCORE: a person looking through the whole product is not challenged.
export const BREADTH_HIGH = 14;
export const BREADTH_MID = 10;
// Areas opened without real input before it counts as `no_human`.
export const BURST_AREAS = 8;
// Areas opened within a minute before it counts as `burst`.
export const BURST_BREADTH_AREAS = 10;
// Missing signals count only after a broad sweep: a tab opened before the signals existed does
// not send them either.
export const NO_CLIENT_REQUESTS = 60;

const AUTOMATION_UA =
  /HeadlessChrome|Playwright|Puppeteer|Selenium|PhantomJS|python-requests|python-urllib|aiohttp|httpx|curl\/|Wget|Go-http-client|node-fetch|undici|axios\/|Scrapy|libwww|GPTBot|ClaudeBot|Claude-User|anthropic-ai|ChatGPT-User|OAI-SearchBot|PerplexityBot|CCBot|Bytespider/i;

export function isAutomationUserAgent(userAgent: string): boolean {
  return AUTOMATION_UA.test(userAgent);
}

// `cleared`: the person confirmed the account recently, so browsing speed and breadth no longer
// count; only signs of a program do.
export function scoreSignals(
  s: CloneSignals,
  opts: { readonly cleared: boolean },
): { readonly score: number; readonly reasons: readonly CloneReason[] } {
  const found: Array<readonly [CloneReason, number]> = [];
  if (s.trapped) found.push(['trap', 100]);
  if (s.automationUa) found.push(['automation_ua', 70]);
  if (s.webdriver) found.push(['webdriver', 70]);
  if (s.clientSeen && s.areas >= BURST_AREAS && s.humanEvents < 2 * s.areas) found.push(['no_human', 40]);
  if (!opts.cleared) {
    if (s.areas >= BREADTH_HIGH) found.push(['breadth_high', 45]);
    else if (s.areas >= BREADTH_MID) found.push(['breadth_mid', 25]);
    if (s.burstAreas >= BURST_BREADTH_AREAS) found.push(['burst', 30]);
    if (!s.clientSeen && s.areas >= BREADTH_HIGH && s.requests >= NO_CLIENT_REQUESTS) {
      found.push(['no_client_signals', 30]);
    }
  }
  return {
    score: found.reduce((sum, [, points]) => sum + points, 0),
    reasons: found.map(([reason]) => reason),
  };
}

// Public IDs only. Reporting credentials never cross this boundary.
export function publicAnalytics(env: NodeJS.ProcessEnv) {
  const valid = (value: string | undefined, pattern: RegExp) => value && pattern.test(value) ? value : '';
  const token = /^[a-zA-Z0-9_-]{6,160}$/;
  const google = valid(env.SEO_GOOGLE_VERIFICATION, token);
  const yandex = valid(env.SEO_YANDEX_VERIFICATION, token);
  const ga = valid(env.SEO_PUBLIC_GA4, /^G-[A-Z0-9]{5,20}$/);
  const ym = valid(env.SEO_PUBLIC_METRIKA, /^[1-9]\d{3,12}$/);
  return { google, yandex, ga, ym };
}

export function analyticsHead(env: NodeJS.ProcessEnv): string {
  const { google, yandex, ga, ym } = publicAnalytics(env);
  return [
    google && `<meta name="google-site-verification" content="${google}">`,
    yandex && `<meta name="yandex-verification" content="${yandex}">`,
    (ga || ym) && `<script defer src="/seo-analytics.js" data-ga="${ga}" data-ym="${ym}"></script>`,
  ].join('');
}

const head = analyticsHead(process.env);
export function withAnalytics(html: string): string {
  return head ? html.replace('</head>', head + '</head>') : html;
}

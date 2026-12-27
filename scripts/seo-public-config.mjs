import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// This file ships in the release. Never serialize process.env or provider credentials.
export function publicSeoConfig(env) {
  const verification = /^[a-zA-Z0-9_-]{6,160}$/;
  const fields = {
    SEO_PUBLIC_METRIKA: /^[1-9]\d{3,12}$/,
    SEO_PUBLIC_GA4: /^G-[A-Z0-9]{5,20}$/,
    SEO_GOOGLE_VERIFICATION: verification,
    SEO_YANDEX_VERIFICATION: verification,
    SEO_INDEXNOW_KEY: /^(?!llms-full$)[a-z0-9-]{8,128}$/i,
  };
  const lines = [];
  for (const [name, pattern] of Object.entries(fields)) {
    const value = env[name];
    if (!value) continue;
    if (!pattern.test(value)) throw new Error('Invalid public SEO setting ' + name);
    lines.push(name + '=' + value);
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../server/dist/.env.seo-public', import.meta.url), publicSeoConfig(process.env));
}

import React from 'react';

// Links in a message: http(s) and www. addresses up to whitespace; trailing punctuation
// («см. https://site.ru.», «(https://site.ru)») stays text.
const URL_RE = /((?:https?:\/\/|www\.)[^\s<>]+)/gi;
const TRAILING_RE = /[.,;:!?)\]}»"']+$/;

function renderMentions(text: string, key: string): React.ReactNode[] {
  // Подсветка @упоминаний (приблизительно: токен @… до пробела).
  return text.split(/(@[^\s@]+)/g).map((p, i) =>
    p.startsWith('@') ? (
      <span key={`${key}-${i}`} className="font-medium text-primary-ink">
        {p}
      </span>
    ) : (
      <span key={`${key}-${i}`}>{p}</span>
    ),
  );
}

export function renderBody(body: string): React.ReactNode {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of body.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const url = m[0].replace(TRAILING_RE, '');
    if (!url) continue;
    if (start > last) out.push(...renderMentions(body.slice(last, start), `t${last}`));
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    out.push(
      <a
        key={`u${start}`}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary-ink underline underline-offset-2 [overflow-wrap:anywhere]"
        onClick={(e) => e.stopPropagation()}
      >
        {url}
      </a>,
    );
    last = start + url.length;
  }
  if (last < body.length) out.push(...renderMentions(body.slice(last), `t${last}`));
  return out;
}

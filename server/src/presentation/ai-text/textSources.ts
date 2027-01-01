import { z } from 'zod';

const label = z.string().max(96).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
const integration = z.object({ sourceId: label, operation: label.optional() }).strict();
export type TextSources = ReadonlyMap<string, z.infer<typeof integration>>;

// An account owner may label a dedicated integration token. Keep attribution
// separate from server-approved aliases and deny it scheduling privileges.
export function declaredSource(name?: string): { sourceId: string; operation?: string } | undefined {
  const match = name?.match(/^ralph\/([a-z0-9][a-z0-9.-]{0,62})(?:\/([a-z0-9][a-z0-9_-]{0,30}))?$/);
  if (!match) return undefined;
  return { sourceId: 'token.' + match[1], ...(match[2] ? { operation: 'token.' + match[2] } : {}) };
}

/** Keys are internal token record IDs, never the bearer values. Monitoring is optional. */
export function parseTextSources(raw: string | undefined): TextSources {
  if (!raw) return new Map();
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    const sources = new Map<string, z.infer<typeof integration>>();
    for (const [id, value] of Object.entries(data)) {
      if (!label.safeParse(id).success) throw new Error();
      sources.set(id, integration.parse(value));
    }
    return sources;
  } catch {
    // Never print the mapping or a parser error that could quote the input.
    console.warn('[ai-text] Invalid RALPH_TEXT_SOURCES_JSON, source attribution disabled');
    return new Map();
  }
}

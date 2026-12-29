import { z } from 'zod';

const label = z.string().max(96).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/);
const integration = z.object({ sourceId: label, operation: label.optional() }).strict();
export type TextSources = ReadonlyMap<string, z.infer<typeof integration>>;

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

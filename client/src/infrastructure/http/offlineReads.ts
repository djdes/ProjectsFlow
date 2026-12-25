import { DEADLINE_ERROR } from './fetchWithDeadline';

// Offline reading (phone PWA): the last successful GET of each read endpoint is kept in the
// page's Cache Storage, keyed by account and workspace, and served when the network is gone.
// Mutations are never queued — the banner says changes will not be saved. The store is wiped
// on logout, on an expired session and when another account signs in on this device.

export type OfflineStore = {
  put(key: string, text: string, savedAt?: number): Promise<void>;
  get(key: string): Promise<string | null>;
  /** The saved copy with the time it was saved (null for copies saved before times were kept). */
  read(key: string): Promise<{ text: string; savedAt: number | null } | null>;
  /** Removes stored copies whose offline key matches `predicate` (e.g. invalidated by an own write). */
  deleteMatching(predicate: (key: string) => boolean): Promise<void>;
  clear(): Promise<void>;
};

const SAVED_AT_HEADER = 'X-Pf-Saved-At';

const CACHE_NAME = 'pf-offline-reads-v1';
const MAX_BYTES = 400_000;
const OWNER_KEY = 'pf-offline-owner';

/** Read endpoints worth keeping: JSON lists and cards, not auth flows, streams or files. */
export function isOfflineCacheable(path: string): boolean {
  if (path === '/auth/me') return true;
  if (/^\/auth(\/|$)/.test(path)) return false;
  if (/\/(stream|events|download|export)(\/|\?|$)/.test(path)) return false;
  return true;
}

export function offlineKey(owner: string, workspace: string | null, path: string): string {
  return `/__pf/offline/${encodeURIComponent(owner)}/${encodeURIComponent(workspace ?? 'account')}${path.startsWith('/') ? '' : '/'}${path}`;
}

/** Extracts the API path from an offline key belonging to `owner` (null for other keys/owners). */
export function offlinePathOf(key: string, owner: string): string | null {
  const prefix = `/__pf/offline/${encodeURIComponent(owner)}/`;
  if (!key.startsWith(prefix)) return null;
  const slash = key.indexOf('/', prefix.length);
  return slash === -1 ? null : key.slice(slash);
}

/** fetch rejected (no network, DNS, aborted by our deadline) — not an HTTP error status. */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof Error && error.name === DEADLINE_ERROR);
}

export function fitsOfflineStore(text: string): boolean {
  return text.length > 0 && text.length <= MAX_BYTES;
}

export function cacheStorageStore(): OfflineStore | null {
  if (typeof caches === 'undefined') return null;
  return {
    async put(key, text, savedAt = Date.now()) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(
        key,
        new Response(text, { headers: { 'Content-Type': 'application/json', [SAVED_AT_HEADER]: String(savedAt) } }),
      );
    },
    async get(key) {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(key);
      return hit ? hit.text() : null;
    },
    async read(key) {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(key);
      if (!hit) return null;
      const savedAt = Number(hit.headers.get(SAVED_AT_HEADER));
      return { text: await hit.text(), savedAt: Number.isFinite(savedAt) && savedAt > 0 ? savedAt : null };
    },
    async deleteMatching(predicate) {
      const cache = await caches.open(CACHE_NAME);
      if (typeof cache.keys !== 'function' || typeof cache.delete !== 'function') return;
      const requests = await cache.keys();
      await Promise.all(
        requests.map((req) => {
          let pathname = req.url;
          try {
            pathname = new URL(req.url).pathname + new URL(req.url).search;
          } catch {
            /* relative key in test stand-ins */
          }
          return predicate(pathname) ? cache.delete(req) : Promise.resolve(false);
        }),
      );
    },
    async clear() {
      await caches.delete(CACHE_NAME);
    },
  };
}

export function readOfflineOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function writeOfflineOwner(owner: string | null): void {
  try {
    if (owner) localStorage.setItem(OWNER_KEY, owner);
    else localStorage.removeItem(OWNER_KEY);
  } catch {
    /* storage unavailable — offline reading just stays off */
  }
}

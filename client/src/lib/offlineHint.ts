// Lightweight localStorage hints used by both infrastructure (offlineReads/httpClient)
// and presentation (ProtectedRoute speculative chunk preload).

const OWNER_KEY = 'pf-offline-owner';
const LAST_WORKSPACE_KEY = 'pf-offline-workspace';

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

export function readLastWorkspace(): string | null {
  try {
    return localStorage.getItem(LAST_WORKSPACE_KEY);
  } catch {
    return null;
  }
}

export function writeLastWorkspace(workspaceId: string | null): void {
  try {
    if (workspaceId) localStorage.setItem(LAST_WORKSPACE_KEY, workspaceId);
    else localStorage.removeItem(LAST_WORKSPACE_KEY);
  } catch {
    /* storage unavailable */
  }
}

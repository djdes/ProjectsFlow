import { lazy, type ComponentType } from 'react';
import { loadModule } from '@/lib/loadModule';

const modules = new Map<string, () => Promise<unknown>>();
const listeners = new Set<() => void>();
let pending = 0;
export const subscribePageLoad = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const getPendingPageLoads = (): number => pending;
// React invokes lazy loaders while rendering. Notify mounted subscribers after that render.
const notify = (): void => {
  queueMicrotask(() => {
    for (const listener of listeners) listener();
  });
};

export function lazyPage<M extends Record<string, unknown>>(
  loader: () => Promise<M>,
  key: keyof M,
): ComponentType {
  let promise: Promise<{ default: ComponentType }> | undefined;
  const load = () =>
    (promise ??= loadModule(loader)
      .then((module) => ({ default: module[key] as ComponentType }))
      .catch((error) => {
        promise = undefined;
        throw error;
      }));
  modules.set(String(key), load);
  return lazy(() => {
    pending += 1;
    notify();
    return load()
      .catch((error) => {
        window.dispatchEvent(new Event('pf:page-load-error'));
        throw error;
      })
      .finally(() => {
        pending -= 1;
        notify();
      });
  });
}

const destinations: Array<[RegExp, string]> = [
  [/^\/$/, 'InboxPage'],
  [/^\/all-tasks\/?$/, 'AllWorkspaceTasksPage'],
  [/^\/ai(?:\/|$)/, 'AiPage'],
  [/^\/profile(?:\/|$)/, 'ProfilePage'],
  [/^\/projects\/[^/]+\/?$/, 'TasksPage'],
  [/^\/projects\/[^/]+\/overview$/, 'ProjectPage'],
  [/^\/projects\/[^/]+\/kb$/, 'KbPage'],
  [/^\/projects\/[^/]+\/studio/, 'ProjectStudioPage'],
  [/^\/projects\/[^/]+\/tasks\/[^/]+$/, 'TaskDetailPage'],
  [/^\/projects\/[^/]+\/finance$/, 'FinancePage'],
  [/^\/projects\/[^/]+\/monitoring$/, 'MonitoringPage'],
  [/^\/workspaces\/[^/]+\/settings$/, 'WorkspaceSettingsPage'],
];

/** Speculative downloads only on a connection that can afford them. */
function canPreload(): boolean {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return !(
    connection?.saveData ||
    /(^|-)2g$/.test(connection?.effectiveType ?? '') ||
    !navigator.onLine
  );
}

let appReady = false;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pf:app-ready',
    () => {
      appReady = true;
    },
    { once: true },
  );
}

/**
 * The rich-text editor (comments, descriptions) is the heaviest chunk, ~200 KB gzipped, and
 * was fetched only when the first task opened. Fetched while the page is genuinely idle after
 * startup settles, so @tiptap never races initial data loads.
 */
export function preloadEditorWhenIdle(): void {
  if (typeof window === 'undefined' || !canPreload()) return;
  const load = (): void => {
    void import('@/presentation/components/editor/RichTextEditor').catch(() => {
      /* Opening a task retries the import. */
    });
  };
  const schedule = (): void => {
    window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(load, { timeout: 5000 });
      } else {
        load();
      }
    }, 2500);
  };
  if (appReady) schedule();
  else window.addEventListener('pf:app-ready', schedule, { once: true });
}

/** Preload AppShell + the current route chunk in parallel with initial auth check. */
export function preloadShellAndRoute(pathname: string): void {
  if (!canPreload()) return;
  void modules
    .get('AppShell')?.()
    .catch(() => {
      /* Route render retries the import. */
    });
  preloadPage(pathname);
}

/** Import code only, never user data. Failed speculative imports can be retried. */
export function preloadPage(href: string): void {
  if (!canPreload()) return;
  try {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) return;
    const name = destinations.find(([pattern]) =>
      pattern.test(url.pathname),
    )?.[1];
    if (name)
      void modules
        .get(name)?.()
        .catch(() => {
          /* Navigation retries the import. */
        });
  } catch {
    /* Non-route links are not preloaded. */
  }
}

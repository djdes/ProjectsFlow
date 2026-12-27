import { useCallback, useEffect, useState } from 'react';
import { useContainer } from '@/infrastructure/di/container';
import { onTabReturn } from '@/lib/tabReturn';
import { NOTIFICATIONS_CHANGED_EVENT } from './useNotificationStream';
import { useCurrentWorkspace } from './useCurrentWorkspace';

// SSE уведомлений приходит только по активному пространству — события чужих не долетают,
// поэтому счётчики соседних пространств подстраховывает редкий опрос.
const POLL_MS = 60_000;

/**
 * Непрочитанные «для меня» в других пространствах (назначили задачу, упомянули, ответили).
 * Колокольчик считает только активное пространство: без этого счётчика в переключателе
 * человек в личном пространстве не узнавал, что его ждут в командном.
 */
export function useOtherWorkspacesUnread(): {
  counts: Readonly<Record<string, number>>;
  total: number;
  refresh: () => void;
} {
  const { notificationRepository } = useContainer();
  const { workspace } = useCurrentWorkspace();
  const currentId = workspace?.id ?? null;
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});

  const refresh = useCallback((): void => {
    notificationRepository
      .countUnreadInOtherWorkspaces()
      .then((next) =>
        setCounts((prev) => {
          const prevKeys = Object.keys(prev);
          const nextKeys = Object.keys(next);
          if (
            prevKeys.length === nextKeys.length &&
            nextKeys.every((k) => prev[k] === next[k])
          ) {
            return prev;
          }
          return next;
        }),
      )
      .catch(() => {
        /* тихо — счётчик не критичен, остаётся прежним */
      });
  }, [notificationRepository]);

  useEffect(() => {
    if (!currentId) return undefined;
    refresh();
    let debounceTimer: number | undefined;
    const scheduleRefresh = (): void => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        debounceTimer = undefined;
        refresh();
      }, 250);
    };
    const onPoll = (): void => {
      if (!document.hidden) refresh();
    };
    const id = window.setInterval(onPoll, POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, scheduleRefresh);
    const offTabReturn = onTabReturn(refresh);
    return () => {
      window.clearTimeout(debounceTimer);
      window.clearInterval(id);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, scheduleRefresh);
      offTabReturn();
    };
  }, [refresh, currentId]);

  const total = Object.entries(counts).reduce((sum, [id, n]) => (id === currentId ? sum : sum + n), 0);
  return { counts, total, refresh };
}

// «99+» — счётчик в строке пространства не раздувает ширину меню.
export function formatUnreadCount(n: number): string {
  return n > 99 ? '99+' : String(n);
}

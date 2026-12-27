import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Project } from '@/domain/project/Project';
import { useContainer } from '@/infrastructure/di/container';
import { PROJECT_CHANGED_EVENT, TASK_CHANGED_EVENT } from './useNotificationStream';
import { useReadRefreshed } from './useReadRefreshed';

type ProjectsContextValue = {
  // Shared with the repository while the answer is unchanged: never mutated in place.
  data: readonly Project[] | null;
  loading: boolean;
  error: Error | null;
  // Добавить только что созданный проект в начало списка (оптимистичное обновление).
  applyAppend: (p: Project) => void;
  // Заменить существующий проект (после edit/update).
  applyReplace: (p: Project) => void;
  // Переставить проекты в заданном порядке id (оптимистичная сортировка). id, которых нет
  // в списке (например, inbox), сохраняют относительное положение в хвосте.
  applyReorder: (orderedIds: readonly string[]) => void;
  // Переключить favorite-флаг проекта (см. db/040). При favorite=true локально
  // ставит favoriteSortOrder = MAX(существующие favs) + 1, чтобы новый избранный
  // встал в конец секции «Избранное» — то же, что делает сервер.
  applyToggleFavorite: (projectId: string, favorite: boolean) => void;
  // Переставить favorites в заданном порядке id (только те, что isFavorite=true).
  applyReorderFavorites: (orderedIds: readonly string[]) => void;
  // Перезагрузить список с сервера (для live-обновлений по SSE и refetch-on-focus).
  refresh: () => void;
};

const ProjectsCtx = createContext<ProjectsContextValue | null>(null);

export function ProjectsProvider({ children }: { children: ReactNode }): React.ReactElement {
  const { listProjects } = useContainer();
  // Known from an earlier visit or the copy saved on this device: the sidebar and a project
  // opened by a direct link render at once, and the list refreshes in the background.
  const [data, setData] = useState<readonly Project[] | null>(() => listProjects.peek());
  const [error, setError] = useState<Error | null>(null);
  // Гард от гонок: учитываем результат только последней загрузки.
  const loadSeq = useRef(0);
  const latestInFlight = useRef(0);

  // latest (default) — after a change or an event: wait for the current list. Otherwise what is
  // known comes at once and a newer list is announced (useReadRefreshed below).
  const load = useCallback((latest: boolean) => {
    if (!latest && latestInFlight.current > 0) return;
    const seq = (loadSeq.current += 1);
    if (latest) latestInFlight.current += 1;
    listProjects
      .forScreen({ latest })
      .then((projects) => {
        if (seq === loadSeq.current) {
          setData(projects);
          setError(null);
        }
      })
      .catch((e: Error) => {
        if (seq === loadSeq.current) setError(e);
      })
      .finally(() => {
        if (latest && latestInFlight.current > 0) latestInFlight.current -= 1;
      });
  }, [listProjects]);
  const refresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    load(false);
  }, [load]);
  useReadRefreshed(() => load(false), ['projects']);

  // Live-обновление списка проектов.
  useEffect(() => {
    let projectTimer: ReturnType<typeof setTimeout> | null = null;
    let taskTimer: ReturnType<typeof setTimeout> | null = null;
    // PROJECT_CHANGED — редкое, юзер-инициированное (rename/create): быстрый debounce.
    const onProject = (): void => {
      if (projectTimer) clearTimeout(projectTimer);
      projectTimer = setTimeout(refresh, 400);
    };
    // TASK_CHANGED — при активном воркере валит ПОТОКОМ (SSE), а список проектов от него по
    // сути не меняется (нужен лишь для taskCount в сайдбаре). Рефетч всего дерева на каждый
    // тик = «тап срабатывает через секунды». Жёстко коалесцируем: не чаще раза в 5с.
    const onTask = (): void => {
      if (taskTimer) return;
      taskTimer = setTimeout(() => {
        taskTimer = null;
        refresh();
      }, 5000);
    };
    window.addEventListener(PROJECT_CHANGED_EVENT, onProject);
    window.addEventListener(TASK_CHANGED_EVENT, onTask);
    return () => {
      if (projectTimer) clearTimeout(projectTimer);
      if (taskTimer) clearTimeout(taskTimer);
      window.removeEventListener(PROJECT_CHANGED_EVENT, onProject);
      window.removeEventListener(TASK_CHANGED_EVENT, onTask);
    };
  }, [refresh]);

  const applyAppend = useCallback((project: Project): void => {
    setData((prev) => (prev === null ? [project] : [project, ...prev]));
  }, []);

  const applyReplace = useCallback((project: Project): void => {
    setData((prev) => (prev === null ? [project] : prev.map((p) => (p.id === project.id ? project : p))));
  }, []);

  const applyReorder = useCallback((orderedIds: readonly string[]): void => {
    setData((prev) => {
      if (prev === null) return prev;
      const byId = new Map(prev.map((p) => [p.id, p]));
      const reordered = orderedIds
        .map((id) => byId.get(id))
        .filter((p): p is Project => p !== undefined);
      const idSet = new Set(orderedIds);
      const rest = prev.filter((p) => !idSet.has(p.id));
      return [...reordered, ...rest];
    });
  }, []);

  const applyToggleFavorite = useCallback((projectId: string, favorite: boolean): void => {
    setData((prev) => {
      if (prev === null) return prev;
      // При favorite=true: новый favoriteSortOrder = MAX(существующие) + 1. Это
      // дублирует серверную логику; на следующем refresh подтянем авторитетные значения.
      const maxFavOrder = prev
        .filter((p) => p.isFavorite)
        .reduce((max, p) => Math.max(max, p.favoriteSortOrder), -1);
      return prev.map((p) => {
        if (p.id !== projectId) return p;
        return favorite
          ? { ...p, isFavorite: true, favoriteSortOrder: maxFavOrder + 1 }
          : { ...p, isFavorite: false };
      });
    });
  }, []);

  const applyReorderFavorites = useCallback((orderedIds: readonly string[]): void => {
    setData((prev) => {
      if (prev === null) return prev;
      // Назначаем favoriteSortOrder по позиции в orderedIds; не-favorites не трогаем.
      const orderById = new Map(orderedIds.map((id, i) => [id, i] as const));
      return prev.map((p) => {
        const idx = orderById.get(p.id);
        return idx !== undefined && p.isFavorite
          ? { ...p, favoriteSortOrder: idx }
          : p;
      });
    });
  }, []);

  const value = useMemo<ProjectsContextValue>(
    () => ({
      data,
      loading: data === null && error === null,
      error,
      applyAppend,
      applyReplace,
      applyReorder,
      applyToggleFavorite,
      applyReorderFavorites,
      refresh,
    }),
    [data, error, applyAppend, applyReplace, applyReorder, applyToggleFavorite, applyReorderFavorites, refresh],
  );

  return <ProjectsCtx.Provider value={value}>{children}</ProjectsCtx.Provider>;
}

// Без провайдера (публичные страницы, изолированные тесты) — null вместо исключения.
export function useOptionalProjectsContext(): ProjectsContextValue | null {
  return useContext(ProjectsCtx);
}

export function useProjectsContext(): ProjectsContextValue {
  const c = useContext(ProjectsCtx);
  if (!c) throw new Error('useProjectsContext must be used inside <ProjectsProvider>');
  return c;
}

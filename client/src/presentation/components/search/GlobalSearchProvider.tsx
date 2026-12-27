import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const LazyTaskSearchDialog = lazy(() =>
  import('./TaskSearchDialog').then((m) => ({ default: m.TaskSearchDialog })),
);

type GlobalSearch = {
  readonly open: () => void;
};

const GlobalSearchCtx = createContext<GlobalSearch | null>(null);

// Глобальная палитра поиска: одно состояние open на всё приложение + хоткей Cmd/Ctrl+K.
// Диалог рендерится один раз здесь; триггеры (хоткей, кнопка в сайдбаре) зовут open().
export function GlobalSearchProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => {
    setMounted(true);
    setIsOpen(true);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setMounted(true);
        setIsOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const value = useMemo<GlobalSearch>(() => ({ open }), [open]);

  return (
    <GlobalSearchCtx.Provider value={value}>
      {children}
      {mounted && (
        <Suspense fallback={null}>
          <LazyTaskSearchDialog open={isOpen} onOpenChange={setIsOpen} />
        </Suspense>
      )}
    </GlobalSearchCtx.Provider>
  );
}

export function useGlobalSearch(): GlobalSearch {
  const ctx = useContext(GlobalSearchCtx);
  if (!ctx) throw new Error('useGlobalSearch must be used inside <GlobalSearchProvider>');
  return ctx;
}

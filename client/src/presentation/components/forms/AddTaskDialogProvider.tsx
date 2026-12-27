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
import { useLocation, useNavigate } from 'react-router-dom';

const LazyAddTaskDialog = lazy(() =>
  import('./AddTaskDialog').then((m) => ({ default: m.AddTaskDialog })),
);

type AddTaskDialogContextValue = {
  open: () => void;
  // Окно с текстом новой задачи заранее (например, присланным через «Поделиться»).
  openWith: (initialText: string) => void;
};

const AddTaskDialogCtx = createContext<AddTaskDialogContextValue | null>(null);

// Leaf listener for ?share= so route changes never re-render AddTaskDialogProvider or its subtree.
function ShareTargetListener({ onShare }: { onShare: (text: string) => void }): null {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shared = params.get('share');
    if (shared === null) return;
    params.delete('share');
    const search = params.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash },
      { replace: true },
    );
    if (shared.trim()) onShare(shared);
  }, [location.search, location.pathname, location.hash, navigate, onShare]);
  return null;
}

/**
 * Монтируется один раз на уровне приложения. Хранит единственный экземпляр диалога
 * быстрого добавления задачи. Любой компонент вызывает `open()` через `useAddTaskDialog()`.
 *
 * «Поделиться → ProjectsFlow» (share_target в manifest.webmanifest): система открывает
 * `/share?title&text&url`, маршрут переводит на `/?share=…`, а здесь окно открывается с этим
 * текстом и параметр убирается из адреса (повторное открытие страницы не плодит окна).
 */
export function AddTaskDialogProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [initialText, setInitialText] = useState<string | null>(null);

  const open = useCallback(() => {
    setInitialText(null);
    setMounted(true);
    setIsOpen(true);
  }, []);

  const openWith = useCallback((text: string) => {
    setInitialText(text);
    setMounted(true);
    setIsOpen(true);
  }, []);

  const handleOpenChange = useCallback((next: boolean) => {
    setIsOpen(next);
    if (!next) setInitialText(null);
  }, []);

  const value = useMemo<AddTaskDialogContextValue>(() => ({ open, openWith }), [open, openWith]);

  return (
    <AddTaskDialogCtx.Provider value={value}>
      <ShareTargetListener onShare={openWith} />
      {children}
      {mounted && (
        <Suspense fallback={null}>
          <LazyAddTaskDialog
            open={isOpen}
            initialDescription={initialText}
            onOpenChange={handleOpenChange}
          />
        </Suspense>
      )}
    </AddTaskDialogCtx.Provider>
  );
}

export function useAddTaskDialog(): AddTaskDialogContextValue {
  const c = useContext(AddTaskDialogCtx);
  if (!c) {
    throw new Error('useAddTaskDialog must be used inside <AddTaskDialogProvider>');
  }
  return c;
}

import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

const LazyNewProjectDialog = lazy(() =>
  import('./NewProjectDialog').then((m) => ({ default: m.NewProjectDialog })),
);

type NewProjectDialogContextValue = {
  open: () => void;
};

const NewProjectDialogCtx = createContext<NewProjectDialogContextValue | null>(null);

/**
 * Монтируется один раз на уровне приложения. Хранит единственный экземпляр
 * диалога создания проекта. Любой компонент в дереве может вызвать `open()`
 * через `useNewProjectDialog()`.
 */
export function NewProjectDialogProvider({
  children,
}: {
  children: ReactNode;
}): React.ReactElement {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => {
    setMounted(true);
    setIsOpen(true);
  }, []);

  const value = useMemo<NewProjectDialogContextValue>(() => ({ open }), [open]);

  return (
    <NewProjectDialogCtx.Provider value={value}>
      {children}
      {mounted && (
        <Suspense fallback={null}>
          <LazyNewProjectDialog open={isOpen} onOpenChange={setIsOpen} />
        </Suspense>
      )}
    </NewProjectDialogCtx.Provider>
  );
}

export function useNewProjectDialog(): NewProjectDialogContextValue {
  const c = useContext(NewProjectDialogCtx);
  if (!c) {
    throw new Error(
      'useNewProjectDialog must be used inside <NewProjectDialogProvider>',
    );
  }
  return c;
}

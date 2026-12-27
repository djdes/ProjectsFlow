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

const LazyUsageDialog = lazy(() =>
  import('./UsageDialog').then((m) => ({ default: m.UsageDialog })),
);

type UsageDialogContextValue = {
  open: () => void;
};

const UsageDialogCtx = createContext<UsageDialogContextValue | null>(null);

// Один экземпляр окна «Использование» на приложение; открывается из аккаунт-меню/баннера/профиля.
export function UsageDialogProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => {
    setMounted(true);
    setIsOpen(true);
  }, []);

  const value = useMemo<UsageDialogContextValue>(() => ({ open }), [open]);

  return (
    <UsageDialogCtx.Provider value={value}>
      {children}
      {mounted && (
        <Suspense fallback={null}>
          <LazyUsageDialog open={isOpen} onOpenChange={setIsOpen} />
        </Suspense>
      )}
    </UsageDialogCtx.Provider>
  );
}

export function useUsageDialog(): UsageDialogContextValue {
  const c = useContext(UsageDialogCtx);
  if (!c) throw new Error('useUsageDialog must be used inside <UsageDialogProvider>');
  return c;
}

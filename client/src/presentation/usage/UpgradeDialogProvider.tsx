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

const LazyUpgradeDialog = lazy(() =>
  import('./UpgradeDialog').then((m) => ({ default: m.UpgradeDialog })),
);

type UpgradeDialogContextValue = {
  open: () => void;
};

const UpgradeDialogCtx = createContext<UpgradeDialogContextValue | null>(null);

// Один экземпляр таблицы тарифов на приложение; любой компонент зовёт open() через хук.
export function UpgradeDialogProvider({ children }: { children: ReactNode }): React.ReactElement {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const open = useCallback(() => {
    setMounted(true);
    setIsOpen(true);
  }, []);

  const value = useMemo<UpgradeDialogContextValue>(() => ({ open }), [open]);

  return (
    <UpgradeDialogCtx.Provider value={value}>
      {children}
      {mounted && (
        <Suspense fallback={null}>
          <LazyUpgradeDialog open={isOpen} onOpenChange={setIsOpen} />
        </Suspense>
      )}
    </UpgradeDialogCtx.Provider>
  );
}

export function useUpgradeDialog(): UpgradeDialogContextValue {
  const c = useContext(UpgradeDialogCtx);
  if (!c) throw new Error('useUpgradeDialog must be used inside <UpgradeDialogProvider>');
  return c;
}

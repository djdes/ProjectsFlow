import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Замена нативного window.confirm: промис-возвращающий confirm из `useConfirm()`.
// Промис резолвится true только по кнопке подтверждения; Escape, «Отмена», клик мимо
// окна и крестик резолвят false. Диалог один на приложение (см. ConfirmProvider в main.tsx).

export interface ConfirmOptions {
  title?: string;
  // Текст вопроса — тот самый, что раньше передавался в window.confirm.
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // Необратимые действия: красная кнопка подтверждения, фокус на «Отмена».
  destructive?: boolean;
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = React.createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [request, setRequest] = React.useState<ConfirmOptions | null>(null);
  const resolverRef = React.useRef<((ok: boolean) => void) | null>(null);

  const settle = React.useCallback((ok: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setRequest(null);
    resolve?.(ok);
  }, []);

  const confirm = React.useCallback<ConfirmFn>((options) => {
    // Новый запрос вытесняет неотвеченный: его промис завершается отказом.
    resolverRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setRequest(options);
    });
  }, []);

  // Размонтирование провайдера не должно оставлять промис висеть навсегда.
  React.useEffect(() => () => resolverRef.current?.(false), []);

  const destructive = request?.destructive ?? false;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog open={request !== null} onOpenChange={(open) => { if (!open) settle(false); }}>
        {request && (
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>{request.title ?? 'Подтвердите действие'}</DialogTitle>
              <DialogDescription>{request.description}</DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 pbs-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => settle(false)}
                autoFocus={destructive}
              >
                {request.cancelLabel ?? 'Отмена'}
              </Button>
              <Button
                type="button"
                variant={destructive ? 'destructive' : 'default'}
                onClick={() => settle(true)}
                autoFocus={!destructive}
              >
                {request.confirmLabel ?? 'Подтвердить'}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const confirm = React.useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider');
  return confirm;
}

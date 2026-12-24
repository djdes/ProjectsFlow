import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { HumanCheck } from '@/domain/security/HumanCheck';
import { useContainer } from '@/infrastructure/di/container';
import { useAuth } from '@/presentation/auth/AuthProvider';

// Blocks the app until the account owner enters the code the server sent. Opened by the
// 'pf:human-check' event of the HTTP client.
export function HumanCheckDialog(): React.ReactElement | null {
  const { humanCheckRepository } = useContainer();
  const { status, logout } = useAuth();
  const [check, setCheck] = useState<HumanCheck | null>(null);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = useRef(false);

  const send = useCallback(
    async (again: boolean): Promise<void> => {
      try {
        const result = await humanCheckRepository.sendCode();
        if (result.kind === 'already_sent') {
          if (again) setMessage('Код уже отправлен. Повторить можно через минуту.');
          return;
        }
        // Nothing to confirm any more (the server let the session through).
        if (!result.check) window.location.reload();
        else {
          setCheck(result.check);
          if (again) setMessage('Отправили новый код.');
        }
      } catch {
        setMessage('Не удалось отправить код. Попробуйте ещё раз.');
      }
    },
    [humanCheckRepository],
  );

  useEffect(() => {
    const onCheck = (event: Event): void => {
      // Every blocked request fires it; one window, one code.
      if (open.current) return;
      open.current = true;
      const detail = (event as CustomEvent<HumanCheck>).detail;
      setCheck({ channel: detail.channel, hint: detail.hint });
      setCode('');
      setMessage(null);
      void send(false);
    };
    window.addEventListener('pf:human-check', onCheck);
    return () => window.removeEventListener('pf:human-check', onCheck);
  }, [send]);

  const close = (): void => {
    open.current = false;
    setCheck(null);
  };

  const confirm = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (code.length !== 6 || busy) return;
    setBusy(true);
    try {
      const result = await humanCheckRepository.verifyCode(code);
      if (result.ok) window.location.reload();
      else setMessage(result.message);
    } catch {
      setMessage('Не удалось проверить код. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  };

  if (!check || status !== 'authenticated') return null;

  return (
    <Dialog open>
      <DialogContent
        hideClose
        mobileSheet={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        overlayClassName="z-[130] bg-background/80"
        // Near the top on phones, so the keyboard does not cover the field.
        className="z-[130] sm:max-w-sm max-sm:inset-x-3 max-sm:inset-bs-[max(1rem,env(safe-area-inset-top))] max-sm:inset-be-auto max-sm:w-auto max-sm:rounded-2xl"
      >
        <DialogHeader>
          <DialogTitle>Подтвердите, что это вы</DialogTitle>
          <DialogDescription>Мы заметили необычную активность и отправили код на {check.hint}.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(event) => void confirm(event)}>
          <Input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Код подтверждения"
            placeholder="6 цифр"
            value={code}
            aria-invalid={message ? message.startsWith('Неверный') : undefined}
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
              setMessage(null);
            }}
            className="h-11 text-center text-title tracking-[0.4em] placeholder:tracking-normal"
          />
          <p role="status" aria-live="polite" className="min-h-5 text-ui text-muted-foreground">
            {message}
          </p>
          <Button type="submit" loading={busy} disabled={code.length !== 6}>
            Подтвердить
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => void send(true)}>
              Отправить ещё раз
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                close();
                void logout();
              }}
            >
              Выйти
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

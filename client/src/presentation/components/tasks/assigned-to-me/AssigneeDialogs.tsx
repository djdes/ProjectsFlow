import { useRef, useState } from 'react';
import { CalendarClock, CalendarDays, CalendarRange, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { UserAvatarHover } from '@/presentation/components/user/UserAvatarHover';
import { endOfMonthYmd, endOfWeekYmd, startOfDay, ymd } from '../assignedGrouping';

// Всплывашка выбора срока при дропе в «Будущее»: неделя / до конца месяца / конкретный день.
// Отмена (закрытие) — ничего не меняем, карточка остаётся где была. От задачи ей ничего не
// нужно (только open/onPick).
// «18 нояб.» — срок в тосте «Отложено до …».
export function formatShortDate(ymdValue: string): string {
  const [y, m, d] = ymdValue.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function FutureDeadlineDialog({
  open,
  onClose,
  onPick,
  title = 'Срок на будущее',
  withTomorrow = false,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (deadline: string) => void;
  title?: string;
  // «Отложить» свайпом: первым вариантом — завтра.
  withTomorrow?: boolean;
}): React.ReactElement {
  const dateRef = useRef<HTMLInputElement>(null);
  const now = new Date();
  const openNativePicker = (): void => {
    const inp = dateRef.current;
    if (!inp) return;
    if (typeof inp.showPicker === 'function') {
      try {
        inp.showPicker();
      } catch {
        inp.focus();
      }
    } else {
      inp.focus();
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xs gap-3 p-5">
        <DialogHeader>
          <DialogTitle className="text-base">{title}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          {withTomorrow && (
            <Button
              variant="outline"
              className="justify-start gap-2"
              onClick={() => onPick(ymd(startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))))}
            >
              <CalendarClock className="size-4" />
              Завтра
            </Button>
          )}
          <Button
            variant="outline"
            className="justify-start gap-2"
            onClick={() => onPick(endOfWeekYmd(now))}
          >
            <CalendarClock className="size-4" />
            До конца недели
          </Button>
          <Button
            variant="outline"
            className="justify-start gap-2"
            onClick={() => onPick(endOfMonthYmd(now))}
          >
            <CalendarRange className="size-4" />
            До конца месяца
          </Button>
          <Button variant="outline" className="justify-start gap-2" onClick={openNativePicker}>
            <CalendarDays className="size-4" />
            Выбрать день…
          </Button>
          <input
            ref={dateRef}
            type="date"
            // Минимум — завтра: колонка «Будущее» = дедлайн строго позже сегодня.
            min={ymd(startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)))}
            onChange={(e) => e.target.value && onPick(e.target.value)}
            className="sr-only"
            tabIndex={-1}
            aria-label="Выбрать день срока"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Один участник в диалоге смены ответственного: подпись-роль + аватар с hover-карточкой (наведи —
// увидишь человека) + имя. highlight — получатель (primary-ринг, имя жирнее).
function AssigneePerson({
  name,
  avatarUrl,
  label,
  highlight = false,
}: {
  name: string;
  avatarUrl?: string | null;
  label: string;
  highlight?: boolean;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
      <span className="text-2xs font-medium text-muted-foreground/70">
        {label}
      </span>
      <UserAvatarHover
        displayName={name}
        avatarUrl={avatarUrl}
        subtitle="участник пространства"
        triggerClassName={cn(
          'size-11 text-sm',
          highlight && 'ring-2 ring-primary/50 ring-offset-2 ring-offset-background',
        )}
      />
      <span
        className={cn(
          'max-w-[8rem] truncate text-xs',
          highlight ? 'font-medium text-foreground' : 'text-muted-foreground',
        )}
      >
        {name}
      </span>
    </div>
  );
}

// Подтверждение смены ответственного дропом на кубик участника. Единый диалог
// Название задачи + переход «текущий → новый ответственный» с аватарами
// (from=null — новое назначение, показываем только ответственного). Кнопки блокируются на время запроса.
export function AssigneeConfirmDialog({
  open,
  taskTitle,
  from,
  to,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  taskTitle: string;
  from: { name: string; avatarUrl?: string | null } | null;
  to: { name: string; avatarUrl?: string | null };
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}): React.ReactElement {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-w-sm gap-4 p-5">
        <DialogHeader>
          <DialogTitle className="text-base">Сменить ответственного?</DialogTitle>
        </DialogHeader>
        <p className="line-clamp-2 text-sm text-muted-foreground">{taskTitle || 'Задача'}</p>
        {/* «Сейчас у» → «Кому» с аватарами: наведи на аву — карточка человека. Свежее
            назначение (from=null) — только получатель. */}
        <div className="flex items-center justify-center gap-2 rounded-lg bg-muted/70 px-2 py-3">
          {from ? (
            <>
              <AssigneePerson name={from.name} avatarUrl={from.avatarUrl} label="Сейчас" />
              <ArrowRight className="size-4 shrink-0 self-center text-muted-foreground/50" />
              <AssigneePerson name={to.name} avatarUrl={to.avatarUrl} label="Новый" highlight />
            </>
          ) : (
            <AssigneePerson name={to.name} avatarUrl={to.avatarUrl} label="Ответственный" highlight />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            Отмена
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            Назначить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

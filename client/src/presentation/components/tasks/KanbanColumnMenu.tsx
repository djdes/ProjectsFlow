import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, EyeOff, ListChecks, MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { KanbanColor, KanbanColumnStatus } from '@/domain/kanban/KanbanSettings';
import type { ColumnTypeFilter } from '@/domain/task/taskTypeMeta';
import { cn } from '@/lib/utils';
import { KanbanColorPicker } from './KanbanColorPicker';

type Props = {
  status: KanbanColumnStatus;
  // Текущий резолвнутый цвет колонки (для подсветки активного свотча).
  currentColor: KanbanColor;
  // Текущий резолвнутый заголовок (дефолтный или переименованный).
  currentLabel: string;
  onColor: (color: KanbanColor) => void;
  onLabel: (label: string) => void;
  onHide: () => void;
  // Включить режим мультивыделения карточек ЭТОЙ колонки (Telegram-стиль).
  onSelect: () => void;
  // Удаление доступно только у кастомных колонок (db/154); undefined = встроенная.
  onDelete?: (() => void) | undefined;
  // Фильтр колонки по типу задачи. undefined — секция «Показывать» не рендерится
  // (колонка, для которой фильтр не поддержан).
  typeFilter?: ColumnTypeFilter | undefined;
  onTypeFilter?: ((mode: ColumnTypeFilter) => void) | undefined;
};

// Меню колонки (троеточие, как в Notion): переименование, выбор цвета, скрытие.
// Переименование меняет ТОЛЬКО подпись — внутренний status-ключ и логика не трогаются.
export function KanbanColumnMenu({
  status,
  currentColor,
  currentLabel,
  onColor,
  onLabel,
  onHide,
  onSelect,
  onDelete,
  typeFilter,
  onTypeFilter,
}: Props): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [labelDraft, setLabelDraft] = useState(currentLabel);
  const inputRef = useRef<HTMLInputElement>(null);

  // При открытии меню засеваем поле текущим заголовком и фокусируем его.
  useEffect(() => {
    if (open) {
      setLabelDraft(currentLabel);
      // Контент Radix монтируется при open=true; фокус после кадра, чтобы поле уже было в DOM.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, currentLabel]);

  const commitLabel = (): void => {
    const next = labelDraft.trim();
    if (next !== currentLabel) onLabel(next);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    // Глушим typeahead Radix-меню; Enter — сохранить+закрыть, Esc — отменить+закрыть.
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitLabel();
      setOpen(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setLabelDraft(currentLabel);
      setOpen(false);
    }
  };

  const confirm = useConfirm();
  const handleHide = async (): Promise<void> => {
    // todo-колонка показывает in_progress/awaiting_clarification — предупреждаем.
    if (status === 'todo') {
      // Меню закрываем до диалога: иначе модальное меню держит фокус поверх подтверждения.
      setOpen(false);
      const ok = await confirm({
        description:
          'В колонке «ВОРКЕР» отображаются задачи в работе и на уточнении. ' +
          'Если скрыть её, эти задачи пропадут с доски (вернутся при показе колонки). Скрыть?',
        confirmLabel: 'Скрыть',
      });
      if (!ok) return;
    }
    onHide();
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-6" aria-label="Настройки колонки">
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <div className="px-2 py-1.5">
          <input
            ref={inputRef}
            onKeyDown={handleKeyDown}
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onBlur={commitLabel}
            placeholder="Название колонки"
            maxLength={40}
            className="w-full rounded-md border bg-background px-2 py-1 text-sm focus:border-foreground/30 focus:outline-none"
          />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Цвет
        </DropdownMenuLabel>
        <div className="px-2 pbe-1.5 pbs-1">
          <KanbanColorPicker value={currentColor} onChange={onColor} />
        </div>
        {onTypeFilter && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              Показывать
            </DropdownMenuLabel>
            {(
              [
                { mode: 'all', label: 'Всё' },
                { mode: 'bug', label: 'Только баги' },
                { mode: 'feature', label: 'Только фичи' },
              ] as const
            ).map((option) => (
              <DropdownMenuItem
                key={option.mode}
                onClick={() => {
                  setOpen(false);
                  onTypeFilter(option.mode);
                }}
                className={cn('gap-2', (typeFilter ?? 'all') === option.mode && 'font-medium')}
              >
                <Check
                  className={cn(
                    'size-3.5',
                    (typeFilter ?? 'all') === option.mode ? 'opacity-100' : 'opacity-0',
                  )}
                />
                {option.label}
              </DropdownMenuItem>
            ))}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            setOpen(false);
            onSelect();
          }}
        >
          <ListChecks className="size-4" />
          Выделить
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleHide}
          className="text-destructive focus:text-destructive"
        >
          <EyeOff className="size-4" />
          Скрыть колонку
        </DropdownMenuItem>
        {onDelete && (
          <DropdownMenuItem
            onClick={async () => {
              // Колонка исчезает у всей команды, а её задачи переезжают — подтверждаем.
              setOpen(false);
              const ok = await confirm({
                description: `Удалить колонку «${currentLabel}»? Её задачи переедут в «Черновики».`,
                confirmLabel: 'Удалить',
                destructive: true,
              });
              if (!ok) return;
              onDelete();
            }}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="size-4" />
            Удалить колонку
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

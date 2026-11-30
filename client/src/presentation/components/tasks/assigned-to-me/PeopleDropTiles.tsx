import { useId } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/presentation/components/user/UserAvatar';
import { UserAvatarHover } from '@/presentation/components/user/UserAvatarHover';
import { userLabel } from '@/domain/user/userLabel';
import { workloadLabel, type PersonWorkload } from '../peopleWorkload';
import type { SharedMember } from '@/application/project/ProjectRepository';
import { SCOPE_CHIP_ON_CLASS } from './AssigneeTabs';

// Плитка-цель на время перетаскивания: крупная, с именем, под курсором — действие.
const DROP_TILE_CLASS =
  'flex shrink-0 items-center gap-1.5 rounded-lg border py-1 pe-2.5 ps-1 text-xs transition-[background-color,border-color,box-shadow] duration-200 motion-safe:transition-[background-color,border-color,box-shadow,transform]';
const dropTileTone = (isOver: boolean): string =>
  isOver
    ? 'scale-105 border-primary bg-primary-soft ring-2 ring-inset ring-primary'
    : 'border-dashed border-primary/50 bg-primary-soft';

// Участник пространства = drop-цель смены ответственного и чип ленты «кто» (дизайн C4).
// В покое — чип: на десктопе аватар с именем, на телефоне (compact) — один аватар, а имя
// раскрывается у выбранного: так в строке рядом с «Мои / Все» помещается вся небольшая
// команда. Фиолетовая точка — у человека есть сданная работа. Во время drag'а чип
// раскрывается в плитку с именем — большую цель, в которую легко попасть (задача 3a36e7e8);
// под курсором подпись меняется на «Назначить».
// filterActive/onToggleFilter — клик переключает состояние, за которое отвечает вызывающий:
// у руководителя пространства это открытая доска входящих сотрудника, у остальных на
// вкладке «Все» — single-фильтр «кому» (спека 2026-07-13).
export function UserCube({
  member,
  workload,
  shortLabel,
  compact = false,
  dragging,
  hasApproval = false,
  filterActive = false,
  onToggleFilter,
  hint,
}: {
  member: SharedMember;
  // All tasks the person is still responsible for completing.
  workload?: PersonWorkload;
  // Короткое имя для чипа (shortUserLabels); полное остаётся в aria-label и подсказке.
  shortLabel: string;
  // Телефон: без имени, пока человек не выбран.
  compact?: boolean;
  dragging: boolean;
  hasApproval?: boolean;
  filterActive?: boolean;
  onToggleFilter?: () => void;
  // Что даёт клик — уходит в карточку аватара рядом с «перетащите, чтобы назначить».
  hint?: string;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: `user-${member.id}`, data: { type: 'user', member } });
  const name = userLabel(member);
  const load = workloadLabel(workload);
  // Имя кнопки — только человек (по нему его находят и скринридер, и тесты); загрузка —
  // описанием (aria-describedby) и в подсказке.
  const label = name;
  const loadId = useId();
  const tooltip = `${name} · ${load}`;
  const total = workload?.total ?? 0;
  const loadTone = 'bg-primary-soft text-primary-ink';
  // Счётчик поверх угла аватара: в тёмной теме --primary-soft полупрозрачный (14%), и угол
  // аватара просвечивал сквозь кружок — цифра стояла на оранжевом. Подложка непрозрачная
  // (цвет фона под кольцом), мягкий синий — слоем сверху.
  const loadOverAvatarTone = (base: 'background' | 'folder'): string =>
    cn(
      base === 'folder' ? 'bg-folder ring-folder' : 'bg-background ring-background',
      'bg-[image:linear-gradient(var(--primary-soft),var(--primary-soft))] text-primary-ink',
    );
  if (dragging) {
    return (
      <div ref={setNodeRef} className={cn(DROP_TILE_CLASS, dropTileTone(isOver))}>
        <UserAvatar displayName={member.displayName} avatarUrl={member.avatarUrl} className="size-6 text-2xs" />
        <span className="max-w-[8rem] truncate font-medium">{isOver ? 'Назначить' : name}</span>
        {!isOver && (
          <span aria-hidden className={cn('grid h-4 min-w-4 place-items-center rounded-full px-1 text-2xs font-semibold leading-none tabular-nums', loadTone)}>
            {total}
          </span>
        )}
      </div>
    );
  }
  // Клик-фильтр доступен только когда проп передан (см. место рендера).
  const clickable = !!onToggleFilter;
  const interactiveProps = clickable
    ? {
        role: 'button' as const,
        tabIndex: 0,
        'aria-pressed': filterActive,
        onClick: onToggleFilter,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onToggleFilter?.();
        },
      }
    : {};
  if (compact) {
    // Телефон: аватар 44px (как чипы «Мои / Все»), имя — под ним, как в ленте историй.
    // Одни инициалы не читались: кто есть кто, было видно только по наведению, которого на
    // телефоне нет. Выбранный — обводка вокруг аватара и имя основным цветом.
    return (
      <div
        ref={setNodeRef}
        {...interactiveProps}
        aria-label={label}
        aria-describedby={loadId}
        title={tooltip}
        data-pf-who-person
        // Вкладка-папка (как «Мои / Все»): выбранный человек — залитая вкладка, перетекающая
        // в серую панель его задач, а не обводка вокруг аватара.
        data-active={filterActive || undefined}
        className={cn(
          'pf-folder-tab flex w-[3.75rem] shrink-0 flex-col items-center gap-1',
          clickable &&
            'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        )}
      >
        <span
          data-pf-who-avatar
          className="relative grid size-11 place-items-center rounded-[28%]"
        >
          <UserAvatar displayName={name} avatarUrl={member.avatarUrl} className="size-11 text-ui" />
          {hasApproval && (
            <span aria-hidden className={cn('absolute -end-0.5 -inset-be-0.5 size-3 rounded-full bg-approval ring-2', filterActive ? 'ring-folder' : 'ring-background')} />
          )}
          <span
            aria-hidden
            data-pf-who-load
            className={cn(
              'absolute -end-1.5 -inset-bs-1.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full px-1 text-2xs font-semibold leading-none tabular-nums ring-2',
              loadOverAvatarTone(filterActive ? 'folder' : 'background'),
            )}
          >
            {total}
          </span>
        </span>
        <span
          data-pf-who-name
          className={cn(
            'max-w-full truncate text-2xs leading-tight',
            filterActive ? 'font-semibold text-foreground' : 'text-muted-foreground',
          )}
        >
          {shortLabel}
        </span>
        <span id={loadId} className="sr-only">{load}</span>
      </div>
    );
  }
  const named = !compact || filterActive;
  return (
    <div
      ref={setNodeRef}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-pressed={clickable ? filterActive : undefined}
      aria-label={label}
      aria-describedby={loadId}
      title={tooltip}
      onClick={clickable ? onToggleFilter : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              onToggleFilter?.();
            }
          : undefined
      }
      className={cn(
        'inline-flex h-11 shrink-0 items-center rounded-lg border text-ui transition-colors md:h-7 md:text-meta',
        named ? 'gap-1.5 pe-3 ps-1 md:gap-1.5 md:pe-2 md:ps-[3px]' : 'w-11 justify-center',
        filterActive
          ? SCOPE_CHIP_ON_CLASS
          : cn(
              'font-medium text-muted-foreground',
              // Телефон: в покое рамки нет — ряд аватаров и так читается как лента.
              compact ? 'border-transparent' : 'border-border',
              clickable && 'hover:bg-hover hover:text-foreground active:bg-active',
            ),
        clickable &&
          'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
      )}
    >
      <span className="relative inline-flex shrink-0">
        <UserAvatarHover
          displayName={name}
          avatarUrl={member.avatarUrl}
          subtitle={`участник пространства. Перетащите сюда задачу, чтобы назначить${
            hint ? `. ${hint}` : ''
          }`}
          triggerClassName={cn('size-9 text-2xs md:size-5 md:text-[9px]', clickable && 'cursor-pointer')}
        />
        {hasApproval && (
          <span
            aria-hidden
            className={cn(
              'absolute -end-0.5 -inset-be-0.5 size-2.5 rounded-full bg-approval ring-2 md:size-2 md:ring-[1.5px]',
              filterActive ? 'ring-foreground' : 'ring-background',
            )}
          />
        )}
      </span>
      {named && <span className="max-w-[7rem] truncate">{shortLabel}</span>}
      <span
        aria-hidden
        data-pf-who-load
        className={cn(
          'grid h-4 min-w-4 shrink-0 place-items-center rounded-full px-1 text-2xs font-semibold leading-none tabular-nums',
          named ? loadTone : cn('absolute -end-1 -inset-bs-1', loadOverAvatarTone('background')),
        )}
      >
        {total}
      </span>
      <span id={loadId} className="sr-only">{load}</span>
    </div>
  );
}

// Своя плитка = drop-цель «забрать себе» — первая в ряду людей, только на время
// перетаскивания: «Себе», под курсором — «Забрать себе». Дроп сюда идёт по тому же
// type:'user' с member.id === user.id (см. handleDragEnd).
export function SelfDropTile({
  user,
}: {
  user: { id: string; displayName: string; email: string; avatarUrl?: string | null };
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({
    id: `user-${user.id}`,
    data: {
      type: 'user',
      member: { id: user.id, displayName: userLabel(user), email: user.email, avatarUrl: user.avatarUrl ?? null },
    },
  });
  return (
    <div ref={setNodeRef} className={cn(DROP_TILE_CLASS, dropTileTone(isOver))}>
      <UserAvatar displayName={user.displayName} avatarUrl={user.avatarUrl} className="size-6 text-2xs" />
      <span className="whitespace-nowrap font-medium">{isOver ? 'Забрать себе' : 'Себе'}</span>
    </div>
  );
}

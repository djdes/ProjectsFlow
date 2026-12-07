import { CalendarDays, Check } from 'lucide-react';
import { formatExactDateTime } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatRelativeTime } from '@/presentation/components/ai/relativeTime';
import { KindChip, type FeedKind } from './feedKind';

// Строка ленты (дизайн C4) — общая для событий проекта и уведомлений. Строка 1 — ЧТО это
// (метка вида: «Новая задача», «Упоминание»…), где (проект) и когда; строка 2 — о чём (задача,
// проект), в одну линию с обрезкой; строка 3 — кто и что сделал, не длиннее двух линий.
// Полный текст — в подсказке. Ниже — только то, что резать нельзя: детали изменения из
// уведомления и кнопки «Принять».
export function FeedRow({
  avatar,
  kind,
  context,
  unread = false,
  onMarkRead,
  subject,
  subjectTitle,
  meta,
  metaTitle,
  createdAt,
  badge,
  aside,
  children,
  className,
  onClick,
}: {
  avatar: React.ReactNode;
  kind: FeedKind;
  // Где это случилось: проект, пространство.
  context?: string;
  unread?: boolean;
  // Отметить прочитанным, не открывая: точка непрочитанного становится кнопкой.
  onMarkRead?: () => void;
  subject: React.ReactNode;
  subjectTitle?: string;
  meta?: React.ReactNode;
  metaTitle?: string;
  createdAt: Date;
  // Метка справа от названия («уточнение»).
  badge?: React.ReactNode;
  // Действие справа от времени (часы «История версий»).
  aside?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  onClick?: () => void;
}): React.ReactElement {
  return (
    <TooltipProvider delayDuration={550} skipDelayDuration={120}>
      {/* eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- вся строка — мышиная цель; действия внутри — вложенные кнопки */}
      <li onClick={onClick} className={cn('group flex gap-2.5 rounded-md px-2 py-1.5 transition-colors', className)}>
        <span className="shrink-0">{avatar}</span>
        <div className="min-w-0 flex-1">
          {/* Узкая лента (сайдбар 270px): длинная метка («На утверждение») съедала место, и
              проект сжимался до одного символа «(». Теперь у проекта есть минимум ширины, а без
              места он переносится на вторую строку вместе со временем. */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <KindChip kind={kind} />
            {/* Проект, время и точка — один блок: переносятся вместе, время не уезжает одно. Без
                проекта минимум не нужен — время остаётся в строке с меткой. */}
            <span className={cn('flex flex-1 basis-0 items-center gap-1.5', context && 'min-w-[8.5rem]')}>
              {context ? (
                <span title={context} className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
                  {context}
                </span>
              ) : (
                <span className="flex-1" />
              )}
              {/* Короткое время («5 мин»); наведение — точная дата до секунды (Notion-style). */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <time
                    dateTime={createdAt.toISOString()}
                    className="shrink-0 text-2xs tabular-nums text-muted-foreground hover:text-foreground"
                  >
                    {formatRelativeTime(createdAt.getTime())}
                  </time>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end" className="flex items-center gap-1.5 border-border shadow-lg">
                  <CalendarDays className="size-3.5 text-muted-foreground" />
                  {formatExactDateTime(createdAt)}
                </TooltipContent>
              </Tooltip>
              {/* Непрочитанное — точка в конце строки, а не поверх аватара. С onMarkRead точка —
                  кнопка: наведение показывает галочку, клик гасит уведомление без перехода. */}
              {unread &&
                (onMarkRead ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onMarkRead();
                    }}
                    aria-label="Отметить прочитанным"
                    title="Отметить прочитанным"
                    className="group/read -me-1 grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-hover hover:text-foreground focus-visible:bg-hover max-sm:size-8"
                  >
                    <span className="size-2 rounded-full bg-primary group-hover/read:hidden group-focus-visible/read:hidden" />
                    <Check className="hidden size-3.5 group-hover/read:block group-focus-visible/read:block" />
                  </button>
                ) : (
                  <span className="size-2 shrink-0 rounded-full bg-primary" role="img" aria-label="Не прочитано" />
                ))}
              {aside}
            </span>
          </div>
          <div className="mbs-0.5 flex min-w-0 items-center gap-1.5">
            <p
              title={subjectTitle}
              className={cn(
                'min-w-0 flex-1 select-text truncate text-ui leading-5 text-foreground',
                unread ? 'font-semibold' : 'font-medium',
              )}
            >
              {subject}
            </p>
            {badge}
          </div>
          {/* Строка «кто · что» в узкой боковой панели может не влезть («назначил(а) вас
              ответственным») — разрешаем вторую строку, а не режем смысл посередине. */}
          {meta && (
            <p
              title={metaTitle}
              className="line-clamp-2 select-text break-words text-meta leading-[1.125rem] text-muted-foreground"
            >
              {meta}
            </p>
          )}
          {children}
        </div>
      </li>
    </TooltipProvider>
  );
}

// Аватар строки ленты: тот же скруглённый квадрат, что везде в приложении, 24px — буквы
// инициалов не упираются в края.
export const FEED_AVATAR_CLASS = 'size-6 text-2xs';

import * as React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import { AppWindow, Check, ChevronDown, ChevronsLeftRight, ChevronsRight, ChevronsRightLeft, ChevronUp, ExternalLink, Maximize2, Minimize2, PanelRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { PeekMode } from './drawerStorage';
import type { TaskDrawerState } from './types';

export function createDrawerHeaderControls({
  state,
  asPage,
  isDesktop,
  navigate,
  handleClose,
  asPageWide,
  toggleAsPageWide,
  peekMode,
  setPeekMode,
  topZoneHover,
  onPrev,
  onNext,
}: {
  state: TaskDrawerState | null;
  asPage: boolean;
  isDesktop: boolean;
  navigate: NavigateFunction;
  handleClose: () => void;
  asPageWide: boolean;
  toggleAsPageWide: () => void;
  peekMode: PeekMode;
  setPeekMode: (next: PeekMode) => void;
  topZoneHover: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  // Закрытие шторки — двойная стрелка вправо (как «свернуть» у левой панели): окно
  // «уезжает» обратно за правый край. Стоит слева в шапке, крестика справа больше нет.
  // На телефоне окно — нижний лист, «уехать вправо» ему некуда: там обычный крестик.
  const renderCloseButton = (): React.ReactElement => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="group/x size-7 shrink-0 text-muted-foreground hover:text-foreground sm:size-7"
      onClick={handleClose}
      aria-label="Закрыть"
      title="Закрыть"
    >
      {isDesktop || asPage ? (
        <ChevronsRight className="size-3.5 motion-safe:transition-transform duration-200 group-hover/x:translate-x-0.5" />
      ) : (
        <X className="size-4" />
      )}
    </Button>
  );

  // Кнопка «развернуть/свернуть окно» — рядом с кнопкой закрытия. В обычном окне-оверлее
  // открывает задачу ОТДЕЛЬНОЙ СТРАНИЦЕЙ (/projects/:id/tasks/:taskId). На самой странице
  // НЕ исчезает (по просьбе): сворачивает обратно в окно-оверлей внутри проекта
  // (/projects/:id?task=:taskId) — задача не закрывается, просто открывается окном, как было.
  const renderMaximizeButton = (): React.ReactElement | null => {
    const pageTask = state?.mode === 'edit' ? state.task : null;
    if (!pageTask || !isDesktop) return null;
    if (asPage) {
      return (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 text-muted-foreground hover:text-foreground sm:size-7"
          onClick={() => navigate(`/projects/${pageTask.projectId}?task=${pageTask.id}`)}
          aria-label="Открыть окном в проекте"
          title="Открыть окном в проекте"
        >
          <Minimize2 className="size-3.5" />
        </Button>
      );
    }
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 text-muted-foreground hover:text-foreground sm:size-7"
        onClick={() => navigate(`/projects/${pageTask.projectId}/tasks/${pageTask.id}`)}
        aria-label="Развернуть на весь экран"
        title="Развернуть на весь экран"
      >
        <Maximize2 className="size-3.5" />
      </Button>
    );
  };

  // Переключатель ширины колонки на странице задачи (asPage): по центру ↔ во всю ширину.
  // Режим запоминается (localStorage), следующая открытая страница задачи стартует так же.
  const renderPageWidthToggle = (): React.ReactElement | null => {
    if (!asPage || !isDesktop) return null;
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 text-muted-foreground hover:text-foreground sm:size-7"
        onClick={toggleAsPageWide}
        aria-label={asPageWide ? 'Колонка по центру' : 'Во всю ширину'}
        title={asPageWide ? 'Колонка по центру' : 'Во всю ширину'}
      >
        {asPageWide ? (
          <ChevronsRightLeft className="size-3.5" />
        ) : (
          <ChevronsLeftRight className="size-3.5" />
        )}
      </Button>
    );
  };

  // Переключатель peek-режима окна (Notion «Open in»): сбоку / по центру / отдельная
  // страница / новая вкладка. Первые два — layout-режимы (запоминаются), последние два —
  // одноразовая навигация. Только desktop-оверлей (в asPage/мобиле не показываем).
  const renderPeekSwitcher = (): React.ReactElement | null => {
    const swTask = state?.mode === 'edit' ? state.task : null;
    if (!swTask || asPage || !isDesktop) return null;
    const taskUrl = `/projects/${swTask.projectId}/tasks/${swTask.id}`;
    const CurrentIcon = peekMode === 'center' ? AppWindow : PanelRight;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground hover:text-foreground sm:size-7"
            aria-label="Режим окна"
            title="Режим окна"
          >
            <CurrentIcon className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[210px]">
          <DropdownMenuItem onSelect={() => setPeekMode('right')}>
            <PanelRight className="text-muted-foreground" />
            <span className="flex-1">Сбоку</span>
            {peekMode === 'right' && <Check className="size-4 text-foreground" />}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPeekMode('center')}>
            <AppWindow className="text-muted-foreground" />
            <span className="flex-1">По центру</span>
            {peekMode === 'center' && <Check className="size-4 text-foreground" />}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => navigate(taskUrl)}>
            <Maximize2 className="text-muted-foreground" />
            <span className="flex-1">Отдельной страницей</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              try {
                window.open(taskUrl, '_blank', 'noopener');
              } catch {
                /* окно недоступно */
              }
            }}
          >
            <ExternalLink className="text-muted-foreground" />
            <span className="flex-1">Открыть в новой вкладке</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  // Hover-контролы в ТОПБАРЕ (Notion-style): при наведении на верхнюю панель после кнопок
  // закрыть/развернуть проявляются | линия | переключатель peek | линия | пред/след.
  // Пред/след всегда видны (серые/неактивные, если нет соседа по колонке). Пока открыт
  // dropdown peek-режима — кластер не гаснет. Только desktop-оверлей.
  const renderTopHoverControls = (): React.ReactElement | null => {
    if (asPage || !isDesktop) return null;
    return (
      <div
        className={cn(
          'flex items-center gap-1 transition-opacity duration-150 focus-within:opacity-100 has-[[data-state=open]]:opacity-100',
          topZoneHover ? 'opacity-100' : 'opacity-0',
        )}
      >
        <span className="h-4 w-px shrink-0 bg-border" aria-hidden />
        {renderPeekSwitcher()}
        <span className="h-4 w-px shrink-0 bg-border" aria-hidden />
        <div className="flex items-center">
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground disabled:opacity-30"
            disabled={!onPrev}
            onClick={onPrev}
            aria-label="Предыдущая задача"
            title="Предыдущая задача (задача выше)"
          >
            <ChevronUp className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground disabled:opacity-30"
            disabled={!onNext}
            onClick={onNext}
            aria-label="Следующая задача"
            title="Следующая задача (задача ниже)"
          >
            <ChevronDown className="size-4" />
          </Button>
        </div>
      </div>
    );
  };
  return { renderCloseButton, renderMaximizeButton, renderPageWidthToggle, renderTopHoverControls };
}


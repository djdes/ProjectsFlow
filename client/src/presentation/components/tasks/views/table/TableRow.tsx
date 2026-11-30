import { TaskTitleEditor } from '../../TaskTitleEditor';
import { TaskTitleText } from '../../TaskTitleText';
import { useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { ChevronDown, FileText, GripVertical, Loader2, PanelRight, Plus } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { cn } from '@/lib/utils';
import type { Task, TaskPriority, TaskStatus } from '@/domain/task/Task';
import { TASK_PRIORITIES } from '@/domain/task/Task';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { VISIBLE_KANBAN_STATUSES } from '@/domain/kanban/KanbanSettings';
import { PropertyValueCell, type UseTaskPropertiesResult } from '../customProperties';
import { ProjectIconView } from '@/presentation/components/project/projectIconView';
import { STATUS_LABEL } from '../../statusLabels';
import { AssigneeTaskButton } from '../../AssigneeTaskButton';
import { TaskCreatedValue } from '../../TaskCreatedValue';
import { splitTitleBody } from '@/lib/taskTitleBody';
import {
  PRIORITY_PILL,
  STATUS_DOT,
  STATUS_PILL,
  taskMenuEntries,
  isUntitledTask,
  taskTitle,
  type ViewColumn,
} from '../viewShared';
import { ContextEntries, DropdownEntries, type MenuEntry } from '../menuEntries';
import { DeadlineCell } from './DeadlineCell';
import { CREATED_FMT } from './tableShared';

export function TableRow({
  task,
  gridStyle,
  orderedKeys,
  depth = 0,
  hasChildren = false,
  expanded = false,
  onToggleExpand,
  wrapTitle,
  dndEnabled,
  canEdit,
  recentlyMoved,
  rowColor,
  frozenTitle,
  editing,
  editPending,
  editError,
  editValue,
  onEditValue,
  onStartEdit,
  onCommitEdit,
  onCommitEnter,
  onCancelEdit,
  selected,
  anySelected,
  bulkEntries,
  rowIdx,
  onCellDown,
  onCellEnter,
  rangeClassFor,
  selectionActive,
  onContextMenuOpenChange,
  preserveContextMenuSelection,
  consumeContextMenuDismissClick,
  onToggleSelected,
  onOpen,
  onCreateBelow,
  onAddSub,
  onSaveTemplate,
  onStatus,
  onPriority,
  onDeadline,
  onStartDate,
  onDuplicate,
  onDelete,
  currentUserId,
  projectId,
  onChanged,
  customProps,
}: {
  task: Task;
  gridStyle: React.CSSProperties;
  // Порядок колонок (стандартные + `p:<id>`) — единый с шапкой (drag-reorder).
  orderedKeys: readonly string[];
  depth?: number;
  hasChildren?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  wrapTitle: boolean;
  dndEnabled: boolean;
  canEdit: boolean;
  recentlyMoved: boolean;
  rowColor: string | null;
  frozenTitle: boolean;
  editing: boolean;
  editPending: boolean;
  editError: string | null;
  editValue: string;
  onEditValue: (v: string) => void;
  onStartEdit: () => void;
  onCommitEdit: () => void;
  // Enter — Excel-коммит: выделение переходит на клетку ниже.
  onCommitEnter: () => void;
  onCancelEdit: () => void;
  selected: boolean;
  anySelected: boolean;
  // ПКМ по строке из мульти-выбора: bulk-меню над всеми выбранными (Notion).
  bulkEntries?: MenuEntry[];
  rowIdx: number;
  onCellDown: (row: number, col: string, rightButton?: boolean) => void;
  onCellEnter: (row: number, col: string) => void;
  rangeClassFor: (row: number, col: string) => string | null;
  selectionActive: boolean;
  onContextMenuOpenChange: (open: boolean) => void;
  preserveContextMenuSelection: () => boolean;
  consumeContextMenuDismissClick: () => boolean;
  onToggleSelected: (shift: boolean) => void;
  onOpen: () => void;
  onCreateBelow: (above: boolean) => void;
  onAddSub: () => void;
  onSaveTemplate: () => void;
  onStatus: (s: TaskStatus) => void;
  onPriority: (p: TaskPriority | null) => void;
  onDeadline: (d: string | null) => void;
  onStartDate: (d: string | null) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  currentUserId: string | null;
  projectId: string;
  onChanged: () => void;
  customProps: UseTaskPropertiesResult;
}): React.ReactElement {
  // Дроп-зона (вставка ПЕРЕД этой строкой — синяя линия сверху) + драг за «⋮⋮».
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: task.id, disabled: !dndEnabled });
  const {
    attributes: dragAttrs,
    listeners: dragListeners,
    setNodeRef: dragRef,
    isDragging,
  } = useDraggable({ id: task.id, disabled: !dndEnabled });
  const [gripMenuOpen, setGripMenuOpen] = useState(false);
  // Ячейка помечена data-cell: mousedown ловится capture'ом на строке (см. ниже) —
  // выделение стартует с ЛЮБОГО места ячейки, включая кнопки-значения (Notion/Excel);
  // зажатая кнопка + движение по ячейкам растягивает диапазон.
  const cellProps = (
    col: ViewColumn,
  ): {
    className: string;
    role: 'gridcell';
    'aria-colindex': number;
    'data-cell': string;
    tabIndex: number;
    onMouseEnter: () => void;
  } => ({
    // Без внутренних отступов: значение-кнопка занимает ВСЮ клетку, hover
    // подсвечивает её от края до края (Notion).
    className: cn('relative flex min-h-9 border-be border-s', rangeClassFor(rowIdx, col)),
    role: 'gridcell',
    'aria-colindex': orderedKeys.indexOf(col) + 3,
    'data-cell': col,
    tabIndex: -1,
    onMouseEnter: () => onCellEnter(rowIdx, col),
  });

  const cellFor = (col: ViewColumn): React.ReactElement => {
    switch (col) {
      case 'status':
        return (
          <div key={col} {...cellProps('status')}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={!canEdit}
                  aria-label={`Изменить статус задачи «${taskTitle(task)}». Сейчас: ${STATUS_LABEL[task.status]}`}
                  className="flex h-full min-h-9 w-full items-center gap-1 px-2 text-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
                >
                  {/* Значение статуса — цветная пилюля (Notion select pill). */}
                  <span
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5',
                      STATUS_PILL[task.status],
                    )}
                  >
                    <span className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[task.status])} />
                    <span className="truncate">{STATUS_LABEL[task.status]}</span>
                  </span>
                  <ChevronDown className="size-3 shrink-0 opacity-0 group-hover:opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-[10rem]">
                {VISIBLE_KANBAN_STATUSES.map((s) => (
                  <DropdownMenuItem key={s} className="gap-2" onClick={() => onStatus(s)}>
                    <span className={cn('size-2 rounded-full', STATUS_DOT[s])} />
                    {STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      case 'priority':
        return (
          <div key={col} {...cellProps('priority')}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={!canEdit}
                  aria-label={`Изменить приоритет задачи «${taskTitle(task)}»`}
                  className="flex h-full min-h-9 w-full items-center gap-1.5 px-2 text-sm transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent"
                >
                  {task.priority !== null && task.priority !== undefined ? (
                    <span
                      className={cn(
                        'inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5',
                        PRIORITY_PILL[task.priority],
                      )}
                    >
                      <span
                        className={cn('size-2 shrink-0 rounded-full', PRIORITY_META[task.priority].dotColor)}
                      />
                      <span className="truncate">{PRIORITY_META[task.priority].label}</span>
                    </span>
                  ) : // Пустое значение — чистая ячейка (Notion): значение появляется по клику.
                  null}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-[10rem]">
                {TASK_PRIORITIES.map((p) => (
                  <DropdownMenuItem key={p} className="gap-2" onClick={() => onPriority(p)}>
                    <span className={cn('size-2 rounded-full', PRIORITY_META[p].dotColor)} />
                    {PRIORITY_META[p].label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-muted-foreground" onClick={() => onPriority(null)}>
                  Без приоритета
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      case 'deadline':
        return (
          <div key={col} {...cellProps('deadline')}>
            <DeadlineCell task={task} onDeadline={onDeadline} readOnly={!canEdit} />
          </div>
        );
      case 'assignee':
        return (
          <div key={col} {...cellProps('assignee')}>
            <AssigneeTaskButton
              task={task}
              onChanged={onChanged}
              projectId={projectId}
              disabled={!currentUserId || !canEdit}
              className="h-full min-h-9 w-full justify-start rounded-none px-2 text-sm hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset"
            />
          </div>
        );
      case 'created':
        // Только чтение: создатель относится к метаданным создания, а не к назначению.
        return (
          <div key={col} {...cellProps('created')}>
            <TaskCreatedValue
              task={task}
              dateLabel={CREATED_FMT.format(task.createdAt)}
              className="min-h-9 w-full px-2"
            />
          </div>
        );
    }
  };

  const menuEntries: MenuEntry[] = canEdit
    ? taskMenuEntries(task, projectId, {
        onOpen,
        onStatus,
        onPriority,
        onDeadline,
        onStartDate,
        onDuplicate,
        onDelete,
        onAddSub,
        onSaveTemplate,
      })
    : [{ kind: 'item', label: 'Открыть', icon: PanelRight, onSelect: onOpen }];

  return (
    <ContextMenu onOpenChange={onContextMenuOpenChange}>
      <ContextMenuTrigger asChild>
        <div
          ref={dropRef}
          data-pf-task-id={task.id}
          role="row"
          aria-rowindex={rowIdx + 2}
          aria-selected={selected}
          aria-label={`Задача: ${taskTitle(task)}`}
          style={gridStyle}
          // Capture: якорь Excel-выделения ставится с любого места ячейки (включая
          // кнопки-значения — Notion выделяет ячейку и при открытии её редактора).
          // ПКМ тоже участвует: внутрь диапазона — выбор его строк, мимо — одной.
          onMouseDownCapture={(e) => {
            if (e.button !== 0 && e.button !== 2) return;
            if (e.button === 0 && preserveContextMenuSelection()) return;
            const cellEl = (e.target as HTMLElement).closest('[data-cell]');
            const key = cellEl?.getAttribute('data-cell');
            if (key) onCellDown(rowIdx, key as 'title' | ViewColumn, e.button === 2);
          }}
          // Пока ничего не выбрано, первый pointerdown начинает диапазон и не открывает
          // Radix-редактор. Если диапазон/строки уже выбраны, событие проходит в ячейку:
          // mousedown снимает выбор, а этот же клик сразу открывает редактор. Первый клик
          // вне открытого context menu только закрывает меню и поглощается целиком.
          onPointerDownCapture={(e) => {
            if (e.button !== 0) return;
            if (preserveContextMenuSelection()) {
              e.stopPropagation();
              return;
            }
            const cellEl = (e.target as HTMLElement).closest('[data-cell]');
            const key = cellEl?.getAttribute('data-cell');
            if (!key || key === 'title' || key === 'created') return;
            if (selectionActive) return;
            e.stopPropagation();
          }}
          onClickCapture={(e) => {
            if (!consumeContextMenuDismissClick()) return;
            e.preventDefault();
            e.stopPropagation();
          }}
          className={cn(
            // Границы — на ячейках (см. cellProps/title): зона контролов слева чистая.
            'group relative grid min-h-9 transition-colors hover:bg-hover focus-within:bg-accent/30 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/50',
            // Условный цвет (Notion Conditional color) — до selected/moved подсветок.
            rowColor,
            selected && 'bg-selection',
            isDragging && 'opacity-40',
            // Синяя линия сверху — сюда вставится перетаскиваемая строка (Notion).
            isOver && 'shadow-[inset_0_2px_0_0_oklch(var(--primary))]',
            // Только что перемещена — синее выделение до клика в стороне (как на канбане).
            recentlyMoved && 'bg-primary/5 ring-2 ring-inset ring-primary/60',
          )}
        >
      {/* Gutter строки (Notion): «+»/«⋮⋮»/чекбокс. Sticky — только при закреплённом
          «Названии»; иначе едет вместе с таблицей. Фон — на ячейке ВСЕГДА (иначе
          уезжающий текст просвечивает), прозрачность до hover — только на контролах. */}
      <div
        role="gridcell"
        aria-colindex={1}
        className={cn('bg-background', frozenTitle && 'sticky start-0 z-20')}
      >
      <div
        className={cn(
          'flex h-full items-center justify-end gap-0 pe-1 transition-opacity duration-100',
          selected || anySelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
        )}
      >
        {canEdit && (
          <button
            type="button"
            aria-label="Добавить задачу ниже (Alt — выше)"
            title="Добавить задачу ниже (Alt — выше)"
            onClick={(e) => onCreateBelow(e.altKey)}
            className="grid size-5 place-items-center rounded text-muted-foreground/70 transition-colors hover:bg-hover hover:text-foreground max-sm:hidden"
          >
            <Plus className="size-3.5" />
          </button>
        )}
        <DropdownMenu open={gripMenuOpen} onOpenChange={setGripMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              ref={dragRef}
              {...dragAttrs}
              {...dragListeners}
              aria-label="Меню задачи (drag — перенос)"
              title="Меню задачи (drag — перенос)"
              onPointerDown={(e) => {
                // Гасим pointerdown-открытие Radix (иначе drag открывал бы меню);
                // dnd-kit слушает свой pointerdown из listeners выше.
                dragListeners?.onPointerDown?.(e);
                e.preventDefault();
              }}
              onClick={(e) => {
                if (e.defaultPrevented) return; // click после drag
                setGripMenuOpen(true);
              }}
              className="grid size-7 cursor-grab place-items-center rounded text-muted-foreground/70 transition-colors hover:bg-hover hover:text-foreground active:cursor-grabbing sm:size-5"
            >
              <GripVertical className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-[12rem]">
            <DropdownEntries entries={menuEntries} />
          </DropdownMenuContent>
        </DropdownMenu>
        <label className="grid size-7 place-items-center sm:size-4">
          <input
            type="checkbox"
            checked={selected}
            disabled={!canEdit}
            onChange={() => undefined}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelected(e.shiftKey);
            }}
            aria-label="Выбрать задачу"
            className={cn(
              'size-3.5 cursor-pointer accent-primary',
              !canEdit && 'invisible',
            )}
          />
        </label>
      </div>
      </div>

      {/* Название: иконка + заголовок; клик по тексту — inline-правка (Notion: клик по
          ячейке редактирует, открытие — кнопкой «ОТКРЫТЬ»). Отступ и стрелка — дерево
          подзадач (Notion sub-items). */}
      <div
        role="gridcell"
        aria-colindex={2}
        data-cell="title"
        tabIndex={-1}
        className={cn(
          'relative flex min-h-9 min-w-0 items-center gap-2 border-be px-2 py-1',
          // Freeze: липнет ПОСЛЕ sticky-gutter'а контролов (3.5rem).
          frozenTitle && 'sticky start-[var(--pf-table-gutter)] z-10 border-e bg-background',
          rangeClassFor(rowIdx, 'title'),
          // Редактирование: синяя рамка на ВСЮ клетку (Notion), не мини-инпут.
          editing && 'z-10 bg-background ring-2 ring-inset ring-primary/70',
        )}
        style={depth > 0 ? { paddingLeft: 16 + depth * 20 } : undefined}
        onMouseEnter={() => onCellEnter(rowIdx, 'title')}
      >
        {/* Редактирование (Notion): ТОЛЬКО текстовое поле — без иконки, стрелки
            подзадач и кнопки «Открыть». */}
        {editing ? (
          <TaskTitleEditor value={editValue} onChange={onEditValue}
            onCommit={() => { if (!editPending) onCommitEdit(); }} onEnter={onCommitEnter} onCancel={onCancelEdit}
            disabled={editPending} errorId={editError ? `table-title-error-${task.id}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-sm font-medium"
          />
        ) : (
          <>
            {hasChildren ? (
              <button
                type="button"
                aria-label={expanded ? 'Свернуть подзадачи' : 'Развернуть подзадачи'}
                title={expanded ? 'Свернуть подзадачи' : 'Развернуть подзадачи'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleExpand?.();
                }}
                className="grid size-7 shrink-0 place-items-center rounded text-muted-foreground/70 transition-colors hover:bg-hover hover:text-foreground sm:size-4"
              >
                <ChevronDown
                  className={cn('size-3.5 motion-safe:transition-transform', !expanded && '-rotate-90')}
                />
              </button>
            ) : (
              depth > 0 && <span className="size-4 shrink-0" aria-hidden />
            )}
            {task.icon ? (
              <span className="grid size-4 shrink-0 place-items-center overflow-hidden">
                <ProjectIconView icon={task.icon} pixelSize={15} className="text-sm" />
              </span>
            ) : (
              <FileText className="size-4 shrink-0 text-muted-foreground/60" />
            )}
            <button
              type="button"
              onClick={onStartEdit}
              className={cn(
                'flex min-w-0 self-stretch items-center rounded-sm text-start text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                wrapTitle ? 'whitespace-normal break-words' : 'truncate',
                // Notion: безымянная страница — серый плейсхолдер.
                isUntitledTask(task) && 'font-normal text-muted-foreground/60',
              )}
            >
              <TaskTitleText title={splitTitleBody(task.description ?? '').title || 'Без названия'} inline className={wrapTitle ? 'break-words' : 'truncate'} />
            </button>
            <button
              type="button"
              onClick={onOpen}
              aria-label={`Открыть задачу «${taskTitle(task)}»`}
              className="invisible ms-auto inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md bg-raised px-2.5 text-2xs font-semibold text-muted-foreground opacity-0 shadow-card transition-[background-color,color,opacity] hover:bg-hover hover:text-foreground focus:visible focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 [@media(hover:none)]:visible [@media(hover:none)]:min-h-11 [@media(hover:none)]:opacity-100"
            >
              <PanelRight className="size-3" />
              Открыть
            </button>
          </>
        )}
        {editing && editPending && (
          <Loader2 className="size-4 shrink-0 motion-safe:animate-spin text-muted-foreground motion-reduce:animate-none" aria-label="Сохранение" />
        )}
        {editing && editError && (
          <span id={`table-title-error-${task.id}`} className="sr-only">
            {editError}
          </span>
        )}
      </div>

      {/* Ячейки в едином порядке orderedKeys — совпадает с шапкой (drag-reorder). */}
      {orderedKeys.map((k) => {
        const prop = customProps.properties.find((p) => `p:${p.id}` === k);
        if (prop) {
          return (
            <PropertyValueCell
              key={k}
              property={prop}
              ariaColIndex={orderedKeys.indexOf(k) + 3}
              value={customProps.valueFor(task.id, prop.id)}
              onChange={(v) => customProps.setValue(task.id, prop.id, v)}
              onAddOption={(label) => customProps.addOption(prop, label)}
              members={customProps.members}
              dataCell={k}
              onCellMouseEnter={() => onCellEnter(rowIdx, k)}
              rangeClass={rangeClassFor(rowIdx, k)}
              readOnly={!canEdit}
            />
          );
        }
        return cellFor(k as ViewColumn);
      })}
      <div
        role="gridcell"
        aria-colindex={orderedKeys.length + 3}
        className="border-be border-s"
        aria-label=""
      />
        </div>
      </ContextMenuTrigger>
      {/* Правый клик по строке — контекстное меню задачи (Notion-style); по строке
          из мульти-выбора — bulk-меню над всеми выбранными.
          onCloseAutoFocus preventDefault: возврат фокуса крал бы фокус у inline-инпутов
          (вставка подзадачи/переименование), открытых из пункта меню. */}
      <ContextMenuContent
        className="min-w-[12rem]"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <ContextEntries entries={bulkEntries ?? menuEntries} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

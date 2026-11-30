import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Link as LinkIcon,
  ListFilter,
  Paintbrush,
  Rows3,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BOARD_VIEW_LAYOUT_TYPES,
  BOARD_VIEW_TYPE_LABELS,
  type BoardView,
  type BoardViewType,
} from '@/domain/project/BoardView';
import {
  VIEW_COLUMN_LABELS,
  VIEW_GROUPING_LABELS,
  VIEW_SORT_LABELS,
  groupingLabel,
  sortKeyLabel,
  type StandardGrouping,
  type ViewColorRule,
  type ViewColumn,
  type ViewFilters,
  type ViewGrouping,
  type ViewLayoutState,
  type ViewSort,
  type ViewSortKey,
} from '../viewShared';
import {
  PROPERTY_TYPE_ICONS,
  PropertyVisibilityPanel,
  useTaskProperties,
} from '../customProperties';
import { VIEW_TYPE_ICONS } from './boardShared';
import { ColorRulesEditor } from './ColorRulesEditor';
import { FilterPicker } from './FilterControls';
import { LayoutOptions, PanelCloseButton } from './SidePanel';

// Карточка «Настройки отображения» (Notion View settings): строки-пункты со значением и «›»,
// drill-down в подстраницы Вид / Свойства / Фильтр / Сортировка / Группировка / Цвет.
type SettingsPage = 'root' | 'layout' | 'props' | 'filter' | 'sort' | 'group' | 'color';

export function ViewSettingsCard({
  view,
  focusName,
  canEdit,
  onClose,
  onRename,
  onType,
  onCopyLink,
  onDuplicate,
  onDelete,
  hidden,
  onToggleColumn,
  onSetHidden,
  filters,
  onFilters,
  sort,
  onSort,
  grouping,
  onGrouping,
  colorRules,
  onColorRules,
  layout,
  onLayout,
}: {
  view: BoardView;
  focusName: boolean;
  canEdit: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onType: (t: BoardViewType) => void;
  onCopyLink: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  hidden: string[];
  onToggleColumn?: (c: string) => void;
  onSetHidden?: (keys: string[]) => void;
  filters: ViewFilters;
  onFilters: (patch: Partial<ViewFilters>) => void;
  sort: ViewSort | null;
  onSort: (s: ViewSort | null) => void;
  grouping: ViewGrouping | null;
  onGrouping: (g: ViewGrouping | null) => void;
  colorRules: ViewColorRule[];
  onColorRules: (rules: ViewColorRule[]) => void;
  layout: ViewLayoutState;
  onLayout: (patch: Partial<ViewLayoutState>) => void;
}): React.ReactElement {
  const [page, setPage] = useState<SettingsPage>('root');
  const [name, setName] = useState(view.name);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const cancelNameRef = useRef(false);
  // Кастомные свойства проекта — для страницы «Видимость свойств» (панель
  // смонтирована только когда открыта, лишних запросов нет).
  const cardProps = useTaskProperties(view.projectId);
  useEffect(() => setName(view.name), [view.id, view.name]);
  useEffect(() => {
    if (!focusName || page !== 'root') return;
    const frame = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusName, page, view.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const commitName = (): void => {
    if (cancelNameRef.current) {
      cancelNameRef.current = false;
      return;
    }
    const trimmed = name.trim();
    if (trimmed && trimmed !== view.name) onRename(trimmed);
  };
  const TypeIcon = VIEW_TYPE_ICONS[view.type];
  const filtersCount =
    (filters.statuses.length > 0 ? 1 : 0) +
    (filters.priorities.length > 0 ? 1 : 0) +
    (filters.due !== null ? 1 : 0);

  const backHeader = (title: string): React.ReactElement => (
    <button
      type="button"
      onClick={() => setPage('root')}
      className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors hover:bg-hover"
    >
      <ChevronLeft className="size-4 text-muted-foreground" />
      {title}
    </button>
  );

  return (
    <div className="flex flex-col">
      <div className="pf-panel-sticky-header sticky inset-bs-0 z-10 flex shrink-0 items-center justify-between border-be bg-popover px-3 py-2.5">
        <p className="text-sm font-semibold">Настройки отображения</p>
        <PanelCloseButton label="Закрыть" onClick={onClose} />
      </div>
      <div className="p-2">
        {page === 'root' && (
          <div className="flex flex-col gap-1">
            {/* Имя вью с иконкой типа (Notion: инпут сверху панели). */}
            <div className="flex items-center gap-1.5 px-0.5 pbe-1">
              <span className="grid size-8 shrink-0 place-items-center rounded-md border">
                <TypeIcon className="size-4 text-muted-foreground" />
              </span>
              <input
                ref={nameInputRef}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    cancelNameRef.current = true;
                    setName(view.name);
                    onClose();
                    return;
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitName();
                  }
                }}
                maxLength={64}
                disabled={!canEdit}
                aria-label="Название отображения"
                className="h-8 w-full rounded-md border bg-background px-2.5 text-sm outline-none focus:border-foreground/30"
              />
            </div>
            {canEdit && (
              <NavRow
                icon={TypeIcon}
                label="Макет"
                value={BOARD_VIEW_TYPE_LABELS[view.type]}
                onClick={() => setPage('layout')}
              />
            )}
            {onToggleColumn && (
              <NavRow
                icon={Eye}
                label="Видимость свойств"
                value={hidden.length > 0 ? `${hidden.length} скрыто` : 'Все'}
                onClick={() => setPage('props')}
              />
            )}
            <NavRow
              icon={ListFilter}
              label="Фильтр"
              value={filtersCount > 0 ? String(filtersCount) : undefined}
              onClick={() => setPage('filter')}
            />
            <NavRow
              icon={ArrowUpDown}
              label="Сортировка"
              value={sort ? sortKeyLabel(sort.key) : undefined}
              onClick={() => setPage('sort')}
            />
            {(view.type === 'table' || view.type === 'list') && (
              <NavRow
                icon={Rows3}
                label="Группировка"
                value={grouping ? groupingLabel(grouping) : 'Нет'}
                onClick={() => setPage('group')}
              />
            )}
            {(view.type === 'table' || view.type === 'list') && (
              <NavRow
                icon={Paintbrush}
                label="Условный цвет"
                value={colorRules.length > 0 ? String(colorRules.length) : undefined}
                onClick={() => setPage('color')}
              />
            )}
            <PanelRow icon={LinkIcon} label="Скопировать ссылку на отображение" onClick={onCopyLink} />
            {canEdit && (
              <>
                <div className="my-0.5 border-bs" />
                <PanelRow icon={Copy} label="Дублировать отображение" onClick={onDuplicate} />
                <PanelRow icon={Trash2} label="Удалить отображение" onClick={onDelete} destructive />
              </>
            )}
          </div>
        )}
        {page === 'layout' && (
          <div className="flex flex-col gap-1.5">
            {backHeader('Макет')}
            <div className="grid grid-cols-3 gap-1.5 px-0.5 pbe-1">
              {BOARD_VIEW_LAYOUT_TYPES.map((t) => {
                const Icon = VIEW_TYPE_ICONS[t];
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onType(t)}
                    className={cn(
                      'flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs transition-colors',
                      view.type === t
                        ? 'border-primary/50 bg-primary/5 text-foreground ring-1 ring-primary/30'
                        : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                    )}
                  >
                    <Icon className="size-5" />
                    {BOARD_VIEW_TYPE_LABELS[t]}
                  </button>
                );
              })}
            </div>
            <LayoutOptions type={view.type} layout={layout} onChange={onLayout} />
          </div>
        )}
        {page === 'props' && onToggleColumn && (
          <div className="flex flex-col gap-1">
            {backHeader('Видимость свойств')}
            {/* Notion Property visibility: поиск + глазки + Скрыть/Показать все. */}
            <PropertyVisibilityPanel
              items={[
                ...(Object.keys(VIEW_COLUMN_LABELS) as ViewColumn[]).map((c) => ({
                  key: c as string,
                  label: VIEW_COLUMN_LABELS[c],
                  icon: <span className="inline-block size-3.5" aria-hidden />,
                })),
                ...cardProps.properties.map((p) => {
                  const Icon = PROPERTY_TYPE_ICONS[p.type];
                  return { key: `p:${p.id}`, label: p.name, icon: <Icon className="size-3.5" /> };
                }),
              ]}
              hidden={hidden}
              onToggle={onToggleColumn}
              onSetHidden={onSetHidden}
            />
          </div>
        )}
        {page === 'filter' && (
          <div className="flex flex-col gap-1">
            {backHeader('Фильтр')}
            <FilterPicker filters={filters} onChange={onFilters} />
          </div>
        )}
        {page === 'group' && (view.type === 'table' || view.type === 'list') && (
          <div className="flex flex-col gap-1">
            {backHeader('Группировка')}
            <button
              type="button"
              onClick={() => onGrouping(null)}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover"
            >
              Нет
              {grouping === null && <Check className="ms-auto size-3.5" />}
            </button>
            {(Object.keys(VIEW_GROUPING_LABELS) as StandardGrouping[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => onGrouping(g)}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover"
              >
                {VIEW_GROUPING_LABELS[g]}
                {grouping === g && <Check className="ms-auto size-3.5" />}
              </button>
            ))}
          </div>
        )}
        {page === 'color' && (view.type === 'table' || view.type === 'list') && (
          <div className="flex flex-col gap-1">
            {backHeader('Условный цвет')}
            <ColorRulesEditor rules={colorRules} onChange={onColorRules} />
          </div>
        )}
        {page === 'sort' && (
          <div className="flex flex-col gap-1">
            {backHeader('Сортировка')}
            {(Object.keys(VIEW_SORT_LABELS) as ViewSortKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  onSort(
                    sort?.key === k
                      ? { key: k, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
                      : { key: k, dir: 'asc' },
                  )
                }
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover"
              >
                {VIEW_SORT_LABELS[k]}
                {sort?.key === k &&
                  (sort.dir === 'asc' ? (
                    <ArrowUp className="ms-auto size-3.5" />
                  ) : (
                    <ArrowDown className="ms-auto size-3.5" />
                  ))}
              </button>
            ))}
            {sort && (
              <>
                <div className="my-0.5 border-bs" />
                <PanelRow icon={X} label="Убрать сортировку" onClick={() => onSort(null)} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Строка-пункт панели со значением справа и шевроном «›» (Notion settings row).
function NavRow({
  icon: Icon,
  label,
  value,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-foreground/90 transition-colors hover:bg-hover"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground/80" />
      {label}
      <span className="ms-auto flex items-center gap-1 text-xs text-muted-foreground">
        {value}
        <ChevronRight className="size-3.5" />
      </span>
    </button>
  );
}

function PanelRow({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover',
        destructive ? 'text-destructive' : 'text-foreground/90',
      )}
    >
      <Icon className="size-4 shrink-0" />
      {label}
    </button>
  );
}

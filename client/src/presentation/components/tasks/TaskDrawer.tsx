import { mergedFromCaption } from '@/domain/task/mergeLabel';
import * as React from 'react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Activity, AppWindow, Bot, CalendarClock, Check, ChevronDown, ChevronsLeftRight, ChevronsRight, ChevronsRightLeft, ChevronUp, Clock, CornerDownRight, ExternalLink, FileText, Flag, FolderKanban, Loader2, Lock, Maximize2, MessageSquare, Minimize2, MoreHorizontal, PanelRight, Paperclip, Pencil, Plus, Repeat, Reply, Rocket, RotateCcw, Send, Link2, ShieldCheck, Tag, Trash2, UploadCloud, UserPlus, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { TaskPropertyKey } from '@/domain/user/UiPrefs';
import { TaskProperties, type TaskProperty } from './TaskProperties';
import { CommentAcknowledgement } from './CommentAcknowledgement';
import { TASK_CHANGED_EVENT, REALTIME_CONNECTED_EVENT } from '@/presentation/hooks/useNotificationStream';
import { TaskStatusField } from './TaskStatusField';
import { TaskProjectField } from './TaskProjectField';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { revealNewItem } from '@/lib/revealNewItem';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { type Task } from '@/domain/task/Task';
import type { TaskAttachment } from '@/domain/task/TaskAttachment';
import type { NotifyAudience, TaskComment } from '@/domain/task/TaskComment';
import type { ProjectMember } from '@/domain/project/ProjectMembership';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useApprovalFreeze } from '@/presentation/hooks/useApprovalFreeze';
import { useUnreadTasks } from '@/presentation/hooks/UnreadTasksProvider';
import { useAwaitingReply } from '@/presentation/hooks/AwaitingReplyProvider';
import { useCompletedToday } from '@/presentation/hooks/CompletedTodayProvider';
import { NotifyAudienceControl } from '@/presentation/components/tasks/NotifyAudienceControl';
import { useCommentNotifyCandidates } from '@/presentation/hooks/useCommentNotifyCandidates';
import { defaultCommentAudience } from '@/domain/task/defaultCommentAudience';
import { CommentActionsMenu } from '@/presentation/components/tasks/CommentActionsMenu';
import { useCommentGestures } from '@/presentation/hooks/useCommentGestures';
import { getInitials } from '@/presentation/layout/projectIcons';
import { CommentBody } from './CommentBody';
import { isRalphConversationComment } from './RalphQuestionControls';
import { LiveTab } from './LiveTab';
import { ClaudeIcon } from './ClaudeIcon';
import { AttachmentLightbox } from '@/presentation/components/attachments/AttachmentLightbox';
import {
  extractClipboardFiles,
  isImageFile,
} from '@/presentation/components/attachments/files';
import { paceAppend, runFilesLimited } from '@/presentation/components/attachments/pace';
import { RalphModeSelect } from './RalphMode';
import { RunModeSelect } from './RunMode';
import type { RalphMode, RunMode, TaskStatus } from '@/domain/task/Task';
import { AssigneeSelect } from './AssigneeSelect';
import { getDefaultTaskDeadline } from '@/domain/task/defaultTaskDeadline';
import { useFocusedInbox } from '@/presentation/hooks/FocusedInboxProvider';
import { AssigneeTaskButton } from './AssigneeTaskButton';
import { DeadlinePicker } from './DeadlinePicker';
import { PrioritySelect } from './PrioritySelect';
import { TaskPriorityChip } from './TaskPriorityChip';
import { TaskTypeChip } from './TaskTypeChip';
import { TaskRecurrenceChip } from './TaskRecurrenceChip';
import { SaveAsTemplateMenuItem } from './SaveAsTemplateMenuItem';
import { TaskApproverRow } from './TaskApproverRow';
import { TaskDeadlineChip } from './TaskDeadlineChip';
import { PropertyRow, PROPERTY_VALUE_CLASS } from './PropertyRow';
import { CopyTaskButton } from './CopyTaskButton';
import { ReworkTaskButton } from './ReworkTaskButton';
import { AiComposeDialog } from '@/presentation/components/ai/AiComposeDialog';
import { PlanTaskButton } from './PlanTaskButton';
import { formatTaskCreated } from '@/lib/datetime';
import type { TaskPriority } from '@/domain/task/Task';
import { TaskDrawerComposer } from './TaskDrawerComposer';
import { CommentAttachments } from './CommentAttachments';
import { appendCommentDraftFiles, commentDraftKey } from './commentDraft';
import { localPreviewAttachment } from '@/presentation/components/attachments/files';
import { CommentsEmptyState } from './CommentsEmptyState';
import { TaskBodyEditor } from './TaskBodyEditor';
import { useTaskDescriptionDraft } from './useTaskDescriptionDraft';
import { TaskHeaderMedia, type TaskMediaPatch } from './TaskHeaderMedia';
import { splitTitleBody, parseTitleHeading, stripInlineMarkdown } from '@/lib/taskTitleBody';
import { TaskDrawerAttachmentRow } from './TaskDrawerAttachmentRow';
import { CancelWorkButton } from './CancelWorkButton';
import { PinToScreenButton } from '@/presentation/components/desktop-notes/PinToScreenButton';
import { STATUS_LABEL } from './statusLabels';
import { useMediaQuery } from '@/presentation/hooks/useMediaQuery';
import { useMobileSheet } from '@/components/ui/mobile-sheet';
import { useResizableWidth } from '@/presentation/hooks/useResizableWidth';
import { useSetRightPanelWidth } from '@/presentation/layout/rightPanelContext';
import { ResizeHandleHint } from '@/presentation/components/layout/ResizeHandleHint';
import { AiImproveButton } from '@/presentation/components/ai/AiImproveButton';
import type { MentionMember, RichTextEditorHandle } from '@/presentation/components/editor/RichTextEditor';
import { useMotion } from '@/presentation/components/motion/MotionProvider';
import { ProjectPublishedBanner } from '@/presentation/components/project/ProjectPublishedBanner';
import { TaskVersionsDialog } from './TaskVersionsDialog';
import { TaskCreatedValue } from './TaskCreatedValue';
import { TaskGroupOriginBadge } from './TaskGroupOriginBadge';
import { useAfterFirstFrame } from '@/presentation/hooks/useAfterFirstFrame';

// Tiptap-редактор грузим лениво — он тяжёлый и не нужен на read-heavy экранах,
// которые не открывают drawer. Suspense-fallback держит высоту, чтобы layout не прыгал.
const RichTextEditor = lazy(() =>
  import('@/presentation/components/editor/RichTextEditor').then((m) => ({
    default: m.RichTextEditor,
  })),
);

// Маппинг участников проекта → формат редактора для @-упоминаний (literal `@displayName`).
function toMentionMembers(members: readonly ProjectMember[]): MentionMember[] {
  return members.map((m) => ({ userId: m.userId, displayName: m.user.displayName }));
}

// Контекст ответа/цитаты, выбранный в треде (для плашки в композере).
type ReplyDraft = { commentId: string; authorName: string; quotedText: string | null };

// Найти Range первого вхождения фрагмента внутри элемента (в пределах одного text-node).
function findTextRange(root: HTMLElement, needle: string): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const idx = (node.textContent ?? '').indexOf(needle);
    if (idx >= 0) {
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + needle.length);
      return range;
    }
    node = walker.nextNode();
  }
  return null;
}

// Прокрутка к комментарию + мягкая вспышка; при наличии quotedText — точечная подсветка
// найденного фрагмента (CSS Custom Highlight API, best-effort; иначе только вспышка).
function flashComment(commentId: string, quotedText?: string | null): void {
  const el = document.getElementById(`comment-${commentId}`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('pf-comment-flash');
  window.setTimeout(() => el.classList.remove('pf-comment-flash'), 2000);
  const q = (quotedText ?? '').trim();
  if (!q) return;
  const registry = (CSS as unknown as { highlights?: { set(k: string, v: unknown): void; delete(k: string): void } }).highlights;
  const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!registry || !HighlightCtor) return;
  const range = findTextRange(el, q);
  if (!range) return;
  registry.set('pf-quote', new HighlightCtor(range));
  window.setTimeout(() => registry.delete('pf-quote'), 2600);
}

type PendingFile = {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string;
};

// In-flight аплоад файла (create И edit): имя + прогресс + оценка оставшегося времени.
// Прогресс-бар рисуется ИНЛАЙН в строке «Файлы» (TaskDrawerAttachmentRow), а не плавающим.
type UploadItem = {
  readonly id: string;
  readonly name: string;
  readonly progress: number;
  // Момент старта (Date.now()) — для оценки оставшегося времени по скорости.
  readonly startedAt: number;
  // Оценка секунд до конца (null — ещё считаем, 0 — почти готово).
  readonly etaSec: number | null;
};

// Оценка секунд до конца загрузки по средней скорости (первые ~0.4с не оцениваем — шум).
function computeEtaSec(startedAt: number, loaded: number, total: number): number | null {
  const elapsed = (Date.now() - startedAt) / 1000;
  if (loaded > 0 && elapsed > 0.4 && total > loaded) {
    return Math.max(1, Math.round((elapsed / loaded) * (total - loaded)));
  }
  return total > 0 && loaded >= total ? 0 : null;
}

export type TaskDrawerState =
  | { mode: 'create'; status: Task['status'] }
  // scrollToCommentId — deep-link из письма/TG (?task=X#comment-Y): после загрузки
  // комментариев секция скроллит к нему и подсвечивает.
  | { mode: 'edit'; task: Task; scrollToCommentId?: string; commentNavigationKey?: string };

type Props = {
  state: TaskDrawerState | null;
  onClose: () => void;
  // Возвращает созданный/обновлённый task — нужен в create-режиме, чтобы зааплоадить
  // pending-аттачи после получения task.id.
  // ralphMode — режим работы Ralph, который пользователь выбрал в форме (см. RalphModeSelect).
  // Передаётся только в create-mode; в edit-mode смена режима идёт через отдельный PATCH.
  // assigneeUserId обязателен при создании; в edit-mode меняется отдельным endpoint.
  onSubmit: (input: {
    description: string;
    ralphMode?: import('@/domain/task/Task').RalphMode;
    assigneeUserId?: string;
    deadline?: string | null;
    priority?: TaskPriority | null;
  }) => Promise<Task>;
  // Колбэк когда коммиты или аттачи у задачи поменялись — board перефетчит badge'и.
  onCommitsChange?: () => void;
  // Имя проекта — рисуем в шапке диалога как контекстный заголовок. В inbox не передаём.
  projectName?: string;
  // Последние задачи в backlog/todo — нужны для расчёта beforeTaskId при move'е
  // через TaskDrawerComposer и CancelWorkButton. KanbanBoard вычисляет.
  backlogTail?: { readonly id: string } | null;
  todoTail?: { readonly id: string } | null;
  // True когда drawer открыт в контексте inbox-проекта. Включает:
  //  - AssigneeSelect в create-mode форме
  //  - AssignToProjectSelect в шапке edit-mode
  isInbox?: boolean;
  // True когда проект совместный (memberCount > 1, но НЕ inbox). Включает
  // выбор ответственного с участниками проекта.
  isShared?: boolean;
  // projectId для AI-кнопки. null = inbox/дефолтный диспетчер; UUID = диспетчер проекта.
  aiProjectId?: string | null;
  // Колбэк для смены статуса с обновлением родительского списка. Без него поле вызывает API.
  onMove?: (taskId: string, targetStatus: TaskStatus) => Promise<Task | void>;
  // Гейт редактирования содержимого (title/body/свойства/чекбоксы). false — read-only
  // просмотр (например, viewer открыл чужую пару из вкладки «Другим»); комментарии
  // этим НЕ гейтятся. Дефолт true — прежнее поведение всех существующих вызовов.
  canEdit?: boolean;
  // asPage — рендерить как отдельную страницу (не Sheet-оверлей): без модалки,
  // во всю высоту, с хлебными крошками сверху. Используется на /projects/:id/tasks/:taskId.
  asPage?: boolean;
  // Хлебные крошки для asPage-режима (строит вызывающая страница: проект → задача).
  breadcrumbs?: React.ReactNode;
  // Навигация пред/след по колонке (открыть задачу выше/ниже). undefined = кнопка неактивна.
  onPrev?: () => void;
  onNext?: () => void;
  // Подсветить тело задачи при открытии (переход из ленты активности по блоку изменения,
  // ?hl=<поле>). Значение — имя изменённого поля; на короткое время «мигаем» телом.
  highlightField?: string | null;
};

// localStorage-ключ режима ширины страницы задачи (asPage): '1' = во всю ширину.
const TASK_PAGE_WIDE_KEY = 'pf-task-page-wide';

// Режим «подглядывания» окна задачи (peek), как в Notion. Запоминается в localStorage —
// следующая открытая задача стартует в том же режиме. 'page'/'newtab' — одноразовые
// действия (навигация), в localStorage хранятся только layout-режимы 'right' | 'center'.
type PeekMode = 'right' | 'center';
const TASK_PEEK_MODE_KEY = 'pf-task-peek-mode';
function readPeekMode(): PeekMode {
  try {
    return localStorage.getItem(TASK_PEEK_MODE_KEY) === 'center' ? 'center' : 'right';
  } catch {
    return 'right';
  }
}

// Черновик формы создания задачи — переживает перезагрузку страницы (sessionStorage,
// пер-проект). Файлы (File-объекты) не сериализуются и в черновик не попадают.
type CreateDraft = {
  description: string;
  ralphMode: RalphMode;
  assigneeUserId: string | null;
  deadline: string | null;
  priority: TaskPriority | null;
};
function readCreateDraft(key: string): CreateDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<CreateDraft> & { delegateUserId?: string | null };
    if (typeof d?.description !== 'string') return null;
    return {
      description: d.description,
      ralphMode: (d.ralphMode as RalphMode) ?? 'normal',
      assigneeUserId: d.assigneeUserId ?? d.delegateUserId ?? null,
      deadline: d.deadline ?? null,
      priority: (d.priority as TaskPriority) ?? null,
    };
  } catch {
    return null;
  }
}
function writeCreateDraft(key: string, draft: CreateDraft, defaultDeadline: string): void {
  try {
    // Пустой черновик не храним — чтобы свежее «+ создать» открывалось чистым.
    const empty =
      draft.description.trim() === '' &&
      draft.deadline === defaultDeadline &&
      draft.priority === null &&
      draft.ralphMode === 'normal';
    if (empty) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    /* sessionStorage недоступен — черновик действует только на эту сессию */
  }
}
function clearCreateDraft(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

// side-peek (немодальный) закрывается кликом по ПУСТОЙ области вне окна, но НЕ по
// кликабельному элементу (кнопка/ссылка/поле/карточка канбана/DnD) — тогда клик делает
// своё действие (сменить режим, открыть другую задачу), а окно остаётся. Кликабельность
// определяем по DOM: нативные интерактивные теги + ARIA-роли + фокусируемость (dnd-kit
// вешает на карточки role="button" и tabindex, так что они попадают под правило).
const INTERACTIVE_OUTSIDE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="option"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[draggable="true"]',
  '[tabindex]:not([tabindex="-1"])',
  // Открытые Radix-порталы (меню/списки/поповеры/диалоги) — клик по ним НЕ закрывает окно
  // (иначе выбор значения в выпадающем меню приоритета/срока «мимо окна» ронял бы дровер).
  '[role="menu"]',
  '[role="listbox"]',
  '[role="dialog"]',
  '[role="tooltip"]',
  '[data-radix-popper-content-wrapper]',
].join(',');

function isInteractiveOutsideTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_OUTSIDE_SELECTOR) !== null;
}

// Обёртка содержимого дровера: в обычном режиме — Sheet-оверлей; в asPage —
// inline-страница во всю высоту с хлебными крошками и центрированной колонкой.
// Объявлена на уровне модуля (стабильный тип) — иначе пересоздание на каждый рендер
// ремонтировало бы всё поддерево (потеря фокуса/состояния редактора).
function DrawerShell({
  asPage,
  asPageWide,
  peekMode,
  breadcrumbs,
  topActions,
  open,
  onOpenChange,
  contentClassName,
  contentStyle,
  contentRef,
  dragHandlers,
  dragOverlay,
  children,
}: {
  asPage: boolean;
  // asPage: колонка во всю ширину (true) или центрированная читаемая колонка (false).
  asPageWide: boolean;
  // peek-режим окна-оверлея (не asPage): 'right' сбоку (немодально) | 'center' по центру (модально).
  peekMode: PeekMode;
  breadcrumbs: React.ReactNode;
  // asPage: кластер кнопок действий (закрыть/окном в проекте/ширина/статус/поделиться/⋯),
  // выровненный по ПРАВОМУ краю строки хлебных крошек. В окне-оверлее не используется.
  topActions?: React.ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contentClassName: string;
  contentStyle: React.CSSProperties | undefined;
  // Ref на коробку окна (Sheet) — нужен, чтобы мерить ширину окна и центрировать плашку
  // «за окном» в видимой области. В asPage не используется.
  contentRef?: React.Ref<HTMLDivElement>;
  // drag&drop вешаем на видимую коробку окна — оверлей покрывает ровно её (любой размер/скролл).
  dragHandlers: {
    onDragEnter: (e: DragEvent<HTMLElement>) => void;
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
  };
  dragOverlay: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const mobile = useMobileSheet();
  const returnFocus = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  if (asPage) {
    return (
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-background"
        {...dragHandlers}
      >
        {dragOverlay}
        {/* Задача отдельной страницей: строка крошек как у всех страниц (дизайн C4) —
            44px с линией снизу. */}
        <div className="flex h-11 shrink-0 items-center gap-2 border-be px-3 sm:px-6">
          {breadcrumbs}
          {topActions && (
            <div className="ms-auto flex shrink-0 items-center gap-0.5">{topActions}</div>
          )}
        </div>
        <div
          className={cn(
            'mx-auto grid w-full flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden',
            asPageWide ? 'max-w-none' : 'max-w-3xl',
          )}
        >
          {children}
        </div>
      </div>
    );
  }
  // center-peek — модальное окно по центру (Notion «center peek»): затемнение, клик мимо
  // закрывает. side-peek ('right') — немодально, клик мимо НЕ закрывает (тыкать весь сайт).
  const isCenter = peekMode === 'center';
  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={isCenter}>
      {/* SheetContent уже position:fixed → служит containing-block'ом для absolute-оверлея,
          поэтому dragOverlay (absolute inset-0) покрывает ровно видимую коробку окна. */}
      <SheetContent
        ref={contentRef}
        side={isCenter ? 'center' : 'right'}
        dimmed={isCenter}
        showClose={false}
        className={cn(contentClassName, 'outline-none focus:outline-none focus-visible:outline-none')}
        style={contentStyle}
        // НЕ авто-фокусим контент при открытии — иначе на reload Radix ставит фокус на
        // кнопку закрытия (синее кольцо). И НЕ возвращаем фокус на контент при закрытии:
        // при disable редактора во время отправки коммента FocusScope иначе на миг
        // фокусит контент → у левого (единственного видимого) края мелькает чёрный outline.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (mobile && returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
        }}
        // side-peek: немодально (как в Notion) — остальной сайт кликабелен. Закрываем ТОЛЬКО
        // по pointerdown в ПУСТУЮ область вне окна; клик по кликабельному (кнопка/задача/канбан/
        // открытое меню) — НЕ закрывает, действие срабатывает, окно остаётся. Уход фокуса
        // (onFocusOutside) НИКОГДА не закрывает: открытие меню приоритета/срока/⋯ переносит
        // фокус в портал меню, и без этого окно ложно закрывалось. center-peek: модально —
        // любой клик мимо закрывает (даём Radix обработать), поэтому фильтр только в side-режиме.
        onPointerDownOutside={
          isCenter || mobile
            ? undefined
            : (e) => {
                if (isInteractiveOutsideTarget(e.detail.originalEvent.target)) e.preventDefault();
              }
        }
        onFocusOutside={isCenter ? undefined : (e) => e.preventDefault()}
        {...dragHandlers}
      >
        {dragOverlay}
        {children}
      </SheetContent>
    </Sheet>
  );
}

// Chip-селектор режима Ralph в edit-mode шапки. Показывает текущий режим бейджем;
// клик раскрывает dropdown для смены — PATCH идёт сразу же (best-effort, error → toast).
function TaskRalphModeChip({
  task,
  onChanged,
  className,
  disabled = false,
}: {
  task: Task;
  // updated — ответ PATCH: окно держит его, пока родитель не пришлёт свежую задачу.
  onChanged: (updated: Task) => void;
  className?: string;
  disabled?: boolean;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const [mode, setMode] = useState<RalphMode>(task.ralphMode);
  const [saving, setSaving] = useState(false);

  // Если родитель прислал обновлённую задачу — синкаем локальное состояние.
  useEffect(() => {
    setMode(task.ralphMode);
  }, [task.ralphMode]);

  const change = async (next: RalphMode): Promise<void> => {
    if (next === mode || saving) return;
    const prev = mode;
    setMode(next); // optimistic
    setSaving(true);
    try {
      const updated = await taskRepository.update(task.projectId, task.id, { ralphMode: next });
      onChanged(updated);
    } catch (err) {
      setMode(prev);
      toast.error(`Не удалось сменить режим: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  // Notion-style значение в ряду свойств: текстовая ghost-кнопка без иконок,
  // «Выбрать режим…» для дефолта / имя режима когда выбран (единый вид с дедлайном).
  return (
    <RalphModeSelect
      value={mode}
      onChange={(v) => void change(v)}
      disabled={saving || disabled}
      variant="ghost"
      className={className}
    />
  );
}

// Режим запуска воркера (spec §5) в ряду свойств: смена — сразу PATCH, ошибка → toast.
function TaskRunModeChip({
  task,
  onChanged,
  className,
  disabled = false,
}: {
  task: Task;
  // updated — ответ PATCH: окно держит его, пока родитель не пришлёт свежую задачу.
  onChanged: (updated: Task) => void;
  className?: string;
  disabled?: boolean;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const [mode, setMode] = useState<RunMode>(task.runMode);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(task.runMode);
  }, [task.runMode]);

  const change = async (next: RunMode): Promise<void> => {
    if (next === mode || saving) return;
    const prev = mode;
    setMode(next);
    setSaving(true);
    try {
      const updated = await taskRepository.update(task.projectId, task.id, { runMode: next });
      onChanged(updated);
    } catch (err) {
      setMode(prev);
      toast.error(`Не удалось сменить режим запуска: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <RunModeSelect
      value={mode}
      onChange={(v) => void change(v)}
      disabled={saving || disabled}
      variant="ghost"
      className={className}
    />
  );
}

// Цвета статус-пилюли — смыслы статусов дизайна C4 (тона .pf-tone-* в globals.css):
// черновики серые, вручную янтарные, очередь воркера синяя (акцент), у воркера в работе —
// синий Notion, на уточнении жёлтые, на утверждении фиолетовые, готово зелёное.
const TONE_BADGE = 'bg-tone-bg text-tone-fg dark:text-tone';
const CUSTOM_STATUS_BADGE_COLOR = `pf-tone-gray ${TONE_BADGE}`;
const STATUS_BADGE_COLOR: Record<TaskStatus, string> = {
  backlog: `pf-tone-gray ${TONE_BADGE}`,
  manual: `pf-tone-manual ${TONE_BADGE}`,
  todo: `pf-tone-queue ${TONE_BADGE}`,
  in_progress: `pf-tone-blue ${TONE_BADGE}`,
  awaiting_clarification: `pf-tone-yellow ${TONE_BADGE}`,
  pending_approval: `pf-tone-approval ${TONE_BADGE}`,
  done: `pf-tone-done ${TONE_BADGE}`,
  // Кастомные колонки (db/154): цвет колонки настраивается на доске, но пилюля статуса
  // общая для всех проектов — берём нейтральный серый, чтобы не спорить с встроенными.
  custom_1: CUSTOM_STATUS_BADGE_COLOR,
  custom_2: CUSTOM_STATUS_BADGE_COLOR,
  custom_3: CUSTOM_STATUS_BADGE_COLOR,
  custom_4: CUSTOM_STATUS_BADGE_COLOR,
  custom_5: CUSTOM_STATUS_BADGE_COLOR,
};

export function TaskDrawer({
  state,
  onClose,
  onSubmit,
  onCommitsChange,
  projectName,
  backlogTail = null,
  todoTail = null,
  isInbox = false,
  aiProjectId = null,
  onMove,
  canEdit: canEditProp = true,
  asPage = false,
  breadcrumbs = null,
  onPrev,
  onNext,
  highlightField = null,
}: Props): React.ReactElement {
  const { user: currentUser } = useCurrentUser();
  const { taskRepository, recordTaskView, liveRepository } = useContainer();
  // Флеш-подсветка тела при переходе из ленты активности (?hl=<поле>): мигаем ~1.8с.
  const [flashBody, setFlashBody] = React.useState(false);
  React.useEffect(() => {
    if (!highlightField) return;
    setFlashBody(true);
    const t = window.setTimeout(() => setFlashBody(false), 1800);
    return () => window.clearTimeout(t);
  }, [highlightField]);
  const flashCls = flashBody
    ? 'rounded-lg ring-2 ring-primary/60 ring-offset-2 ring-offset-background transition-shadow duration-500'
    : 'transition-shadow duration-500';
  const navigate = useNavigate();
  // Единый hover-зоны сверху: верхние кнопки (peek/пред-след) И кнопки «Добавить иконку/обложку»
  // проявляются ВМЕСТЕ при наведении на любую из них. Небольшая задержка ухода — чтобы переход
  // между зонами (через плашку) не гасил их. См. renderTopHoverControls + TaskHeaderMedia.
  const [topZoneHover, setTopZoneHover] = useState(false);
  // Окно «История версий» этой задачи (открывается из меню ⋯). Только edit-mode.
  const [versionsOpen, setVersionsOpen] = useState(false);
  const topZoneTimer = useRef<number | undefined>(undefined);
  const enterTopZone = useCallback((): void => {
    if (topZoneTimer.current) window.clearTimeout(topZoneTimer.current);
    setTopZoneHover(true);
  }, []);
  const leaveTopZone = useCallback((): void => {
    if (topZoneTimer.current) window.clearTimeout(topZoneTimer.current);
    topZoneTimer.current = window.setTimeout(() => setTopZoneHover(false), 150);
  }, []);
  // Ширина колонки на отдельной странице задачи (asPage): по центру (читаемая колонка)
  // или во всю ширину. Запоминаем в localStorage — следующая открытая страница задачи
  // стартует в том же режиме. На обычное окно-оверлей не влияет.
  const [asPageWide, setAsPageWide] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TASK_PAGE_WIDE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleAsPageWide = useCallback((): void => {
    setAsPageWide((v) => {
      const next = !v;
      try {
        localStorage.setItem(TASK_PAGE_WIDE_KEY, next ? '1' : '0');
      } catch {
        /* localStorage недоступен — режим действует только на эту сессию */
      }
      return next;
    });
  }, []);
  // Peek-режим окна: 'right' (сбоку, немодально, ресайз) | 'center' (по центру, модально).
  // Запоминается в localStorage. 'page'/'newtab' — одноразовая навигация (не хранится).
  const [peekMode, setPeekModeState] = useState<PeekMode>(readPeekMode);
  const setPeekMode = useCallback((next: PeekMode): void => {
    setPeekModeState(next);
    try {
      localStorage.setItem(TASK_PEEK_MODE_KEY, next);
    } catch {
      /* localStorage недоступен — режим действует только на эту сессию */
    }
  }, []);
  const { animations } = useMotion();
  // Фиксируем «юзер открыл задачу» — единая точка для всех мест, где открывается drawer
  // (доска, личный верхний блок, блок «Недавнее»). Только edit-mode с реальной задачей; раз на
  // taskId. Fire-and-forget (ошибки глотаем), затем шлём 'pf:recent-changed' — блок
  // «Недавнее» в сайдбаре перефетчит без перезагрузки.
  // Поднимаем задачу в «Недавнее» ТОЛЬКО при реальной правке (а не при простом открытии):
  // раньше любой просмотр помечал задачу «только что» и кидал её наверх. Один раз на taskId.
  const recordedTaskIdRef = useRef<string | null>(null);
  const openTaskId = state?.mode === 'edit' ? state.task.id : null;
  // The window opens as a frame — header, title, properties — and its heavy parts (the
  // description editor, the discussion with LIVE, the comment composer) mount right after the
  // first frame, while it slides in (see useAfterFirstFrame).
  const frameReady = useAfterFirstFrame(openTaskId);
  // Their reads start now, with the frame's commit, not when they mount: the discussion and
  // LIVE then take ready answers (one request each, not two).
  const openProjectId = state?.mode === 'edit' ? state.task.projectId : null;
  useLayoutEffect(() => {
    if (!openTaskId || !openProjectId) return;
    taskRepository.prefetchWindow?.(openProjectId, openTaskId);
    liveRepository.prefetchSessions?.(openProjectId, openTaskId);
  }, [openTaskId, openProjectId, taskRepository, liveRepository]);
  const openTaskIdRef = useRef<string | null>(null);
  useEffect(() => {
    openTaskIdRef.current = openTaskId;
  }, [openTaskId]);
  // Открытие задачи = «прочитано». Раньше просмотр писался только при правке, и задача,
  // которую человек открыл и закрыл не тронув, оставалась подсвеченной как новая.
  const { markRead } = useUnreadTasks();
  useEffect(() => {
    if (!openTaskId) return;
    markRead(openTaskId);
    if (recordedTaskIdRef.current === openTaskId) return;
    recordedTaskIdRef.current = openTaskId;
    void recordTaskView
      .execute(openTaskId)
      .then(() => window.dispatchEvent(new CustomEvent('pf:recent-changed')))
      .catch(() => {});
  }, [openTaskId, markRead, recordTaskView]);

  const markViewedOnEdit = useCallback(() => {
    const id = openTaskIdRef.current;
    if (!id || recordedTaskIdRef.current === id) return;
    recordedTaskIdRef.current = id;
    void recordTaskView
      .execute(id)
      .then(() => window.dispatchEvent(new CustomEvent('pf:recent-changed')))
      .catch(() => {});
  }, [recordTaskView]);
  // Любая правка (описание/свойства/комменты/файлы) идёт через этот колбэк: фиксируем
  // просмотр (для «Недавнее») и уведомляем родителя обновить бейджи.
  const notifyChanged = useCallback(() => {
    markViewedOnEdit();
    onCommitsChange?.();
  }, [markViewedOnEdit, onCommitsChange]);
  // В create-mode description редактируется одним RichTextEditor на форме; в edit-mode
  // заголовок/тело живут в editDescription + TaskTitleEditor/TaskBodyEditor (см. ниже),
  // а это локальное состояние используется только в create-режиме (submit формы).
  // Ключ черновика create-формы — пер-проект (для inbox aiProjectId=null → 'inbox').
  const createDraftKey = `pf-task-create-draft:${aiProjectId ?? 'inbox'}`;
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pending-файлы при создании задачи. Берём File-объекты + Blob URL для превью,
  // после успешного create аплоадим их пачкой.
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  // Режим Ralph для create-mode (в edit-mode значение приходит из state.task).
  const [createRalphMode, setCreateRalphMode] = useState<RalphMode>('normal');
  const [createAssigneeUserId, setCreateAssigneeUserId] = useState<string | null>(
    currentUser?.id ?? null,
  );
  // Срок и приоритет для create-mode (применимо к любому проекту).
  const [defaultDeadline, setDefaultDeadline] = useState(getDefaultTaskDeadline);
  const [createDeadline, setCreateDeadline] = useState<string | null>(defaultDeadline);
  const { defaultAssigneeUserId } = useFocusedInbox();
  const [createPriority, setCreatePriority] = useState<TaskPriority | null>(null);
  // Черновик create-формы для кнопки «Восстановить»: снимок прошлого закрытия/reload + флаг
  // показа кнопки. restoreArmed — защита, чтобы только что открытая ПУСТАЯ форма не затёрла
  // сохранённый черновик (сохранение идёт на каждое изменение полей).
  const createStashRef = useRef<CreateDraft | null>(null);
  const restoreArmedRef = useRef(false);
  const [showRestore, setShowRestore] = useState(false);
  // Единый флаг перетаскивания файла из ОС на окно (create И edit). Большой оверлей
  // «Перетащите сюда файл» рендерится на уровне видимой коробки окна (см. DrawerShell),
  // поэтому покрывает ровно то, что юзер видит, при любом размере/скролле.
  const [dragActive, setDragActive] = useState(false);
  const [dragTarget, setDragTarget] = useState<'task' | 'comment' | null>(null);
  // Счётчик dragenter/dragleave (вложенные элементы шлют события) — оверлей гаснет
  // только когда курсор реально покинул окно, а не при наведении на дочерний элемент.
  const dragDepth = useRef(0);
  // Активные аплоады (edit-mode) — прогресс-бары под рядом свойств «Файлы».
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  // AbortController'ы активных загрузок по uploadId — для кнопки «отменить» (весь файл / вся пачка).
  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  // Отменить одну загрузку по id (кнопка «×» на прогресс-баре).
  const cancelUpload = (uploadId: string): void => {
    uploadControllersRef.current.get(uploadId)?.abort();
  };
  // Отменить все текущие загрузки (кнопка «Отменить все»).
  const cancelAllUploads = (): void => {
    for (const controller of uploadControllersRef.current.values()) controller.abort();
  };
  // Императивные handle'ы редакторов — для «+ Подзадача» (вставить пункт и сфокусироваться).
  const bodyEditorRef = useRef<RichTextEditorHandle>(null);
  // Задача, текст которой уже начали править в этом окне (телефон: показываем инструменты).
  const [editingTextOf, setEditingTextOf] = useState<string | null>(null);
  const createEditorRef = useRef<RichTextEditorHandle>(null);
  // Ref на скрытый file input для кнопки «Вложение» в create-mode.
  const createFileInputRef = useRef<HTMLInputElement>(null);
  // Контейнер тела create-формы — чтобы Enter в заголовке переводил фокус в тело.
  const createBodyContainerRef = useRef<HTMLDivElement>(null);
  // Ref на скрытый file input для add-affordance «+ Файл» в edit-mode (ряд свойств).
  const attachFileInputRef = useRef<HTMLInputElement>(null);
  // Ref-канал для footer-композера → TaskCommentsSection: после создания комментария
  // композер дёргает текущий handler чтобы вставить созданный коммент в список.
  const onCommentCreatedRef = useRef<((c: TaskComment) => void) | null>(null);
  const onCommentUpdatedRef = useRef<((c: TaskComment) => void) | null>(null);
  const onCommentDeletedRef = useRef<((id: string) => void) | null>(null);
  // Ref на scrollable body — нужен чтобы скроллнуть вниз при открытии (комментарии
  // сверху-вниз, новые внизу — пользователь хочет видеть свежие сразу).
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollBodyToBottom = useCallback((): void => {
    const el = bodyRef.current;
    if (!el) return;
    // requestAnimationFrame даёт layout'у отстояться после mount'а / появления коммитов.
    requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
    });
  }, []);
  // Описание задачи всегда раскрыто — без кнопки раскрытия/сворачивания (по требованию).
  // Активная вкладка тела edit-режима: «Обсуждение» (комментарии) | LIVE (лента воркера).
  // Запоминаем выбор в localStorage — иначе ре-рендер родителя (напр. сворачивание сайдбара)
  // сбрасывал бы на «Обсуждение». Не форсим reset на открытии (см. эффект сброса ниже).
  const [activeTab, setActiveTab] = useState<'discussion' | 'live'>(() => {
    try {
      return localStorage.getItem('pf-task-tab') === 'live' ? 'live' : 'discussion';
    } catch {
      return 'discussion';
    }
  });
  const requestedCommentId = state?.mode === 'edit' ? state.scrollToCommentId : undefined;
  const commentNavigationKey = state?.mode === 'edit' ? state.commentNavigationKey : undefined;
  useEffect(() => {
    if (requestedCommentId) setActiveTab('discussion');
  }, [requestedCommentId, commentNavigationKey]);
  useEffect(() => {
    try {
      localStorage.setItem('pf-task-tab', activeTab);
    } catch {
      /* localStorage недоступен */
    }
  }, [activeTab]);
  // Есть ли running LIVE-сессия (бейдж 🔴 на триггере вкладки). LiveTab сообщает через колбэк.
  const [liveRunning, setLiveRunning] = useState(false);
  // Кол-во комментариев — свёрнуто в триггер «Обсуждение · N». TaskCommentsSection сообщает.
  const [commentCount, setCommentCount] = useState(0);
  // Cache аттачей для header-row.
  const [headerAttachments, setHeaderAttachments] = useState<TaskAttachment[]>([]);

  // Re-fetch header attachments when active task changes / commits-change tick.
  useEffect(() => {
    if (state?.mode !== 'edit') {
      setHeaderAttachments([]);
      return;
    }
    let cancelled = false;
    void taskRepository
      .listAttachments(state.task.projectId, state.task.id)
      .then((list) => {
        if (!cancelled) setHeaderAttachments(list);
      })
      .catch(() => {
        /* tolerate — header-row не критичен */
      });
    return () => {
      cancelled = true;
    };
  }, [state, taskRepository]);

  const refetchHeaderAttachments = useCallback((): void => {
    if (state?.mode !== 'edit') return;
    const { projectId, id } = state.task;
    void taskRepository.listAttachments(projectId, id).then(setHeaderAttachments).catch(() => undefined);
  }, [state, taskRepository]);

  const editTaskId = state?.mode === 'edit' ? state.task.id : null;
  const { description: editDescription, saving: editSaving, onChange: handleDescriptionChange, commit: commitDescription, flush: flushDescription } = useTaskDescriptionDraft(
    state?.mode === 'edit' ? state.task : null, taskRepository, notifyChanged,
  );
  const bodyContainerRef = useRef<HTMLDivElement>(null);
  // Task 3: при скролле вниз вверху закрепляем укороченный заголовок задачи; клик по нему
  // прокручивает обратно наверх. Sentinel у заголовка + IntersectionObserver: когда заголовок
  // ушёл под шапку — показываем sticky-бар.
  const titleSentinelRef = useRef<HTMLDivElement>(null);
  const stickyBarRef = useRef<HTMLButtonElement>(null);
  const [showStickyTitle, setShowStickyTitle] = useState(false);
  // Зеркало текущего состояния для гистерезиса в compute (без переподписки слушателей).
  const showStickyRef = useRef(false);
  useEffect(() => {
    showStickyRef.current = showStickyTitle;
  }, [showStickyTitle]);
  useEffect(() => {
    if (state?.mode !== 'edit') {
      setShowStickyTitle(false);
      return;
    }
    // Прямое сравнение позиций вместо IntersectionObserver: надёжнее при смене
    // split↔narrow (скролл-контейнер — разный элемент) и при ленивой подгрузке тела.
    // Скролл-контейнер ищем заново на каждом вызове — это ближайший scrollable-предок
    // сентинела; sticky показываем, когда сентинел доехал до верха контейнера.
    const compute = (): void => {
      const el = titleSentinelRef.current;
      if (!el) return;
      let root: HTMLElement | null = el.parentElement;
      while (root) {
        const oy = getComputedStyle(root).overflowY;
        if (oy === 'auto' || oy === 'scroll') break;
        root = root.parentElement;
      }
      const topRef = root ? root.getBoundingClientRect().top : 0;
      const top = el.getBoundingClientRect().top;
      // Гистерезис: появление sticky-бара сдвигает контент вниз на свою высоту (бар —
      // первый ребёнок ленты). Без буфера это перещёлкивало бы show/hide на пороге.
      // Показываем, когда сентинел доехал до верха; скрываем только когда он ушёл ниже
      // верха больше чем на высоту бара — т.е. реально вернулись к началу задачи.
      if (showStickyRef.current) {
        const barH = stickyBarRef.current?.offsetHeight ?? 0;
        if (top > topRef + barH + 8) setShowStickyTitle(false);
      } else if (top <= topRef) {
        setShowStickyTitle(true);
      }
    };
    const raf = requestAnimationFrame(compute);
    // capture-фаза: события скролла не всплывают, ловим скролл ЛЮБОГО контейнера.
    window.addEventListener('scroll', compute, true);
    window.addEventListener('resize', compute);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', compute, true);
      window.removeEventListener('resize', compute);
    };
  }, [state?.mode, openTaskId]);
  const scrollToTaskTop = (): void => {
    // К САМОМУ верху скролл-контейнера (а не к сентинелу, который ниже шапки), чтобы
    // закрепление полностью пропало и были видны шапка + первая строка задачи.
    let root: HTMLElement | null = titleSentinelRef.current?.parentElement ?? null;
    while (root) {
      const oy = getComputedStyle(root).overflowY;
      if (oy === 'auto' || oy === 'scroll') break;
      root = root.parentElement;
    }
    root?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Сохранение/восстановление позиции скролла окна задачи — переживает перезагрузку:
  // после reload (когда окно восстановлено) возвращаемся ровно туда, где скроллили.
  // Ключ — по taskId. Чистится при явном закрытии окна (см. handleClose).
  useEffect(() => {
    if (state?.mode !== 'edit' || !editTaskId) return;
    const key = `pf-task-scroll:${editTaskId}`;
    const findRoot = (): HTMLElement | null => {
      let root: HTMLElement | null = titleSentinelRef.current?.parentElement ?? null;
      while (root) {
        const oy = getComputedStyle(root).overflowY;
        if (oy === 'auto' || oy === 'scroll') break;
        root = root.parentElement;
      }
      return root;
    };
    const onScroll = (): void => {
      const r = findRoot();
      if (r) {
        try {
          sessionStorage.setItem(key, String(Math.round(r.scrollTop)));
        } catch {
          /* ignore */
        }
      }
    };
    let saved = 0;
    try {
      saved = Number.parseInt(sessionStorage.getItem(key) ?? '0', 10) || 0;
    } catch {
      /* ignore */
    }
    let raf = 0;
    let tries = 0;
    // Тело подгружается лениво — восстанавливаем scrollTop, как только контент дорос
    // до нужной высоты (или после разумного числа кадров — fallback).
    const tryRestore = (): void => {
      const r = findRoot();
      if (r && (r.scrollHeight - r.clientHeight >= saved || tries > 40)) {
        r.scrollTop = saved;
        window.addEventListener('scroll', onScroll, true);
        return;
      }
      tries += 1;
      raf = requestAnimationFrame(tryRestore);
    };
    if (saved > 0) raf = requestAnimationFrame(tryRestore);
    else window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [state?.mode, editTaskId]);

  // autoFocus только на desktop — на мобильных клавиатура сразу перекрывает диалог.
  const isCoarsePointer =
    typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  // Ref на форму создания — Ctrl/Cmd+Enter внутри редактора сабмитит её программно.
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state) return;
    if (state.mode === 'edit') {
      setDescription(state.task.description ?? '');
      setCreateRalphMode('normal');
      setCreateAssigneeUserId(null);
      setCreateDeadline(null);
      setCreatePriority(null);
    } else {
      // create: НЕ авто-подставляем прошлый черновик — открываем ПУСТЫМ и предлагаем кнопку
      // «Восстановить» (она появляется, только если черновик остался = задачу не создали).
      const draft = readCreateDraft(createDraftKey);
      createStashRef.current = draft;
      restoreArmedRef.current = draft !== null; // защита: пустая форма не затрёт черновик
      setShowRestore(draft !== null);
      setDescription('');
      setCreateRalphMode('normal');
      setCreateAssigneeUserId(null);
      const nextDeadline = getDefaultTaskDeadline();
      setDefaultDeadline(nextDeadline);
      setCreateDeadline(nextDeadline);
      setCreatePriority(null);
    }
    setError(null);
    // activeTab НЕ сбрасываем — он запоминается (localStorage), чтобы ре-рендер
    // родителя (сворачивание сайдбара и т.п.) не выкидывал из LIVE в «Обсуждение».
    setLiveRunning(false);
    setCommentCount(0);
    setDragActive(false);
    dragDepth.current = 0;
    setUploads([]);
    // При закрытии/смене диалога чистим pending — URL.revokeObjectURL для blob'ов.
    setPendingFiles((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
  }, [state, createDraftKey]);

  useEffect(() => {
    if (state?.mode === 'create' && createAssigneeUserId === null && currentUser) {
      setCreateAssigneeUserId(defaultAssigneeUserId ?? currentUser.id);
    }
  }, [state?.mode, createAssigneeUserId, currentUser, defaultAssigneeUserId]);

  // Сохраняем черновик create-формы при каждом изменении полей — чтобы при перезагрузке
  // страницы введённое не пропало. На пустой форме черновик удаляется (см. writeCreateDraft).
  useEffect(() => {
    if (state?.mode !== 'create') return;
    // Пока показываем «Восстановить» и форму ещё не трогали — НЕ перезаписываем сохранённый
    // черновик пустыми полями. Как только пользователь начал печатать «с нуля» — снимаем
    // защиту и прячем кнопку (новый ввод становится черновиком).
    if (restoreArmedRef.current) {
      const untouched =
        description.trim() === '' &&
        createDeadline === defaultDeadline &&
        createPriority === null &&
        (createAssigneeUserId === null || createAssigneeUserId === (defaultAssigneeUserId ?? currentUser?.id ?? null)) &&
        createRalphMode === 'normal';
      if (untouched) return;
      restoreArmedRef.current = false;
      setShowRestore(false);
    }
    writeCreateDraft(createDraftKey, {
      description,
      ralphMode: createRalphMode,
      assigneeUserId: createAssigneeUserId,
      deadline: createDeadline,
      priority: createPriority,
    }, defaultDeadline);
  }, [
    state?.mode,
    description,
    createRalphMode,
    createAssigneeUserId,
    createDeadline,
    defaultDeadline,
    defaultAssigneeUserId,
    createPriority,
    createDraftKey,
    currentUser?.id,
  ]);

  // «Восстановить»: возвращаем прошлый черновик create-формы (текст, дедлайн, приоритет,
  // режим, ответственный). Файлы/inline-картинки в персистентный черновик не входят.
  const handleRestoreCreateDraft = (): void => {
    const d = createStashRef.current;
    if (!d) return;
    setDescription(d.description);
    setCreateRalphMode(d.ralphMode);
    setCreateAssigneeUserId(d.assigneeUserId ?? currentUser?.id ?? null);
    setCreateDeadline(d.deadline);
    setCreatePriority(d.priority);
    restoreArmedRef.current = false;
    setShowRestore(false);
  };

  // Закрытие окна: в create-режиме явный «крестик»/клик-вне сбрасывает черновик
  // (перезагрузка — нет: она не вызывает onClose). Затем — обычное закрытие.
  const handleClose = useCallback((): void => {
    // create: черновик НЕ стираем на закрытии — он нужен для кнопки «Восстановить» при
    // следующем открытии (чистится только на успешном создании задачи, см. handleSubmit).
    // Явное закрытие — сбрасываем сохранённый скролл, чтобы следующее открытие этой
    // задачи стартовало сверху (перезагрузка onClose не вызывает → скролл сохраняется).
    if (state?.mode === 'edit' && editTaskId) {
      try {
        sessionStorage.removeItem(`pf-task-scroll:${editTaskId}`);
      } catch {
        /* ignore */
      }
    }
    onClose();
  }, [state?.mode, editTaskId, onClose]);

  const addPendingFiles = (raw: FileList | File[]): void => {
    const valid = Array.from(raw);
    if (valid.length === 0) return;
    // Мало файлов — добавляем разом (как раньше); от порога — порциями, чтобы декод пачки
    // превью не фризил UI (см. pace.ts).
    paceAppend(valid, (chunk) => {
      const additions: PendingFile[] = chunk.map((file) => ({
        id: crypto.randomUUID(),
        file,
        // Blob URL только для картинок (для thumbnail); иначе превью не нужно.
        previewUrl: isImageFile(file.type, file.name) ? URL.createObjectURL(file) : '',
      }));
      setPendingFiles((prev) => [...prev, ...additions]);
    });
  };

  // Direct upload for edit-mode (paste, drag&drop, «+ Файл»). Каждый файл получает
  // прогресс-бар (uploads) с кнопкой «×» (отмена одного файла) + «Отменить все» на пачку.
  const uploadFilesDirectly = async (files: File[]): Promise<void> => {
    if (state?.mode !== 'edit') return;
    const { projectId, id } = state.task;
    const items = files.map((file) => ({ uploadId: crypto.randomUUID(), file }));
    const startedAt = Date.now();
    // Каждой загрузке — свой AbortController (кнопки отмены дёргают их по uploadId).
    for (const it of items) uploadControllersRef.current.set(it.uploadId, new AbortController());
    setUploads((prev) => [
      ...prev,
      ...items.map((it) => ({ id: it.uploadId, name: it.file.name, progress: 0, startedAt, etaSec: null })),
    ]);
    // Заливаем с ограничением параллелизма: мало файлов — все разом (как раньше), от порога —
    // не больше UPLOAD_CONCURRENCY одновременно, чтобы пачка не забивала аплинк (см. pace.ts).
    await runFilesLimited(items, async ({ uploadId, file }) => {
      const controller = uploadControllersRef.current.get(uploadId);
      try {
        await taskRepository.uploadAttachment(
          projectId,
          id,
          file,
          (loaded, total) => {
            setUploads((prev) =>
              prev.map((u) =>
                u.id === uploadId
                  ? {
                      ...u,
                      progress: total > 0 ? Math.round((loaded / total) * 100) : 0,
                      etaSec: computeEtaSec(u.startedAt, loaded, total),
                    }
                  : u,
              ),
            );
          },
          controller?.signal,
        );
      } catch (err) {
        // Отмена пользователем — не ошибка, тост не показываем.
        if (!controller?.signal.aborted) {
          toast.error(`Не удалось загрузить ${file.name}: ${(err as Error).message}`);
        }
      } finally {
        uploadControllersRef.current.delete(uploadId);
        setUploads((prev) => prev.filter((u) => u.id !== uploadId));
      }
    });
    notifyChanged();
    refetchHeaderAttachments();
  };

  // Инлайн-картинки (Ctrl+V скрин → блок в позицию). В edit-режиме грузим сразу в задачу и
  // возвращаем URL вложения. В create-режиме задачи ещё нет — отдаём временный blob:-URL для
  // мгновенного превью и запоминаем файл; реальная загрузка + замена blob→URL произойдёт на
  // submit (см. handleSubmit). Ключ карты — blob:-URL, он же стоит в markdown-описании.
  const inlineImagesRef = useRef<Map<string, File>>(new Map());
  const uploadImageInline = async (
    file: File,
    onProgress: (pct: number) => void,
  ): Promise<string | null> => {
    if (state?.mode === 'edit') {
      const { projectId, id } = state.task;
      try {
        const att = await taskRepository.uploadAttachment(projectId, id, file, (loaded, total) => {
          onProgress(total > 0 ? Math.round((loaded / total) * 100) : 0);
        });
        notifyChanged();
        refetchHeaderAttachments();
        return att.url;
      } catch (err) {
        toast.error(`Не удалось загрузить ${file.name}: ${(err as Error).message}`);
        return null;
      }
    }
    // create: превью через blob:-URL, реальная загрузка отложена до создания задачи.
    const blobUrl = URL.createObjectURL(file);
    inlineImagesRef.current.set(blobUrl, file);
    onProgress(100);
    return blobUrl;
  };

  // Удаление вложения (edit-mode) — кнопка «×» на чипе файла в ряду свойств.
  const deleteAttachmentDirectly = (att: TaskAttachment): void => {
    if (state?.mode !== 'edit') return;
    const { projectId, id } = state.task;
    void taskRepository
      .deleteAttachment(projectId, id, att.id)
      .then(() => {
        notifyChanged();
        refetchHeaderAttachments();
      })
      .catch((err) =>
        toast.error(`Не удалось удалить ${att.filename}: ${(err as Error).message}`),
      );
  };

  // Inline-картинку убрали из тела (backspace/delete) → удаляем и её вложение. В edit-режиме
  // картинка при вставке уже загружена как attachment (src ноды = att.url), иначе она бы
  // «оставалась в прикреплённых» после удаления из текста. Ищем по url; не нашли — no-op.
  const handleInlineImageRemoved = (src: string): void => {
    if (state?.mode !== 'edit') return;
    const att = headerAttachments.find((a) => a.url === src);
    if (att) deleteAttachmentDirectly(att);
  };

  // Картинки, вставленные ИНЛАЙН в тело (Ctrl+V), хранятся как attachments (src ноды = att.url).
  // В ряду «Файлы» их дублировать не нужно — они уже видны в тексте. Иначе фото появлялось и в
  // теле, и в списке файлов («фотки странно прикрепляются»). Прячем инлайн-картинки из ряда.
  const inlineImageSrcs = React.useMemo(() => {
    const set = new Set<string>();
    const unescape = (s: string): string =>
      s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    const re = /<img[^>]+src="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(editDescription)) !== null) set.add(unescape(m[1]));
    return set;
  }, [editDescription]);
  const filesRowAttachments = React.useMemo(
    () => headerAttachments.filter((a) => !inlineImageSrcs.has(a.url)),
    [headerAttachments, inlineImageSrcs],
  );

  // «+ подзадача» (edit-mode): вставляем пустой checklist-пункт через императивный
  // handle редактора и СРАЗУ ставим в него курсор — пользователь печатает без клика
  // мышью. onChange редактора обновит editDescription; запись — по blur/unmount-save.
  // (Бэкенда для подзадач нет — это markdown-чеклист внутри тела, TaskItem рендерит
  // его интерактивным.)
  const appendSubtask = (): void => {
    if (state?.mode !== 'edit') return;
    bodyEditorRef.current?.appendChecklistItem();
  };

  // Form-level paste handler — ловит Ctrl+V где угодно внутри формы (textarea, секция, пустое место).
  // Если в буфере есть картинки — preventDefault (textarea не вставит binary-кашу) и роутим в нужную секцию.
  // Если картинок нет — просто пускаем дефолтное поведение (текст ↦ в textarea).
  const handleFormPaste = (e: ClipboardEvent<HTMLFormElement>): void => {
    // RichTextEditor сам вставляет изображения отдельными figure-блоками. Не перехватываем
    // его событие на уровне формы — иначе тот же скрин превращается ещё и в обычный файл.
    if (e.target instanceof Element && e.target.closest('.ProseMirror')) return;
    const files = extractClipboardFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    if (state?.mode === 'create') {
      addPendingFiles(files);
    } else if (state?.mode === 'edit') {
      void uploadFilesDirectly(files);
    }
  };

  // Единый drag&drop файла из ОС (create И edit). Вешается на видимую коробку окна
  // (DrawerShell), поэтому drop работает в любой её части, а оверлей покрывает ровно
  // видимую область (не скролл-контент). Реагируем только на файлы (types includes
  // 'Files'), чтобы внутренний drag текста/блоков редактора не триггерил оверлей.
  // dragenter/leave считаем глубину — вложенные элементы шлют свои события, иначе мигает.
  // Если курсор над зоной обсуждения/композера — файлы идут в черновик комментария.
  const hasFiles = (e: DragEvent<HTMLElement>): boolean =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const isCommentDropZone = (target: EventTarget | null): boolean =>
    state?.mode === 'edit' &&
    !frozenByApproval &&
    Boolean(currentUser) &&
    target instanceof Element &&
    Boolean(target.closest('[data-pf-comment-dropzone], [data-pf-comment-composer]'));
  const handleDragEnter = (e: DragEvent<HTMLElement>): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
    setDragTarget(isCommentDropZone(e.target) ? 'comment' : 'task');
  };
  const handleDragOver = (e: DragEvent<HTMLElement>): void => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const nextTarget = isCommentDropZone(e.target) ? 'comment' : 'task';
    if (dragTarget !== nextTarget) setDragTarget(nextTarget);
  };
  const handleDragLeave = (): void => {
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) {
      dragDepth.current = 0;
      setDragActive(false);
      setDragTarget(null);
    }
  };
  const handleDropCapture = (): void => {
    dragDepth.current = 0;
    setDragActive(false);
    setDragTarget(null);
  };
  const handleDrop = (e: DragEvent<HTMLElement>): void => {
    e.preventDefault();
    const toComment = isCommentDropZone(e.target) || dragTarget === 'comment';
    dragDepth.current = 0;
    setDragActive(false);
    setDragTarget(null);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    if (toComment && state?.mode === 'edit' && currentUser) {
      appendCommentDraftFiles(
        commentDraftKey(currentUser.id, state.task.projectId, state.task.id),
        files,
      );
      return;
    }
    if (state?.mode === 'create') addPendingFiles(files);
    else void uploadFilesDirectly(files);
  };
  const dragHandlers = {
    onDragEnter: handleDragEnter,
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDropCapture: handleDropCapture,
    onDrop: handleDrop,
  };
  // Большой оверлей-зона задачи. Когда курсор над колонкой обсуждения, свой оверлей
  // рисует сама зона обсуждения («Прикрепятся к комментарию»).
  const dragOverlay = dragActive && dragTarget !== 'comment' ? (
    <div
      className={cn(
        'pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-primary/60 bg-background/85 backdrop-blur-sm',
        animations && 'duration-150 animate-in fade-in-0',
      )}
    >
      <UploadCloud className="size-10 text-primary" />
      <span className="text-sm font-medium text-foreground">Перетащите сюда файл</span>
      <span className="text-xs text-muted-foreground">Файл прикрепится к задаче</span>
    </div>
  ) : null;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (description.trim().length === 0) {
      setError('Введите описание');
      return;
    }
    if (state?.mode === 'create' && !createAssigneeUserId) {
      setError('Выберите ответственного');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const task = await onSubmit({
        description: description.trim(),
        ralphMode: state?.mode === 'create' ? createRalphMode : undefined,
        assigneeUserId: state?.mode === 'create' ? (createAssigneeUserId ?? undefined) : undefined,
        deadline: state?.mode === 'create' ? createDeadline : undefined,
        priority: state?.mode === 'create' ? createPriority : undefined,
      });
      // Если в create-режиме копились файлы — аплоадим их в новосозданную задачу
      // С ПРОГРЕСС-БАРОМ (тот же uploads-стейт + инлайн-бар в строке «Файлы», что и в edit).
      if (state?.mode === 'create' && pendingFiles.length > 0) {
        const startedAt = Date.now();
        // Свой AbortController на файл — те же кнопки отмены, что и в edit-режиме.
        for (const pf of pendingFiles) uploadControllersRef.current.set(pf.id, new AbortController());
        setUploads(
          pendingFiles.map((pf) => ({ id: pf.id, name: pf.file.name, progress: 0, startedAt, etaSec: null })),
        );
        let ok = 0;
        for (const pf of pendingFiles) {
          const controller = uploadControllersRef.current.get(pf.id);
          try {
            await taskRepository.uploadAttachment(
              task.projectId,
              task.id,
              pf.file,
              (loaded, total) => {
                setUploads((prev) =>
                  prev.map((u) =>
                    u.id === pf.id
                      ? {
                          ...u,
                          progress: total > 0 ? Math.round((loaded / total) * 100) : 0,
                          etaSec: computeEtaSec(u.startedAt, loaded, total),
                        }
                      : u,
                  ),
                );
              },
              controller?.signal,
            );
            ok += 1;
          } catch (err) {
            if (!controller?.signal.aborted) {
              toast.error(`Не удалось загрузить ${pf.file.name}: ${(err as Error).message}`);
            }
          } finally {
            uploadControllersRef.current.delete(pf.id);
            setUploads((prev) => prev.filter((u) => u.id !== pf.id));
          }
        }
        if (ok > 0) {
          toast.success(
            ok === pendingFiles.length
              ? 'Картинки прикреплены'
              : `Прикреплено ${ok} из ${pendingFiles.length}`,
          );
          notifyChanged();
        }
      }
      // Инлайн-картинки (create): грузим отложенные blob-скрины в новую задачу и заменяем
      // временные blob:-URL на реальные URL вложений прямо в тексте описания.
      if (state?.mode === 'create' && inlineImagesRef.current.size > 0) {
        let desc = description.trim();
        let changed = false;
        for (const [blobUrl, file] of inlineImagesRef.current) {
          if (desc.includes(blobUrl)) {
            try {
              const att = await taskRepository.uploadAttachment(task.projectId, task.id, file);
              desc = desc.split(blobUrl).join(att.url);
              changed = true;
            } catch (err) {
              toast.error(`Не удалось загрузить картинку: ${(err as Error).message}`);
            }
          }
          URL.revokeObjectURL(blobUrl);
        }
        inlineImagesRef.current.clear();
        if (changed) {
          try {
            await taskRepository.update(task.projectId, task.id, { description: desc });
            notifyChanged();
          } catch (err) {
            toast.error(`Не удалось сохранить картинки в описании: ${(err as Error).message}`);
          }
        }
      }
      // Задача создана — черновик больше не нужен.
      if (state?.mode === 'create') clearCreateDraft(createDraftKey);
      onClose();
    } catch (err) {
      setError((err as Error).message ?? 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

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

  const sourceTask = state?.mode === 'edit' ? state.task : null;
  const [statusResult, setStatusResult] = useState<Task | null>(null);
  // Inbox can retain the initial task prop. Keep the acknowledged status until the
  // parent supplies a newer version; approval may change the requested target.
  // Режимы (Ralph / запуск) — тот же приём: доска и «Входящие» держат снимок задачи с
  // момента открытия, а refetch списка его не заменяет. Без этого LIVE и кнопка запуска
  // читали старый runMode («Обычное изменение»), хотя на сервере уже «Полный прогон».
  const [modeResult, setModeResult] = useState<Task | null>(null);
  // useMemo: стабильная ссылка — LiveTab сравнивает задачу по идентичности.
  const task = useMemo(() => {
    const withStatus = sourceTask && statusResult?.id === sourceTask.id && statusResult.updatedAt >= sourceTask.updatedAt
      ? { ...sourceTask, status: statusResult.status, statusBeforeDone: statusResult.statusBeforeDone }
      : sourceTask;
    return withStatus && modeResult?.id === withStatus.id && modeResult.updatedAt >= withStatus.updatedAt
      ? { ...withStatus, runMode: modeResult.runMode, ralphMode: modeResult.ralphMode }
      : withStatus;
  }, [sourceTask, statusResult, modeResult]);
  const scrollToCommentId = state?.mode === 'edit' ? state.scrollToCommentId : undefined;
  // Контекст ответа/цитаты: выбран в треде (кнопка «Ответить» / выделение), читается
  // композером-футером (плашка «в ответ …») и уходит в createComment. db/080.
  const [replyDraft, setReplyDraft] = useState<(ReplyDraft & { taskId: string; userId: string | null }) | null>(null);
  // Приёмка (db/150): задача ждёт утверждения, а текущий юзер её не принимает — сервер
  // отклонит любую правку (409 task_awaiting_approval). Опускаем окно в read-only по той же
  // причине, что и для viewer'а: иначе исполнитель правит поля, а каждое сохранение
  // откатывается.
  const frozenByApproval = useApprovalFreeze(task?.status);
  const { forget: forgetCompleted } = useCompletedToday();
  const applyApprovalReturn = (updated: Task): void => {
    setStatusResult(updated);
    forgetCompleted(updated.id);
  };
  // Отзыв задачи с утверждения самим исполнителем.
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawApproval = useCallback(async (): Promise<void> => {
    const t = state?.mode === 'edit' ? state.task : null;
    if (!t || withdrawing) return;
    setWithdrawing(true);
    try {
      const updated = await taskRepository.withdrawApproval(t.projectId, t.id);
      setStatusResult(updated);
      forgetCompleted(t.id);
      toast.success('Задача снова в работе');
      notifyChanged();
    } catch (e) {
      toast.error(`Не удалось забрать: ${(e as Error).message}`);
    } finally {
      setWithdrawing(false);
    }
    // notifyChanged стабилен по ссылке ниже по файлу; включать его в deps не нужно и
    // нельзя — он объявлен позже.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, taskRepository, withdrawing]);
  // Редактируем задачу в ЛЮБОМ статусе, включая done (по требованию: «задача всегда
  // редактируема» — плюсики, свойства, тело и кнопки доступны и для выполненных).
  // canEditProp сверху может опустить в read-only (viewer на чужой задаче) — иначе
  // окно выглядело бы редактируемым, а каждый save падал бы 403-ей.
  const canEdit = !!task && canEditProp && task.canEdit !== false && !frozenByApproval;

  // Сохранить медиа-поля (иконка/обложка/положение обложки). Оптимистичный показ живёт в
  // TaskHeaderMedia; здесь только PATCH + оповещение. Ошибка — тост (локальный показ уже стоит).
  const saveMedia = useCallback(
    (patch: TaskMediaPatch): void => {
      const t = state?.mode === 'edit' ? state.task : null;
      if (!t) return;
      void taskRepository
        .update(t.projectId, t.id, patch)
        .then(() => notifyChanged())
        .catch((e) => toast.error(`Не удалось сохранить: ${(e as Error).message}`));
    },
    [state, taskRepository, notifyChanged],
  );

  // === Resizable + split drawer (EDIT-mode, desktop only) ===
  // Coarse pointer / narrow viewport → resize disabled, keep default full-width
  // stacked Sheet (mobile untouched). `md` breakpoint is 768px (Tailwind default).
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const isFinePointer = useMediaQuery('(pointer: fine)');
  // Resizable + split — на десктопе (edit И create). НЕ завязываем на state.mode: иначе при
  // закрытии (state→null) инлайн-ширина мгновенно слетала на дефолтные 900px → окно «дёргано»
  // расширялось перед закрытием. Без mode-гейта ширина держится всю анимацию закрытия.
  // В asPage (отдельная страница) ресайз не нужен — фиксированная центрированная колонка.
  // В center-peek (модальное окно по центру) ресайз тоже выключен — фиксированный размер.
  const resizeEnabled = !asPage && peekMode === 'right' && isDesktop && isFinePointer;
  const { width, dragging, isSplit: isSplitRaw, onHandlePointerDown } =
    useResizableWidth(
      resizeEnabled,
      state !== null,
      () => {
        // Дотянули окно до самого края — открываем задачу отдельной страницей.
        if (state?.mode === 'edit') {
          navigate(`/projects/${state.task.projectId}/tasks/${state.task.id}`);
        }
      },
      // Клик по границе (без тяги) — закрыть окно.
      () => handleClose(),
    );
  // В asPage — всегда одна центрированная колонка (Notion-style страница), без split.
  const isSplit = asPage ? false : isSplitRaw;

  // E1: окно задачи — ОВЕРЛЕЙ поверх страницы. Ширину в главный <main> больше НЕ публикуем
  // (всегда 0), поэтому страница не сужается и крошки/обложка не «дёргаются» при ресайзе окна.
  // Само окно остаётся resizable (contentStyle width ниже), просто не двигает страницу под собой.
  const setRightPanelWidth = useSetRightPanelWidth();
  React.useEffect(() => {
    setRightPanelWidth(0);
    return () => setRightPanelWidth(0);
  }, [setRightPanelWidth]);

  // Сигналим главному окну, что окно задачи открыто/закрыто — чтобы оно спрятало свои
  // верхние действия (Изменено/Поделиться/⋯): они уже есть в шапке окна (overlay сверху).
  React.useEffect(() => {
    const open = state !== null && !asPage;
    window.dispatchEvent(new CustomEvent('pf:task-drawer-open', { detail: { open } }));
    return () => {
      window.dispatchEvent(new CustomEvent('pf:task-drawer-open', { detail: { open: false } }));
    };
  }, [state, asPage]);

  // Закреплённый укороченный заголовок при скролле. Клик — к началу задачи. Рендерим
  // как первый ребёнок РЕАЛЬНОГО скролл-контейнера: в narrow это внешний контейнер
  // (заголовок держится сквозь тело → комменты → LIVE до самого низа), в split —
  // левая колонка (у неё свой скролл).
  const stickyTitleBar = showStickyTitle ? (
    <button
      ref={stickyBarRef}
      type="button"
      onClick={scrollToTaskTop}
      title="К началу задачи"
      className={cn(
        // Непрозрачный фон (без /95 и backdrop-blur) — иначе сквозь «фрост» просвечивал
        // скроллящийся контент и на hover казалось, что фон пропадает. Hover — мягкий
        // СПЛОШНОЙ серый (bg-muted), а не полупрозрачный оверлей.
        'sticky inset-bs-0 z-20 block w-full shrink-0 border-be bg-background px-[var(--pf-drawer-px)] py-2 text-start',
        'cursor-pointer transition-colors hover:bg-muted',
        animations && 'duration-150 animate-in fade-in-0 motion-safe:slide-in-from-top-1',
      )}
    >
      <span className="line-clamp-4 text-sm font-medium leading-snug text-foreground">
        {stripInlineMarkdown(parseTitleHeading(splitTitleBody(editDescription).title).text) ||
          'Без названия'}
      </span>
    </button>
  ) : null;

  // #6: плашка публикации наезжает и на окно задачи (edit/create) — контент съезжает ниже.
  // Только в Sheet-режиме и не для inbox (у него нет опубликованного сайта).
  const bannerProjectId =
    asPage || isInbox ? null : state?.mode === 'edit' ? state.task.projectId : aiProjectId;

  // Правый кластер задачных действий (проект + статус + Поделиться + ⋯). Общий для
  // окна-оверлея (шапка) и отдельной страницы (строка хлебных крошек) — единый источник.
  const statusShareMore = task ? (
    <>
      <span className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-2xs font-medium', STATUS_BADGE_COLOR[task.status])}>
        {STATUS_LABEL[task.status]}
      </span>
      <PinToScreenButton taskId={task.id} />
      {/* Копирование ссылки подтверждаем после успешной записи в буфер обмена. */}
      <Button
        variant="ghost"
        size="sm"
        className="h-8 shrink-0 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        aria-label="Скопировать ссылку на задачу"
        onClick={() => {
          void (async () => {
            try {
              await navigator.clipboard.writeText(
                `${window.location.origin}/projects/${task.projectId}/tasks/${task.id}`,
              );
              toast.success('Ссылка на задачу скопирована');
            } catch {
              toast.error('Не удалось скопировать ссылку');
            }
          })();
        }}
      >
        <Link2 className="size-4" />
        {/* До xl — только иконка: на странице задачи подпись отнимала место у крошек,
            и название задачи в них не помещалось даже на планшете. */}
        <span className="hidden text-sm xl:inline">Копировать ссылку</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="Ещё"
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[200px]">
          {/* История версий — все изменения этой задачи (снимки на create/update/move/restore). */}
          <DropdownMenuItem onSelect={() => setVersionsOpen(true)}>
            <Clock className="text-muted-foreground" /> История версий
          </DropdownMenuItem>
          {/* Шаблоны пространства (db/187): текст, приоритет, тип и повтор этой задачи. */}
          <SaveAsTemplateMenuItem task={task} description={editDescription || (task.description ?? '')} />
          <div className="mbs-1 border-bs border-border px-2 py-3">
            <p className="mbe-1.5 text-meta text-muted-foreground">Создано</p>
            <TaskCreatedValue task={task} dateLabel={formatTaskCreated(task.createdAt)} className="flex-wrap gap-y-1 [&_time]:text-meta" />
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <TaskVersionsDialog
        projectId={task.projectId}
        taskId={task.id}
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
      />
    </>
  ) : null;

  // asPage: весь кластер кнопок уезжает в строку хлебных крошек, выровненный по правому краю,
  // в порядке: закрыть → открыть окном в проекте → ширина → статус → Поделиться → ⋯.
  const pageTopActions =
    asPage && task ? (
      <>
        {renderCloseButton()}
        {renderMaximizeButton()}
        {renderPageWidthToggle()}
        {statusShareMore}
      </>
    ) : null;

  // Окно — чистый ОВЕРЛЕЙ (point 1): на главном экране ничего не сдвигаем, поэтому ширину
  // окна в --pf-drawer-open-w НЕ публикуем (держим 0) — плашка «проект опубликован» не съезжает.
  const setDrawerBox = useCallback((): void => {
    document.documentElement.style.setProperty('--pf-drawer-open-w', '0px');
  }, []);

  return (
    <DrawerShell
      contentRef={setDrawerBox}
      asPage={asPage}
      asPageWide={asPageWide}
      peekMode={peekMode}
      breadcrumbs={breadcrumbs}
      topActions={pageTopActions}
      open={state !== null}
      onOpenChange={(open) => !open && handleClose()}
      contentClassName={cn(
        'grid gap-0 overflow-hidden p-0 grid-rows-[minmax(0,1fr)]',
        // center-peek: фиксированное окно по центру (85vh, читаемая ширина). side-peek: во всю
        // высоту, у правого края, ресайзится.
        peekMode === 'center' && !asPage
          ? 'h-[85vh] max-h-[85vh] w-[min(92vw,900px)]'
          : 'h-dvh w-full sm:max-w-[900px]',
        dragging && '!transition-none',
      )}
      contentStyle={resizeEnabled ? { width: `${width}px`, maxWidth: '96vw' } : undefined}
      dragHandlers={dragHandlers}
      dragOverlay={dragOverlay}
    >
        {/* Drag-ручка на ЛЕВОМ крае дравера (тонкая вертикальная полоса). Тянем
            влево — шире, вправо — уже. Только desktop (resizeEnabled). */}
        {resizeEnabled && (
          <ResizeHandleHint side="left" action="Закрыть" shortcut="Клик">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Изменить ширину окна или закрыть"
              onPointerDown={onHandlePointerDown}
              className={cn(
                'group/resize absolute inset-y-0 start-0 z-50 w-1.5 -translate-x-1/2 cursor-col-resize touch-none',
                'before:absolute before:inset-y-0 before:start-1/2 before:w-px before:-translate-x-1/2 before:bg-transparent before:transition-colors',
                'hover:before:bg-primary/40',
                dragging && 'before:bg-primary/60',
              )}
            />
          </ResizeHandleHint>
        )}

        {/* a11y stub for Radix Dialog — только в Sheet-режиме (в asPage Sheet'а нет). */}
        {!asPage && (
          <>
            <SheetTitle className="sr-only">
              {state?.mode === 'edit' ? 'Задача' : 'Новая задача'}
              {projectName ? ` · ${projectName}` : ''}
            </SheetTitle>
            <SheetDescription className="sr-only">
              {state?.mode === 'edit' ? 'Редактирование задачи' : 'Создание новой задачи'}
            </SheetDescription>
          </>
        )}

        {state?.mode === 'edit' && task ? (
          // Внешний контейнер раскладки EDIT-mode (заполняет единственную grid-строку
          // SheetContent). isSplit (широкая ширина) → две колонки: задача слева,
          // обсуждение справа, серый разделитель между; иначе — привычный стек
          // (шапка сверху, ниже центрированный переключатель + комменты + композер).
          <div className="relative flex h-full min-h-0 flex-col overflow-hidden [--pf-drawer-px:1rem] sm:[--pf-drawer-px:3.25rem] lg:[--pf-drawer-px:4rem]">
            {/* #3: верхняя панель + плашка — ОБЩАЯ ШАПКА НА ВСЮ ШИРИНУ окна (над обоими
                столбцами в split), поэтому в split-режиме плашка идёт через оба столбца, а
                кнопки закрыть/развернуть/статус — по всей ширине шапки. В asPage этой шапки
                НЕТ — весь кластер кнопок живёт в строке хлебных крошек (см. pageTopActions). */}
            {!asPage && (
              <div
                className="flex h-11 shrink-0 items-center gap-1 bg-background/95 pe-3"
                onMouseEnter={enterTopZone}
                onMouseLeave={leaveTopZone}
              >
                {/* Кнопки закрыть/развернуть — по ЦЕНТРУ левого отступа окна (Notion-style):
                    бокс шириной ровно с левый отступ контента, кнопки в нём центрированы. */}
                <div className="flex shrink-0 items-center justify-center gap-0.5 min-w-[var(--pf-drawer-px)]">
                  {renderCloseButton()}
                  {renderMaximizeButton()}
                  {renderPageWidthToggle()}
                </div>
                {/* При наведении на топбар — | линия | peek-режим | линия | пред/след (Notion-style). */}
                {renderTopHoverControls()}
                {/* Название проекта и хеш убраны — спейсер отправляет действия/статус к правому краю. */}
                <div className="min-w-0 flex-1" />
                {statusShareMore}
              </div>
            )}
            {bannerProjectId && <ProjectPublishedBanner projectId={bannerProjectId} />}

            {/* Контент под общей шапкой: split → две колонки со своими скроллами; narrow →
                общий вертикальный скролл (шапка+плашка закреплены сверху). Drag&drop файла —
                на уровне видимой коробки окна (DrawerShell). */}
            <div
              className={cn(
                'relative flex min-h-0 flex-1',
                isSplit ? 'overflow-hidden' : 'flex-col overflow-y-auto overscroll-contain',
              )}
            >
              {/* narrow: sticky-заголовок — первый ребёнок общего скролл-контейнера. */}
              {!isSplit && stickyTitleBar}
              {/* === ЛЕВАЯ КОЛОНКА (задача) === В split — своя скроллящаяся колонка;
                  narrow — натуральная высота внутри общего скролла, снизу бордер до комментов.
                  bg-background/95 (без backdrop-blur — иначе колонка становится containing-block
                  для position:fixed и плавающее меню форматирования зажимается). */}
              <div
                className={cn(
                  'bg-background/95',
                  isSplit
                    ? 'min-w-0 flex-1 overflow-y-auto overscroll-contain'
                    : 'shrink-0 border-be',
                )}
              >
                {/* split: sticky-заголовок живёт в левой колонке (у неё свой скролл). */}
                {isSplit && stickyTitleBar}

              {/* === ОБЛОЖКА + ИКОНКА === Над заголовком (Notion-style). Обложка во всю ширину,
                  иконка/кнопки «Добавить …» с тем же боковым отступом, что и заголовок. */}
              <TaskHeaderMedia
                key={`media-${task.id}`}
                taskId={task.id}
                icon={task.icon}
                cover={task.cover}
                coverPosition={task.coverPosition}
                canEdit={canEdit}
                onSave={saveMedia}
                hovered={topZoneHover}
                onHoverChange={(enter) => (enter ? enterTopZone() : leaveTopZone())}
                revealOnPhone={editingTextOf === task.id}
              />

              {/* Заморозка приёмкой: объясняем, ПОЧЕМУ ничего не правится. Без плашки окно
                  выглядит просто сломанным — контролы есть, но ничего не меняется. */}
              {frozenByApproval && (
                <div className="mx-[var(--pf-drawer-px)] mbe-2 flex items-start gap-2 rounded-lg bg-approval-soft px-3 py-2 text-xs text-approval-ink">
                  <Lock className="mbs-0.5 size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    Задача на утверждении — до решения руководителя её нельзя ни изменить, ни
                    комментировать. Задачу можно читать.
                  </span>
                  {/* Исполнителю — выход из тупика: отправил по ошибке, забрал обратно.
                      Сервер всё равно проверит, что забирает именно ответственный. */}
                  {task.assignee.userId === currentUser?.id && (
                    <button
                      type="button"
                      disabled={withdrawing}
                      onClick={() => void withdrawApproval()}
                      className="shrink-0 self-center rounded-md border border-approval/40 px-2 py-1 text-2xs font-medium transition-colors hover:bg-approval-zone disabled:opacity-60"
                      title="Забрать задачу с утверждения и продолжить работу"
                    >
                      {withdrawing ? 'Возвращаю…' : 'Забрать обратно'}
                    </button>
                  )}
                </div>
              )}

              {/* === ОПИСАНИЕ === Заголовок и описание ОДНИМ полем сверху (1-я строка —
                  по сути заголовок). Полное editDescription редактируется напрямую,
                  сохраняется по blur / Ctrl+Cmd+Enter. Работает в любом статусе. */}
              <div
                ref={bodyContainerRef}
                className="px-[var(--pf-drawer-px)] pbe-1 pbs-0"
                // Телефон: с первым фокусом в тексте открываются инструменты правки (ряд
                // «Иконка / Обложка» здесь, панель форматирования — в самом редакторе).
                onFocusCapture={() => setEditingTextOf(task.id)}
              >
                <TaskBodyEditor
                  key={`desc-${task.id}`}
                  deferred={!frameReady}
                  editorRef={bodyEditorRef}
                  onUploadImage={uploadImageInline}
                  onImageRemoved={handleInlineImageRemoved}
                  body={editDescription}
                  onBodyChange={handleDescriptionChange}
                  onCommit={() => void commitDescription()}
                  // Догрузилась инлайн-картинка → сохраняем СРАЗУ (переданный markdown уже
                  // содержит фигуру): переживает reload, аттач не «осиротеет» в «Файлы».
                  onImageUploaded={(md) => void commitDescription(md)}
                  onPasteFiles={(files) => void uploadFilesDirectly(files)}
                  // Заморожена приёмкой — тело только читаем: PATCH всё равно вернёт 409.
                  disabled={!canEdit || frozenByApproval}
                  placeholder="Название и описание…"
                />
              </div>
              {/* Sentinel — ПОСЛЕ заголовка/описания: закреплённый заголовок сверху появляется
                  ТОЛЬКО когда начало задачи (заголовок+описание) ушло вверх за пределы видимой
                  области (напр. при длинной ленте комментариев). Раньше «беговую дорожку» давали
                  панель+плашка внутри скролла; теперь они закреплены сверху, поэтому сентинел
                  ставим под заголовок. */}
              <div ref={titleSentinelRef} aria-hidden className="h-0" />

              {/* === ПЛЮСИКИ === Горизонтальный ряд add-кнопок (Notion «+Add»-style) прямо
                  под заголовком/описанием и НАД блоком свойств. Только поддерживаемые
                  действия: «+ Подзадача» (дописывает `- [ ]` в описание) и «+ Файл»
                  (открывает скрытый file-picker → uploadFilesDirectly). Переносятся
                  на узких экранах (flex-wrap, вплоть до 320px). */}
              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-[var(--pf-drawer-px)] pbe-1 pbs-0.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <button
                      type="button"
                      onClick={() => appendSubtask()}
                      className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Plus className="size-4 shrink-0" />
                      Подзадача
                    </button>
                    <button
                      type="button"
                      onClick={() => attachFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Plus className="size-4 shrink-0" />
                      Файл
                    </button>
                    <input
                      ref={attachFileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) void uploadFilesDirectly(Array.from(e.target.files));
                        e.target.value = '';
                      }}
                    />
                  </div>
                  {/* Действия по правому краю ряда плюсиков: Копировать / Переработка / План
                      (раньше были в шапке Row A). На телефоне — тач-цели 40px вместо 32px. */}
                  <div className="flex shrink-0 items-center gap-0.5 max-sm:[&>button]:size-10">
                    <CopyTaskButton description={editDescription || (task.description ?? '')} />
                    {/* AI переехала сюда (из плавающей таблетки над телом) — компактная,
                        в один ряд с Копировать/Переработать/План. */}
                    <AiComposeDialog
                      text={editDescription}
                      projectId={task.projectId}
                      editTask={{ projectId: task.projectId, taskId: task.id }}
                      onImproved={(next) => {
                        handleDescriptionChange(next);
                        void commitDescription(next);
                      }}
                      onDistributed={() => notifyChanged()}
                      disabled={editSaving}
                      iconOnly
                    />
                    <ReworkTaskButton projectId={task.projectId} taskId={task.id} />
                    <PlanTaskButton projectId={task.projectId} taskId={task.id} />
                  </div>
                </div>
              )}

              {/* === PROPERTIES === Notion-style вертикальные строки свойств. Рендерятся
                  ВСЕГДА (для любого статуса, включая done) — строка не прячется по статусу;
                  если контрол неправим для done — показываем значение, контрол disabled. */}
              {/* Task 11: строки свойств можно перетаскивать (ручка-grip на hover), порядок
                  сохраняется в профиль (ui_prefs) для всех проектов. Значения и видимость
                  собираем в map по ключу, рендерим в сохранённом порядке. */}
              <div className="px-[var(--pf-drawer-px)] pbe-2.5 pbs-1">
                {/* Задача поставлена в рабочей Telegram-группе (db/190): откуда, кто и когда. */}
                {task.groupOrigin && (
                  <div className="mbe-1.5 flex">
                    <TaskGroupOriginBadge origin={task.groupOrigin} createdAt={task.createdAt} className="text-xs" />
                  </div>
                )}
                {(() => {
                  const propValues: Record<TaskPropertyKey, React.ReactNode> = {
                    status: <TaskStatusField task={task} disabled={!canEdit || !currentUser} beforeChange={flushDescription} onMove={onMove} onChanged={(updated) => { setStatusResult(updated); notifyChanged(); }} />,
                    project: <TaskProjectField task={task} projectName={projectName} isInbox={isInbox} disabled={!canEdit || !currentUser} beforeChange={flushDescription} onMoved={(updated) => {
                      if (asPage) {
                        markViewedOnEdit();
                        navigate(`/projects/${updated.projectId}/tasks/${updated.id}`);
                      } else {
                        notifyChanged();
                        handleClose();
                      }
                    }} />,
                    assignee: (
                      <div className="flex min-h-7 w-full min-w-0 items-center">
                        <AssigneeTaskButton
                          task={task}
                          onChanged={(updated) => {
                            notifyChanged();
                            if (updated.projectId !== task.projectId) {
                              if (asPage) {
                                navigate(`/projects/${updated.projectId}/tasks/${updated.id}`);
                              } else {
                                handleClose();
                              }
                            }
                          }}
                          projectId={isInbox ? undefined : task.projectId}
                          // Reassignment follows the same task management capability.
                          disabled={!currentUser || !canEdit}
                          className={PROPERTY_VALUE_CLASS}
                        />
                      </div>
                    ),
                    // Кто утверждает — справочный список участников с правом приёмки.
                    approver: <TaskApproverRow projectId={task.projectId} workspaceId={task.context?.workspaceId} />,
                    deadline: (
                      <TaskDeadlineChip
                        task={task}
                        onChanged={() => notifyChanged()}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    // Повтор (db/185): выполнили — сервер ставит следующую задачу по правилу.
                    recurrence: (
                      <TaskRecurrenceChip
                        task={task}
                        onChanged={() => notifyChanged()}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    priority: (
                      <TaskPriorityChip
                        task={task}
                        onChanged={() => notifyChanged()}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    taskType: (
                      <TaskTypeChip
                        task={task}
                        onChanged={() => notifyChanged()}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    mode: (
                      <TaskRalphModeChip
                        task={task}
                        onChanged={(updated) => { setModeResult(updated); notifyChanged(); }}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    runMode: (
                      <TaskRunModeChip
                        task={task}
                        onChanged={(updated) => { setModeResult(updated); notifyChanged(); }}
                        className={PROPERTY_VALUE_CLASS}
                        disabled={!canEdit}
                      />
                    ),
                    files: (
                      <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1.5">
                        <TaskDrawerAttachmentRow
                          items={filesRowAttachments}
                          canEdit={canEdit}
                          onAddFiles={(files) => {
                            void uploadFilesDirectly(files);
                          }}
                          onDelete={deleteAttachmentDirectly}
                          uploads={uploads}
                          onCancelUpload={cancelUpload}
                          onCancelAll={cancelAllUploads}
                        />
                      </div>
                    ),
                  };
                  const props: Record<TaskPropertyKey, TaskProperty> = {
                    status: { icon: Activity, label: 'Статус', value: propValues.status },
                    project: { icon: FolderKanban, label: 'Проект', value: propValues.project },
                    assignee: { icon: UserPlus, label: 'Исполнитель', value: propValues.assignee },
                    approver: { icon: ShieldCheck, label: 'Кто утверждает', value: propValues.approver },
                    deadline: { icon: CalendarClock, label: 'Срок до', value: propValues.deadline },
                    recurrence: { icon: Repeat, label: 'Повтор', value: propValues.recurrence },
                    priority: { icon: Flag, label: 'Приоритет', value: propValues.priority },
                    taskType: { icon: Tag, label: 'Тип', value: propValues.taskType },
                    mode: { icon: Bot, label: 'Режим', value: propValues.mode },
                    runMode: { icon: Rocket, label: 'Запуск', value: propValues.runMode },
                    files: { icon: Paperclip, label: 'Файлы', value: propValues.files },
                  };
                  return <TaskProperties taskId={task.id} items={props} />;
                })()}
              </div>
            </div>

            {/* === РАЗДЕЛИТЕЛЬ (split) === Вертикальная серая линия между колонками. */}
            {isSplit && <div aria-hidden className="w-px shrink-0 bg-border" />}

            {/* === ОБСУЖДЕНИЕ === Переключатель Обсуждение/LIVE + лента + композер.
                Рендерится ОДНИМ блоком (Tabs смонтирован единожды, forceMount у обеих
                вкладок — бейдж 🔴 живёт в фоне). В стеке — нижняя grid-строка (1fr);
                в split — правая колонка фикс-доли с собственным скроллом и футером. */}
            <div
              data-pf-comment-dropzone
              className={cn(
                'relative flex flex-col',
                // split — отдельная колонка со своим скроллом; narrow — натуральная
                // высота внутри общего скролла окна.
                isSplit ? 'min-h-0 w-[44%] shrink-0 overflow-hidden' : 'shrink-0',
              )}
            >
              {dragActive && dragTarget === 'comment' && (
                <div
                  className={cn(
                    'pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-background/90 ring-2 ring-primary backdrop-blur-xs',
                    animations && 'duration-150 animate-in fade-in-0',
                  )}
                >
                  <UploadCloud className="size-9 text-primary" />
                  <span className="text-sm font-medium text-foreground">
                    Перетащите сюда файлы или фото
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Прикрепятся к комментарию
                  </span>
                </div>
              )}
              {frameReady && (<>
              {/* === SCROLLABLE BODY — вкладки Обсуждение | LIVE === */}
              {/* Tabs тянется flex-1; каждая вкладка — свой scroll-контейнер. forceMount
                  на обеих вкладках, чтобы LiveTab жил в фоне (бейдж 🔴 / live-стрим
                  работают даже когда открыта «Обсуждение»). Неактивная скрыта через hidden. */}
              <Tabs
                value={activeTab}
                onValueChange={(v: string) => setActiveTab(v as 'discussion' | 'live')}
                className={cn(
                  'min-w-0',
                  // split — grid с фикс-высотой под собственный скролл вкладки; narrow —
                  // натуральный flex (высоту даёт контент, скроллит общий контейнер).
                  isSplit
                    ? 'grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden'
                    : 'flex flex-col',
                )}
              >
              {/* Лёгкие вкладки на разделителе: без вложенных «капсул», в том же стиле,
                  что вкладки «Активность / Аналитика» в окне проекта. */}
              <div className="px-4 pbs-2.5">
                <TabsList indicator="underline" className="h-auto w-full justify-start gap-1 rounded-none border-be border-border bg-transparent p-0 dark:border-s-0 dark:border-e-0 dark:border-bs-0 dark:bg-transparent">
                  <TabsTrigger
                    value="discussion"
                    className="relative -mbe-px h-10 shrink-0 gap-1.5 rounded-none border-be-2 border-transparent bg-transparent px-3 text-xs font-medium text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                  >
                    <MessageSquare aria-hidden className="size-3.5" />
                    Обсуждение
                    {commentCount > 0 && (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-2xs leading-none tabular-nums text-muted-foreground">
                        {commentCount}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="live"
                    className="relative -mbe-px h-10 shrink-0 gap-1.5 rounded-none border-be-2 border-transparent bg-transparent px-3 text-xs font-medium text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                  >
                    <Activity aria-hidden className="size-3.5" />
                    LIVE
                    {liveRunning && (
                      <>
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full bg-destructive shadow-[0_0_6px_oklch(var(--destructive)/0.7)] motion-safe:animate-pulse"
                        />
                        <span className="sr-only">LIVE-сессия запущена</span>
                      </>
                    )}
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* Обсуждение — существующее тело. bodyRef + scrollBodyToBottom живут ТОЛЬКО здесь. */}
              <TabsContent
                value="discussion"
                forceMount
                className={cn('data-[state=inactive]:hidden', isSplit && 'min-h-0 overflow-hidden')}
              >
                {/* Описание закреплено в шапке, коммиты скрыты — тело целиком отдано
                    обсуждению (Notion-style: комментарии и есть страница). В split — свой
                    скролл; в narrow — натуральная высота (скроллит общий контейнер). */}
                <div ref={bodyRef} className={cn('px-4 py-5', isSplit && 'h-full overflow-y-auto', flashCls)}>
                  <TaskCommentsSection
                    projectId={task.projectId}
                    taskId={task.id}
                    canReadProject={task.context?.canReadProject}
                    onCommentCreatedRef={onCommentCreatedRef}
                    onCommentUpdatedRef={onCommentUpdatedRef}
                    onCommentDeletedRef={onCommentDeletedRef}
                    onFirstLoad={scrollBodyToBottom}
                    onCountChange={setCommentCount}
                    onCommentDeleted={notifyChanged}
                    scrollToCommentId={scrollToCommentId}
                    commentNavigationKey={commentNavigationKey}
                    onReply={(commentId, authorName, quotedText) =>
                      setReplyDraft({ taskId: task.id, userId: currentUser?.id ?? null, commentId, authorName, quotedText })
                    }
                    frozen={frozenByApproval}
                  />
                </div>
              </TabsContent>

              {/* LIVE — лента воркера. Свой scroll-контейнер внутри LiveTab. forceMount —
                  чтобы live-стрим/бейдж работали даже на скрытой вкладке. */}
              <TabsContent
                value="live"
                forceMount
                className={cn(
                  'flex flex-col data-[state=inactive]:hidden',
                  isSplit && 'min-h-0 overflow-hidden',
                )}
              >
                <LiveTab
                  task={task}
                  onTaskUpdated={setModeResult}
                  onApprovalReturned={canEdit ? applyApprovalReturn : undefined}
                  fillHeight={isSplit}
                  canEdit={canEdit}
                  active={activeTab === 'live'}
                  backlogTail={backlogTail}
                  todoTail={todoTail}
                  onRunningChange={setLiveRunning}
                  onCommentCreated={(c) => {
                    onCommentCreatedRef.current?.(c);
                    notifyChanged();
                  }}
                  onTaskChanged={() => notifyChanged()}
                />
              </TabsContent>
              </Tabs>

              {/* === STICKY FOOTER — композер только на вкладке «Обсуждение» === */}
              {/* Сидит в самом низу колонки обсуждения (shrink-0 авто-высота). */}
              {activeTab === 'discussion' &&
                (task.status === 'in_progress' ? (
                  canEdit ? <CancelWorkButton task={task} onChanged={() => notifyChanged()} /> : null
                ) : (
                  // Один ребёнок: иначе на awaiting_clarification фрагмент из двух
                  // элементов создаёт лишний неявный flex-ребёнок и ломает раскладку.
                  // В narrow (общий скролл) композер липнет к низу окна, чтобы оставаться
                  // под рукой; в split — обычный футер колонки.
                  // Свой отступ под home-indicator здесь не нужен: на телефоне окно — нижний
                  // лист, и safe-area уже даёт его нижний паддинг (mobile-sheets.css), а
                  // отдельная страница задачи стоит над нижней навигацией. Вдвоём они
                  // оставляли под полем комментария пустую полосу ~70px.
                  <div
                    className={cn(
                      'shrink-0',
                      !isSplit && 'sticky inset-be-0 z-10 bg-background',
                    )}
                  >
                    {/* На awaiting_clarification — композер для ralph-answer'а + cancel над ним. */}
                    {canEdit && task.status === 'awaiting_clarification' && (
                      <CancelWorkButton task={task} onChanged={() => notifyChanged()} />
                    )}
                    {frozenByApproval ? (
                      // Композер убран целиком, а не задизейблен: сервер отклоняет и сам
                      // комментарий (409), и «В черновики/Воркеру» после него — раньше
                      // коммент успевал создаться, а тост говорил «не удалось отправить».
                      <div className="flex items-center justify-center gap-2 border-bs px-3 py-3 text-xs text-muted-foreground">
                        <Lock className="size-3.5 shrink-0" />
                        Задача на утверждении — обсуждение закрыто до решения руководителя
                      </div>
                    ) : (
                      <TaskDrawerComposer
                        task={{ ...task, canEdit }}
                        backlogTail={backlogTail}
                        todoTail={todoTail}
                        replyDraft={replyDraft?.taskId === task.id && replyDraft.userId === currentUser?.id ? replyDraft : null}
                        onClearReply={() => setReplyDraft((current) => current === replyDraft ? null : current)}
                        onNavigateToComment={flashComment}
                        onApprovalReturned={canEdit ? applyApprovalReturn : undefined}
                        onCommentCreated={(c) => {
                          onCommentCreatedRef.current?.(c);
                          // Свой комментарий — сразу на виду: докручиваем тот контейнер, что
                          // реально скроллится (на телефоне это окно целиком, а не тело).
                          revealNewItem(`comment-${c.id}`, bodyRef.current);
                          notifyChanged();
                        }}
                        onCommentUpdated={(c) => {
                          onCommentUpdatedRef.current?.(c);
                        }}
                        onCommentDeleted={(id) => {
                          onCommentDeletedRef.current?.(id);
                        }}
                        onTaskChanged={() => notifyChanged()}
                      />
                    )}
                  </div>
                ))}
              </>)}
            </div>
            </div>
          </div>
        ) : (
          // === CREATE MODE === — окно создания = окно редактирования: заголовок +
          // плюсики + ряд свойств + тело, resizable + split (справа — плейсхолдер
          // пустых комментариев). Источник правды — единое `description`.
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            {/* #3: верхняя панель + плашка — ОБЩАЯ ШАПКА НА ВСЮ ШИРИНУ (над обоими столбцами
                в split), поэтому плашка идёт через оба столбца. */}
            <div className="flex h-11 shrink-0 items-center gap-2 border-be bg-background/95 px-3">
              {renderCloseButton()}
              {renderMaximizeButton()}
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">
                {projectName ? `${projectName} · ` : ''}Новая задача
              </span>
            </div>
            {bannerProjectId && <ProjectPublishedBanner projectId={bannerProjectId} />}

            {/* Контент под общей шапкой: split → две колонки; narrow → стек. */}
            <div className={cn('flex min-h-0 flex-1', isSplit ? 'overflow-hidden' : 'flex-col')}>
              {/* ЛЕВАЯ КОЛОНКА: скроллящаяся форма + футер (Отмена/Создать). */}
              <div
                className={cn(
                  // БЕЗ backdrop-blur — см. коммент у edit-колонки (иначе плавающее меню
                  // форматирования зажимается stacking-context'ом колонки в split).
                  'flex min-h-0 flex-col bg-background/95',
                  isSplit ? 'min-w-0 flex-1' : 'min-h-0 flex-[1.3] border-be',
                )}
              >
                <form
                  ref={formRef}
                  id="task-drawer-form"
                  onSubmit={handleSubmit}
                  onPaste={handleFormPaste}
                  className="pf-scroll-visible min-h-0 flex-1 overscroll-contain"
                >
                {/* «Восстановить» — если осталась незавершённая задача с прошлого закрытия
                    (текст, дедлайн, приоритет, режим, ответственный). Пропадает после создания. */}
                {showRestore && (
                  <div className="px-3 pbs-1">
                    <button
                      type="button"
                      onClick={handleRestoreCreateDraft}
                      className="flex w-full items-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-start text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                      title="Вернуть прошлую незавершённую задачу со всеми параметрами"
                    >
                      <RotateCcw className="size-3.5 shrink-0" />
                      Восстановить прошлую задачу
                    </button>
                  </div>
                )}

                {/* Заголовок и описание — ОДНИМ полем сверху (1-я строка = заголовок). */}
                <div ref={createBodyContainerRef} className="px-3 pbe-1 pbs-0">
                  <Suspense fallback={<div className="min-h-[6rem]" />}>
                    <RichTextEditor
                      ref={createEditorRef}
                      variant="description"
                      toolbar
                      taskDocument
                      selectionMenu={false}
                      value={description}
                      onChange={setDescription}
                      onSubmit={() => {
                        if (description.trim().length === 0) {
                          setError('Введите описание');
                          return;
                        }
                        formRef.current?.requestSubmit();
                      }}
                      placeholder="Название и описание…"
                      autoFocus={!isCoarsePointer}
                      onPasteFiles={addPendingFiles}
                      onUploadImage={uploadImageInline}
                      className="min-h-[6rem] text-sm leading-snug"
                    />
                  </Suspense>
                </div>

                {/* Плюсики: + Подзадача / + Файл. Справа — Копировать / AI (как в edit-mode;
                    Переработка/План тут нет — они требуют уже сохранённой задачи). */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 pbe-1 pbs-0.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => createEditorRef.current?.appendChecklistItem()}
                      className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      <Plus className="size-4 shrink-0" />
                      Подзадача
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => createFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                    >
                      <Plus className="size-4 shrink-0" />
                      Файл
                    </button>
                    <input
                      ref={createFileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) addPendingFiles(Array.from(e.target.files));
                        e.target.value = '';
                      }}
                    />
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <CopyTaskButton description={description} />
                    <AiComposeDialog
                      text={description}
                      projectId={aiProjectId}
                      onImproved={setDescription}
                      onDistributed={() => onClose()}
                      ralphMode={createRalphMode}
                      disabled={saving}
                      iconOnly
                    />
                  </div>
                </div>

                {/* Ряд свойств (как в edit): Ответственный / Дедлайн / Приоритет / Режим /
                    Файлы. Без «Создано» и статуса — их нет до создания. */}
                <div className="px-3 pbe-2.5 pbs-1">
                  <PropertyRow icon={UserPlus} label="Исполнитель">
                    <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                      <AssigneeSelect
                        value={createAssigneeUserId}
                        onChange={setCreateAssigneeUserId}
                        disabled={saving}
                        projectId={!isInbox && aiProjectId ? aiProjectId : undefined}
                        className={PROPERTY_VALUE_CLASS}
                      />
                    </div>
                  </PropertyRow>

                  <PropertyRow icon={CalendarClock} label="Срок до">
                    <DeadlinePicker
                      value={createDeadline}
                      onChange={setCreateDeadline}
                      disabled={saving}
                      className={PROPERTY_VALUE_CLASS}
                    />
                  </PropertyRow>

                  <PropertyRow icon={Flag} label="Приоритет">
                    <PrioritySelect
                      value={createPriority}
                      onChange={setCreatePriority}
                      disabled={saving}
                      className={PROPERTY_VALUE_CLASS}
                    />
                  </PropertyRow>

                  <PropertyRow icon={Bot} label="Режим">
                    <RalphModeSelect
                      value={createRalphMode}
                      onChange={setCreateRalphMode}
                      disabled={saving}
                      variant="ghost"
                      className={PROPERTY_VALUE_CLASS}
                    />
                  </PropertyRow>

                  {/* Та же строка файлов, что и в edit: чипы + «+» в строке + прогресс-бары. */}
                  <PropertyRow icon={Paperclip} label="Файлы">
                    <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1.5">
                      <TaskDrawerAttachmentRow
                        items={[]}
                        canEdit={!saving}
                        onAddFiles={(files) => addPendingFiles(files)}
                        pending={pendingFiles.map((pf) => ({
                          id: pf.id,
                          name: pf.file.name,
                          previewUrl: pf.previewUrl,
                        }))}
                        onRemovePending={(id) =>
                          setPendingFiles((prev) => {
                            const target = prev.find((p) => p.id === id);
                            if (target) URL.revokeObjectURL(target.previewUrl);
                            return prev.filter((p) => p.id !== id);
                          })
                        }
                        uploads={uploads}
                        onCancelUpload={cancelUpload}
                        onCancelAll={cancelAllUploads}
                      />
                    </div>
                  </PropertyRow>
                </div>

                {error && <p className="px-3 pbe-2 text-xs text-destructive">{error}</p>}
              </form>

              {/* Футер: AI слева, Отмена/Создать справа. */}
              {/* safe-area снизу даёт сам нижний лист (mobile-sheets.css) — здесь только 12px. */}
              <div className="flex flex-col gap-2 border-bs bg-background px-3 pbe-3 pbs-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <AiImproveButton
                    text={description}
                    projectId={aiProjectId}
                    onImproved={setDescription}
                    disabled={saving}
                    compact
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" className="h-8" onClick={onClose}>
                    Отмена
                  </Button>
                  <Button type="submit" form="task-drawer-form" size="sm" className="h-8" disabled={saving}>
                    {saving ? <Loader2 className="size-4 motion-safe:animate-spin" /> : null}
                    Создать
                  </Button>
                </div>
              </div>
            </div>

            {/* ПРАВАЯ КОЛОНКА (split): плейсхолдер — комментарии появятся после создания. */}
            {isSplit && <div aria-hidden className="w-px shrink-0 bg-border" />}
            {isSplit && (
              <div className="w-[44%] shrink-0 overflow-y-auto">
                <CommentsEmptyState
                  className="min-h-full"
                  label="Комментарии появятся после создания"
                  hint="Сначала создайте задачу — обсуждение откроется здесь."
                />
              </div>
            )}
            </div>
          </div>
        )}
    </DrawerShell>
  );
}

// =========================================================
// Comments — список + inline-edit + удаление + бокс «новый комментарий». Старые сверху,
// новые снизу (chat-style). Каждое сообщение — клик по тексту → textarea для редактирования.
// =========================================================

function TaskCommentsSection({
  projectId,
  taskId,
  // External composer (footer of TaskDrawer). When provided, the section
  // skips the inline `CommentComposer` and exposes `handleCreated` via this
  // ref so the parent's composer can push newly created comments into the list.
  onCommentCreatedRef,
  onCommentUpdatedRef,
  onCommentDeletedRef,
  canReadProject = true,
  // Дёргается один раз после первой успешной загрузки комментариев — drawer
  // использует это, чтобы скроллнуть body вниз (к последнему сообщению).
  onFirstLoad,
  // Сообщает текущее число комментариев — drawer сворачивает его в триггер «Обсуждение · N».
  onCountChange,
  // Deep-link: id комментария, к которому надо скроллнуть после загрузки (?task=X#comment-Y).
  scrollToCommentId,
  commentNavigationKey,
  // Ответ/цитата: тред просит композер ответить на коммент (с опц. выделенным фрагментом).
  onReply,
  // Задача на утверждении, а юзер её не принимает: тред read-only (сервер вернёт 409).
  frozen = false,
  // Удалённый комментарий меняет карточку задачи (счётчик, последняя активность).
  onCommentDeleted,
}: {
  projectId: string;
  taskId: string;
  canReadProject?: boolean;
  onCommentCreatedRef?: React.MutableRefObject<((c: TaskComment) => void) | null>;
  onCommentUpdatedRef?: React.MutableRefObject<((c: TaskComment) => void) | null>;
  onCommentDeletedRef?: React.MutableRefObject<((id: string) => void) | null>;
  onFirstLoad?: () => void;
  onCountChange?: (count: number) => void;
  scrollToCommentId?: string;
  commentNavigationKey?: string;
  onReply?: (commentId: string, authorName: string, quotedText: string | null) => void;
  frozen?: boolean;
  onCommentDeleted?: () => void;
}): React.ReactElement {
  const { taskRepository, projectRepository } = useContainer();
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [loading, setLoading] = useState(true);
  // members используются для @-mention пикера. Грузим вместе с комментариями.
  // Ошибка load'а members не блокирует комментарии (degrade gracefully — без пикера).
  const [members, setMembers] = useState<ProjectMember[]>([]);

  // Через ref: смена колбэка родителя не должна перечитывать комментарии.
  const onFirstLoadRef = useRef(onFirstLoad);
  useEffect(() => {
    onFirstLoadRef.current = onFirstLoad;
  });
  useEffect(() => {
    let cancelled = false;
    let sequence = 0;
    let firstLoaded = false;
    setLoading(true);
    const reload = (): void => {
      const request = ++sequence;
      void taskRepository.listComments(projectId, taskId).then(list => {
        if (cancelled || request !== sequence) return;
        setComments((prev) => {
          // Сохраняем локальные вложения (uploading: true), которые ещё догружаются в фоне,
          // чтобы SSE-эхо от createComment/uploadCommentAttachment не скрывало превью до конца загрузки.
          const uploadingByComment = new Map<string, TaskAttachment[]>();
          for (const c of prev) {
            const pendingAtts = c.attachments.filter((a) => a.uploading);
            if (pendingAtts.length > 0) uploadingByComment.set(c.id, pendingAtts);
          }
          if (uploadingByComment.size === 0) return list;
          return list.map((c) => {
            const pendingAtts = uploadingByComment.get(c.id);
            if (!pendingAtts) return c;
            const uploadedNames = new Set(c.attachments.map((a) => a.filename));
            const remaining = pendingAtts.filter((a) => !uploadedNames.has(a.filename));
            return remaining.length > 0 ? { ...c, attachments: [...c.attachments, ...remaining] } : c;
          });
        });
        if (!firstLoaded) { firstLoaded = true; onFirstLoadRef.current?.(); }
      }).catch((e: unknown) => {
        if (!cancelled && request === sequence && !firstLoaded) toast.error(`Не удалось загрузить комментарии: ${(e as Error).message}`);
      }).finally(() => {
        if (!cancelled && request === sequence) setLoading(false);
      });
    };
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ projectId?: string }>).detail;
      if (event.type === TASK_CHANGED_EVENT && detail?.projectId !== projectId) return;
      reload();
    };
    reload();
    window.addEventListener(TASK_CHANGED_EVENT, onChanged);
    window.addEventListener(REALTIME_CONNECTED_EVENT, onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(TASK_CHANGED_EVENT, onChanged);
      window.removeEventListener(REALTIME_CONNECTED_EVENT, onChanged);
    };
  }, [projectId, taskId, taskRepository]);

  // Участники для @-упоминаний — отдельно: право читать проект становится известно, когда
  // догружается полная задача, и комментарии из-за этого перечитывать незачем.
  useEffect(() => {
    let cancelled = false;
    (canReadProject ? projectRepository.listMembers(projectId) : Promise.resolve([]))
      .then((list) => {
        if (!cancelled) setMembers(list);
      })
      .catch(() => {
        /* tolerate — без members просто не показываем пикер */
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, projectRepository, canReadProject]);

  // Deep-link из письма/TG: ?task=X#comment-Y → скроллим к комментарию и подсвечиваем.
  // id приходит пропом (KanbanBoard ловит его из hash до того как очистит ?task=).
  useEffect(() => {
    if (loading || !scrollToCommentId) return undefined;
    if (!comments.some((c) => c.id === scrollToCommentId)) return undefined;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`comment-${scrollToCommentId}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('pf-comment-flash');
      window.setTimeout(() => el.classList.remove('pf-comment-flash'), 2000);
    }, 60);
    return () => window.clearTimeout(t);
  }, [loading, comments, scrollToCommentId, commentNavigationKey]);

  const handleUpdated = (updated: TaskComment): void => {
    setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleDeleted = (id: string): void => {
    setComments((prev) => prev.filter((c) => c.id !== id));
    onCommentDeleted?.();
  };

  const handleCreated = (created: TaskComment): void => {
    setComments((prev) =>
      prev.some((c) => c.id === created.id)
        ? prev.map((c) => (c.id === created.id ? created : c))
        : [...prev, created],
    );
    // Ответ или комментарий из встроенного композера — тоже сразу на виду.
    revealNewItem(`comment-${created.id}`);
  };

  // Expose for external composer (footer of TaskDrawer).
  useEffect(() => {
    if (onCommentCreatedRef) {
      onCommentCreatedRef.current = handleCreated;
      return () => {
        onCommentCreatedRef.current = null;
      };
    }
    return undefined;
  }, [onCommentCreatedRef]);
  useEffect(() => {
    if (onCommentUpdatedRef) {
      onCommentUpdatedRef.current = handleUpdated;
      return () => {
        onCommentUpdatedRef.current = null;
      };
    }
    return undefined;
  });
  useEffect(() => {
    if (onCommentDeletedRef) {
      onCommentDeletedRef.current = handleDeleted;
      return () => {
        onCommentDeletedRef.current = null;
      };
    }
    return undefined;
  });

  // Вопросы диспетчера и служебные ответы живут во вкладке LIVE. В обсуждении
  // остаются только человеческие комментарии, поэтому системный Q&A не дублируется.
  const discussionComments = comments.filter((comment) => !isRalphConversationComment(comment));

  // Сообщаем drawer'у число комментариев (после загрузки) — для триггера «Обсуждение · N».
  useEffect(() => {
    if (!loading) onCountChange?.(discussionComments.length);
  }, [loading, discussionComments.length, onCountChange]);

  return (
    <div className="space-y-4">
      {loading ? (
        <div className="space-y-2">
          <div className="h-12 pf-skeleton rounded-md bg-muted" />
          <div className="h-12 pf-skeleton rounded-md bg-muted" />
        </div>
      ) : discussionComments.length > 0 ? (
        <ul className="space-y-4">
          {discussionComments.map((c) => (
            <CommentItem
              key={c.id}
              projectId={projectId}
              taskId={taskId}
              comment={c}
              members={members}
              onCreated={handleCreated}
              onUpdated={handleUpdated}
              onDeleted={handleDeleted}
              onReply={frozen ? undefined : onReply}
              frozen={frozen}
              replyParent={
                c.replyToCommentId ? (comments.find((x) => x.id === c.replyToCommentId) ?? null) : null
              }
              onNavigateToComment={flashComment}
            />
          ))}
        </ul>
      ) : (
        // Мобайл — компактнее (иначе огромная пустота над композером); десктоп — выше/по центру.
        <CommentsEmptyState className="min-h-[180px] py-6 sm:min-h-[40vh] sm:py-10" />
      )}

      {!onCommentCreatedRef && (
        <CommentComposer
          projectId={projectId}
          taskId={taskId}
          members={members}
          onCreated={handleCreated}
          onUpdated={handleUpdated}
        />
      )}
    </div>
  );
}

// =========================================================
// New-comment composer. WYSIWYG-редактор (RichTextEditor) с встроенными @-упоминаниями
// (mention сериализуется в literal `@DisplayName` — server потом распарсит и зарегает
// notification'ы). Enter — отправка, Shift+Enter — перенос строки. Превью использует
// CommentBody (read-view идентичен сохранённому markdown).
// =========================================================

function CommentComposer({
  projectId,
  taskId,
  members,
  onCreated,
  onUpdated,
}: {
  projectId: string;
  taskId: string;
  members: readonly ProjectMember[];
  onCreated: (created: TaskComment) => void;
  onUpdated?: (updated: TaskComment) => void;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const { markAnswered } = useAwaitingReply();
  const { user: currentUser } = useCurrentUser();
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  // Адресация уведомления: пока автор не выбрал сам — дефолт сервера (руководитель).
  const notifyCandidates = useCommentNotifyCandidates(projectId, taskId);
  const defaultAudience = defaultCommentAudience(notifyCandidates.candidates, null, currentUser?.id ?? null);
  const [chosenNotify, setNotify] = useState<NotifyAudience | null>(null);
  const notify = chosenNotify ?? defaultAudience;
  const [pending, setPending] = useState<PendingFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Кандидаты в @-упоминания — все участники кроме автора.
  const mentionMembers = toMentionMembers(members.filter((m) => m.userId !== currentUser?.id));

  const addFiles = (raw: FileList | File[]): void => {
    const list = Array.from(raw);
    if (list.length === 0) return;
    // Мало файлов — разом; от порога — порциями, чтобы декод превью не фризил UI (pace.ts).
    paceAppend(list, (chunk) => {
      setPending((prev) => [
        ...prev,
        ...chunk.map((file) => ({
          id: crypto.randomUUID(),
          file,
          previewUrl: isImageFile(file.type, file.name) ? URL.createObjectURL(file) : '',
        })),
      ]);
    });
  };
  const removeFile = (id: string): void => {
    setPending((prev) => {
      prev.filter((p) => p.id === id).forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
      return prev.filter((p) => p.id !== id);
    });
  };

  const hasDragFiles = (e: DragEvent<HTMLElement>): boolean =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const handleDragEnter = (e: DragEvent<HTMLElement>): void => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragOver(true);
  };
  const handleDragOver = (e: DragEvent<HTMLElement>): void => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!dragOver) setDragOver(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLElement>): void => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setDragOver(false);
    }
  };
  const handleDrop = (e: DragEvent<HTMLElement>): void => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragOver(false);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length > 0) addFiles(dropped);
  };

  const submit = async (): Promise<void> => {
    const trimmed = body.trim();
    const sentFiles = pending;
    // Разрешаем отправку, если есть текст ИЛИ вложения.
    if ((trimmed.length === 0 && sentFiles.length === 0) || submitting) return;
    setSubmitting(true);
    let created: TaskComment;
    try {
      created = await taskRepository.createComment(projectId, taskId, trimmed, notify, {
        attachmentCount: sentFiles.length,
      });
    } catch (e) {
      toast.error(`Не удалось отправить: ${(e as Error).message}`);
      setSubmitting(false);
      return;
    }

    markAnswered(taskId);
    setBody('');
    setPending([]);
    setSubmitting(false);

    const attachmentMap = new Map<string, TaskAttachment>(
      sentFiles.map((pf) => [
        pf.id,
        {
          ...localPreviewAttachment({
            id: pf.id,
            filename: pf.file.name,
            mimeType: pf.file.type,
            sizeBytes: pf.file.size,
            url: pf.previewUrl,
          }),
          taskId,
          uploading: true,
          uploadProgress: 0,
        },
      ]),
    );
    onCreated({ ...created, attachments: [...attachmentMap.values()] });

    const publish = (): void => {
      onUpdated?.({ ...created, attachments: [...attachmentMap.values()] });
    };

    if (sentFiles.length > 0) {
      await runFilesLimited(sentFiles, async (pf) => {
        try {
          const saved = await taskRepository.uploadCommentAttachment(
            projectId,
            taskId,
            created.id,
            pf.file,
            (loaded, total) => {
              const cur = attachmentMap.get(pf.id);
              if (!cur) return;
              const progress = total > 0 ? Math.round((loaded / total) * 100) : 0;
              attachmentMap.set(pf.id, { ...cur, uploadProgress: progress });
              publish();
            },
          );
          attachmentMap.set(pf.id, saved);
          if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
          publish();
        } catch (err) {
          attachmentMap.delete(pf.id);
          publish();
          setPending((prev) => [...prev, pf]);
          toast.error(`Не удалось загрузить ${pf.file.name}: ${(err as Error).message}`);
        }
      });
    }
  };

  return (
    <div
      data-pf-comment-composer
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'pf-field-capsule relative rounded-2xl bg-muted transition-shadow focus-within:ring-2 focus-within:ring-ring/25',
        dragOver && 'ring-2 ring-primary bg-primary/[0.05]',
      )}
    >
      {preview ? (
        <div className="min-h-[2.75rem] px-3 py-2">
          {body.trim().length > 0 ? (
            <CommentBody body={body} />
          ) : (
            <p className="text-sm text-muted-foreground/70">Нечего показывать</p>
          )}
        </div>
      ) : (
        <Suspense fallback={<div className="min-h-[2.75rem] px-3 py-2 text-sm">{body}</div>}>
          <RichTextEditor
            variant="comment"
            value={body}
            onChange={setBody}
            onSubmit={() => void submit()}
            members={mentionMembers}
            onPasteFiles={addFiles}
            disabled={submitting}
            placeholder="Комментарий…"
            className="min-h-[2.75rem] px-3 py-2 text-sm"
          />
        </Suspense>
      )}
      <div className="absolute end-1.5 inset-bs-1.5 flex gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="group/at size-8"
          onClick={() => fileInputRef.current?.click()}
          disabled={submitting}
          aria-label="Прикрепить файл"
        >
          <Paperclip className="size-4 motion-safe:transition-transform duration-150 group-hover/at:-rotate-12 group-hover/at:scale-110" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="group/send size-8 text-primary hover:text-primary disabled:text-muted-foreground"
          onClick={() => void submit()}
          disabled={submitting || (body.trim().length === 0 && pending.length === 0)}
          aria-label="Отправить"
        >
          {submitting ? (
            <Loader2 className="size-4 motion-safe:animate-spin" />
          ) : (
            <Send className="size-4 motion-safe:transition-transform duration-150 group-hover/send:-translate-y-0.5 group-hover/send:translate-x-0.5 group-active/send:scale-90" />
          )}
        </Button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {pending.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pbe-1.5">
          {pending.map((pf) => (
            <span
              key={pf.id}
              className="inline-flex items-center gap-1 rounded-md bg-background/70 py-0.5 ps-1.5 pe-1 text-2xs"
            >
              {pf.previewUrl ? (
                <img src={pf.previewUrl} alt="" decoding="async" loading="lazy" className="size-4 rounded object-cover" />
              ) : (
                <FileText className="size-3.5 text-muted-foreground" />
              )}
              <span className="max-w-[120px] truncate">{pf.file.name}</span>
              <button
                type="button"
                onClick={() => removeFile(pf.id)}
                className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
                aria-label="Убрать"
              >
                <Trash2 className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 px-3 pbe-1.5 text-2xs">
        <button
          type="button"
          onClick={() => setPreview(false)}
          className={cn('transition-colors', preview ? 'text-muted-foreground hover:text-foreground' : 'font-medium text-foreground')}
        >
          Написать
        </button>
        <button
          type="button"
          onClick={() => setPreview(true)}
          className={cn('transition-colors', preview ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
          Превью
        </button>
        <div className="ms-auto">
          <NotifyAudienceControl
            candidates={notifyCandidates.candidates}
            failed={notifyCandidates.failed}
            defaultAudience={defaultAudience}
            value={notify}
            onChange={setNotify}
            disabled={submitting}
          />
        </div>
      </div>
    </div>
  );
}

const COMMENT_TIME_FORMATTER = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatCommentTime(date: Date): string {
  return COMMENT_TIME_FORMATTER.format(date);
}

// Маппинг agent_name → читаемые имя + модель (рендерятся раздельно: имя — акцентом,
// модель — приглушённо, как в Notion). Default — диспетчер (исторически 99% автокомментов).
// Расширяется без deploy backend'а — новые worker'ы добавлять сюда.
function agentMeta(agentName: string | null): { name: string; sub: string } {
  switch (agentName) {
    case 'ralph-worker':
      return { name: 'Воркер', sub: 'GPT · codex' };
    case 'ralph-grillme':
      return { name: 'Grillme-агент', sub: 'GPT · codex' };
    case 'ralph-verify':
      return { name: 'Верификатор', sub: 'GPT · codex' };
    case 'telegram-composer':
      return { name: 'Конструктор задач', sub: 'Telegram' };
    case 'ralph-dispatcher':
    case null:
      return { name: 'Диспетчер', sub: 'Ralph · GPT' };
    default:
      // Forward-compat: незнакомое имя — generic с показом raw-имени.
      return { name: 'Агент', sub: agentName };
  }
}

function CommentItem({
  projectId,
  taskId,
  comment,
  members,
  onCreated,
  onUpdated,
  onDeleted,
  onReply,
  replyParent,
  onNavigateToComment,
  frozen = false,
}: {
  projectId: string;
  taskId: string;
  comment: TaskComment;
  // Участники проекта — для резолва автора комментария по ownerUserId (имя + аватар).
  members: readonly ProjectMember[];
  onCreated?: (created: TaskComment) => void;
  onUpdated: (updated: TaskComment) => void;
  onDeleted: (id: string) => void;
  // Ответ/цитата (db/080).
  onReply?: (commentId: string, authorName: string, quotedText: string | null) => void;
  replyParent?: TaskComment | null;
  onNavigateToComment?: (commentId: string, quotedText?: string | null) => void;
  // Задача на утверждении и юзер её не принимает: правка/удаление коммента вернут 409,
  // поэтому ряд действий не рисуем вовсе. Читать тред при этом можно.
  frozen?: boolean;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<TaskAttachment | null>(null);

  const enterEdit = (): void => {
    setDraft(comment.body);
    setEditing(true);
  };
  const cancel = (): void => {
    setDraft(comment.body);
    setEditing(false);
  };

  const save = async (): Promise<void> => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      toast.error('Комментарий не может быть пустым');
      return;
    }
    if (trimmed === comment.body.trim()) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await taskRepository.updateComment(projectId, taskId, comment.id, trimmed);
      // Сервер на update возвращает комментарий без вложений — сохраняем текущие.
      onUpdated({ ...updated, attachments: comment.attachments });
      setEditing(false);
    } catch (e) {
      toast.error(`Не удалось сохранить: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!window.confirm('Удалить комментарий?')) return;
    try {
      await taskRepository.deleteComment(projectId, taskId, comment.id);
      onDeleted(comment.id);
    } catch (e) {
      toast.error(`Не удалось удалить: ${(e as Error).message}`);
    }
  };

  // Esc внутри редактора → отмена правки (capture на обёртке, редактор Esc не отдаёт).
  const handleWrapperKeyDownCapture = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };
  // Кандидаты в @-упоминания — все участники кроме автора этого комментария.
  const mentionMembers = toMentionMembers(members.filter((m) => m.userId !== comment.ownerUserId));

  const isEdited = comment.updatedAt.getTime() - comment.createdAt.getTime() > 1500;
  // Автор резолвится по ownerUserId через участников проекта (в совместных проектах
  // комментарии пишут разные люди). Фолбэк — текущий юзер (свой коммент в inbox,
  // где members может не успеть загрузиться) или «—» для вышедших из проекта.
  const { user } = useCurrentUser();
  const isAgent = comment.actorKind === 'agent';
  const isSystem = comment.actorKind === 'system';
  const author = members.find((m) => m.userId === comment.ownerUserId)?.user ?? null;
  const displayName =
    author?.displayName ??
    (user && comment.ownerUserId === user.id ? user.displayName : '—');
  const avatarUrl =
    author?.avatarUrl ?? (user && comment.ownerUserId === user.id ? user.avatarUrl : null);
  const initials = getInitials(displayName);

  // Имя автора родительского коммента — для баннера «в ответ …» (db/080).
  const replyParentName = replyParent
    ? (members.find((m) => m.userId === replyParent.ownerUserId)?.user.displayName ??
      (user && replyParent.ownerUserId === user.id ? user.displayName : '—'))
    : null;
  // Клик «Ответить»: если внутри тела ЭТОГО коммента есть выделение — берём его как цитату.
  const handleReplyClick = (): void => {
    const sel = window.getSelection();
    const text = sel && !sel.isCollapsed ? sel.toString().trim() : '';
    const within = !!(
      sel &&
      sel.anchorNode &&
      bodyRef.current &&
      bodyRef.current.contains(sel.anchorNode)
    );
    onReply?.(comment.id, displayName, within && text ? text : null);
  };

  // Телефон: свайп вправо — ответить, долгое нажатие — меню действий (ряд кнопок у имени
  // на тач-экранах скрыт, как в Telegram/Claude). Замороженный тред жестов не принимает.
  const [menuOpen, setMenuOpen] = useState(false);
  const gestures = useCommentGestures({
    onReply: onReply && !frozen ? handleReplyClick : undefined,
    onLongPress: frozen ? undefined : () => setMenuOpen(true),
    disabled: editing,
  });

  // Лента без линий (как в приложении Claude): ни рамок, ни линии-коннектора между
  // аватарами — комментарии разделяет только воздух space-y-4.
  return (
    <li
      id={`comment-${comment.id}`}
      className={cn(
        'group relative flex scroll-mbs-4 items-start gap-3 [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
        // Snap back smoothly after release; while the finger drags, the row follows 1:1.
        gestures.offset === 0 && 'motion-safe:transition-[translate] motion-safe:duration-200',
      )}
      {...gestures.handlers}
      style={gestures.offset ? { translate: `${gestures.offset}px 0` } : undefined}
    >
      {gestures.offset > 0 && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute -start-9 inset-bs-1 grid size-7 place-items-center rounded-full text-muted-foreground transition-colors',
            gestures.armed && 'bg-primary text-primary-foreground',
          )}
          style={{ opacity: Math.min(1, gestures.offset / 56) }}
        >
          <Reply className="size-3.5" />
        </span>
      )}
      {isAgent ? (
        // Avatar заменён на «✻»-плашку — иконка Claude в peach-кружке, не путается с
        // юзер-аватаром Denis (он был источником путаницы в исходном issue).
        <div
          className="flex size-7 shrink-0 items-center justify-center rounded-full"
          style={{ background: 'var(--claude-peach)' }}
        >
          <ClaudeIcon className="pf-claude-agent-icon" />
        </div>
      ) : (
        <Avatar className="size-7 shrink-0">
          {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
          <AvatarFallback className="text-[10px]">{initials}</AvatarFallback>
        </Avatar>
      )}
      <div className="min-w-0 flex-1">
        {/* Шапка строки коммента — высотой с аватар (min-h-7, items-center), чтобы ник/
            время были по центру относительно аватара (раньше items-baseline «ронял» аву). */}
        <div className="flex min-h-7 items-center gap-2">
          {/* Телефон: имя и время — в две строки (время под именем). В одну строку рядом
              с кнопками действий имя резалось до «Денис В…», а время переносилось. */}
          <div className="flex min-w-0 items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-0">
          {isAgent ? (
            // Notion-style: плоский комментарий без тонированной плиты; идентичность
            // агента — peach-аватар ✻ + имя цветом Claude + модель приглушённо.
            <span className="flex min-w-0 max-w-full items-baseline gap-1.5">
              <span className="pf-claude-agent-title truncate">
                {agentMeta(comment.agentName).name}
              </span>
              <span className="truncate text-2xs text-muted-foreground/70">
                {agentMeta(comment.agentName).sub}
              </span>
            </span>
          ) : isSystem ? (
            <span className="truncate rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">
              Система
            </span>
          ) : (
            <span className="max-w-full truncate text-sm font-medium">{displayName}</span>
          )}
          <span className="whitespace-nowrap text-2xs text-muted-foreground/70">
            {formatCommentTime(comment.createdAt)}
            {isEdited && <span className="ms-1 opacity-70">· изменён</span>}
          </span>
          {mergedFromCaption(comment.mergedFromLabel) && (
            <span className="max-w-full truncate text-2xs text-muted-foreground" title={mergedFromCaption(comment.mergedFromLabel) ?? undefined}>
              {mergedFromCaption(comment.mergedFromLabel)}
            </span>
          )}
          </div>
          {/* Действия — ровный ряд size-6 кнопок (карандаш + три точки). Удаление
              переехало в меню три-точки. Native title — подпись при наведении.
              На задаче в очереди приёмки ряда нет: тред заморожен.
              На сенсорных экранах наведения нет: ряд виден всегда (раньше кнопки были
              прозрачными, но нажимались и занимали место у имени), на телефоне — 40px. */}
          <div
            className={cn(
              'ms-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100',
              frozen && 'hidden',
            )}
          >
            {onReply && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 [@media(hover:none)]:hidden"
                // onMouseDown (не onClick): успеваем считать выделение ДО его схлопывания.
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleReplyClick();
                }}
                aria-label="Ответить"
                title="Ответить (выдели текст для цитаты)"
              >
                <Reply className="size-3 max-sm:size-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 [@media(hover:none)]:hidden"
              onClick={enterEdit}
              aria-label="Редактировать"
              title="Редактировать"
            >
              <Pencil className="size-3 max-sm:size-4" />
            </Button>
            <CommentActionsMenu
              projectId={projectId}
              taskId={taskId}
              comment={comment}
              onDelete={() => void remove()}
              onReply={onReply ? handleReplyClick : undefined}
              onEdit={enterEdit}
              menuOpen={menuOpen}
              onMenuOpenChange={setMenuOpen}
              // Тач: кнопка невидима (меню открывает долгое нажатие), но остаётся якорем.
              triggerClassName="[@media(hover:none)]:pointer-events-none [@media(hover:none)]:size-px [@media(hover:none)]:overflow-hidden"
            />
          </div>
        </div>
        {/* Баннер «в ответ …» (db/080): клик → прокрутка+подсветка исходного коммента
            (и точечно — процитированного фрагмента). Приятная заливка. */}
        {comment.replyToCommentId && (
          <button
            type="button"
            onClick={() => onNavigateToComment?.(comment.replyToCommentId as string, comment.quotedText)}
            className="mbs-1 flex max-w-full items-center gap-1.5 rounded-lg bg-primary/[0.07] px-2 py-1 text-start text-xs text-muted-foreground transition-colors hover:bg-primary/[0.12]"
            title="Перейти к исходному комментарию"
          >
            <CornerDownRight className="size-3 shrink-0 text-primary/70" />
            <span className="truncate">
              в ответ <span className="font-medium text-foreground/80">{replyParentName ?? '…'}</span>
              {comment.quotedText ? <span className="text-muted-foreground/80">: «{comment.quotedText}»</span> : null}
            </span>
          </button>
        )}
        {editing ? (
          // WYSIWYG-правка комментария. Enter — сохранить, Shift+Enter — перенос,
          // Esc — отмена (capture). blur-save с no-op-guard внутри save() (если не менялось).
          <div className="mbs-0.5" onKeyDownCapture={handleWrapperKeyDownCapture}>
            <Suspense fallback={<div className="text-sm leading-snug">{draft}</div>}>
              <RichTextEditor
                variant="comment"
                value={draft}
                onChange={setDraft}
                onSubmit={() => void save()}
                onBlur={() => void save()}
                members={mentionMembers}
                autoFocus
                disabled={saving}
                className="text-sm leading-snug"
              />
            </Suspense>
          </div>
        ) : (
          <div className="mbs-0.5" ref={bodyRef}>
            <CommentBody body={comment.body} />
          </div>
        )}
        <CommentAcknowledgement projectId={projectId} comment={comment} />
        <CommentAttachments attachments={comment.attachments} onPreview={setPreview} />
      </div>
      <AttachmentLightbox
        attachment={preview}
        attachments={comment.attachments}
        onClose={() => setPreview(null)}
        replyAuthorName={displayName !== '—' ? displayName : undefined}
        onAttachToDraft={
          !frozen && user
            ? (annotatedFile) => {
                onReply?.(comment.id, displayName, null);
                appendCommentDraftFiles(
                  commentDraftKey(user.id, projectId, taskId),
                  [annotatedFile],
                );
              }
            : undefined
        }
        onReplyWithImage={
          !frozen
            ? async (annotatedFile, commentText) => {
                const notify: NotifyAudience =
                  comment.ownerUserId && comment.ownerUserId !== user?.id
                    ? { mode: 'selected', userIds: [comment.ownerUserId] }
                    : { mode: 'none' };
                const created = await taskRepository.createComment(
                  projectId,
                  taskId,
                  commentText.trim(),
                  notify,
                  {
                    replyToCommentId: comment.id,
                    quotedText: null,
                    attachmentCount: 1,
                  },
                );
                const tempId = crypto.randomUUID();
                const previewUrl = URL.createObjectURL(annotatedFile);
                const tempAtt: TaskAttachment = {
                  ...localPreviewAttachment({
                    id: tempId,
                    filename: annotatedFile.name,
                    mimeType: annotatedFile.type,
                    sizeBytes: annotatedFile.size,
                    url: previewUrl,
                  }),
                  taskId,
                  uploading: true,
                  uploadProgress: 0,
                };
                onCreated?.({ ...created, attachments: [tempAtt] });
                try {
                  const saved = await taskRepository.uploadCommentAttachment(
                    projectId,
                    taskId,
                    created.id,
                    annotatedFile,
                    (loaded, total) => {
                      const progress = total > 0 ? Math.round((loaded / total) * 100) : 0;
                      onUpdated({
                        ...created,
                        attachments: [{ ...tempAtt, uploadProgress: progress }],
                      });
                    },
                  );
                  onUpdated({ ...created, attachments: [saved] });
                } finally {
                  URL.revokeObjectURL(previewUrl);
                }
              }
            : undefined
        }
      />
    </li>
  );
}


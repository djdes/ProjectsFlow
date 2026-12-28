import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, ChevronDown, Copy, FileText, Flag, Hash, Inbox, Plus, RotateCcw, UserRound, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/i18n/runtime';
import type { DuplicateTaskCandidate } from '@/domain/semantic-search/SemanticSearch';
import { STATUS_LABEL } from '@/presentation/components/tasks/statusLabels';
import { useEdgeFade } from '@/presentation/components/layout/EdgeFadeScroller';
import { parseQuickTask, stripQuickTaskTokens, type QuickTaskTokenKind } from '@/domain/task/quickTaskSyntax';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { useContainer } from '@/infrastructure/di/container';
import { useFocusedInbox } from '@/presentation/hooks/FocusedInboxProvider';
import { useProjects } from '@/presentation/hooks/useProjects';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import {
  extractClipboardFiles,
  isImageMime,
} from '@/presentation/components/attachments/files';
import { RalphModeSelect } from '@/presentation/components/tasks/RalphMode';
import { RunModeSelect } from '@/presentation/components/tasks/RunMode';
import { AssigneeSelect } from '@/presentation/components/tasks/AssigneeSelect';
import { DeadlinePicker } from '@/presentation/components/tasks/DeadlinePicker';
import { PrioritySelect } from '@/presentation/components/tasks/PrioritySelect';
import { TaskRecurrenceSelect } from '@/presentation/components/tasks/TaskRecurrenceSelect';
import { TaskTemplatePicker } from '@/presentation/components/tasks/TaskTemplatePicker';
import { TaskTypeSelect } from '@/presentation/components/tasks/TaskTypeSelect';
import { AiComposeDialog } from '@/presentation/components/ai/AiComposeDialog';
import type { RichTextEditorHandle } from '@/presentation/components/editor/RichTextEditor';
import type { RalphMode, RunMode, TaskPriority, TaskType } from '@/domain/task/Task';
import { recurrenceAnchorDate, type TaskRecurrence } from '@/domain/task/TaskRecurrence';
import type { WorkspaceTaskTemplate } from '@/domain/task/WorkspaceTaskTemplate';
import { getTaskCreationDeadline } from '@/domain/task/defaultTaskDeadline';

// Tiptap-редактор грузим лениво (тяжёлый chunk) — как в композере/окне задачи.
const RichTextEditor = lazy(() =>
  import('@/presentation/components/editor/RichTextEditor').then((m) => ({
    default: m.RichTextEditor,
  })),
);

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Текст новой задачи заранее («Поделиться → ProjectsFlow»).
  initialDescription?: string | null;
};

type PendingFile = { id: string; file: File; previewUrl: string };

// Снимок незавершённого черновика для «Восстановить». Держим в памяти (окно смонтировано
// постоянно провайдером), т.к. File-объекты/blob-превью картинок не сериализуются. Живёт
// в рамках сессии страницы (до reload) — достаточно для «закрыл → снова открыл».
type DraftStash = {
  description: string;
  projectId: string | null;
  ralphMode: RalphMode;
  assigneeUserId: string | null;
  deadline: string | null;
  priority: TaskPriority | null;
  taskType: TaskType | null;
  recurrence: TaskRecurrence | null;
  pending: PendingFile[];
  inlineImages: [string, File][];
};

// Sentinel для пункта «Без проекта» в radio-группе (radix требует строковое value).
const INBOX_VALUE = '__inbox__';

// Персистентный черновик (localStorage) — переживает перезагрузку страницы, в отличие от
// in-memory stashRef (тот держит ещё и файлы/inline-картинки, но живёт только до reload).
// Сохраняем только сериализуемые поля; File-объекты/blob-превью не кладём.
const DRAFT_KEY = 'pf_new_task_draft';
type PersistedDraft = {
  description: string;
  projectId: string | null;
  ralphMode: RalphMode;
  assigneeUserId: string | null;
  deadline: string | null;
  priority: TaskPriority | null;
  // Optional: черновики, сохранённые до шаблонов и повтора, этих полей не знают.
  taskType?: TaskType | null;
  recurrence?: TaskRecurrence | null;
};
function readDraft(): PersistedDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as PersistedDraft & { delegateUserId?: string | null };
    return typeof d?.description === 'string'
      ? { ...d, assigneeUserId: d.assigneeUserId ?? d.delegateUserId ?? null }
      : null;
  } catch {
    return null;
  }
}
function writeDraft(d: PersistedDraft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* quota / приватный режим — просто не персистим */
  }
}
function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

// BUG E (пункт 2): персистентный черновик хранит только `description` — сами File-объекты
// вставленных скринов живут в inlineImagesRef и НЕ переживают перезагрузку страницы. Blob-URL
// тоже умирает при reload (браузер их не восстанавливает), поэтому figure-ноды с `blob:`-src
// в восстановленном описании — заведомо мёртвые ссылки без шанса на повторную загрузку.
// Вычищаем их из текста (сама картинка потеряна безвозвратно — файла для перезалива больше
// нет), а не оставляем как надгробие. Возвращаем ещё и признак «что-то вычистили» — под это
// показываем тост.
const DEAD_BLOB_FIGURE_RE = /\n?<figure data-figure-image><img src="blob:[^"]*" alt="" \/><\/figure>\n?/g;
function stripDeadBlobFigures(description: string): { text: string; removed: boolean } {
  let removed = false;
  const text = description.replace(DEAD_BLOB_FIGURE_RE, () => {
    removed = true;
    return '\n';
  });
  return { text: text.trim(), removed };
}

const QUICK_TOKEN_ICON: Record<QuickTaskTokenKind, typeof CalendarDays> = {
  deadline: CalendarDays,
  assignee: UserRound,
  priority: Flag,
  project: Hash,
};

// «чт, 19 нояб.» — срок в чипе быстрого ввода.
function formatQuickDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
}

// Глобальное окно создания задачи (кнопка «Создать задачу» в левой панели). Как окно
// создания по проекту: Tiptap rich-редактор (форматирование по выделению, WYSIWYG,
// вставка картинок), плюсики «+ Подзадача»/«+ Файл», ряд icon-контролов (Приоритет,
// Дедлайн, Ответственный), внизу — выбор проекта (Входящие/проект) + RalphMode + AI + Submit.
// Файлы — chips над редактором; drag&drop и Ctrl+V на форме кладут их в аттачи.
export function AddTaskDialog({ open, onOpenChange, initialDescription = null }: Props): React.ReactElement {
  const navigate = useNavigate();
  const { taskRepository, projectRepository, semanticSearchRepository } = useContainer();
  const { user } = useCurrentUser();
  const { data: projects } = useProjects();
  const [description, setDescription] = useState('');
  const { defaultAssigneeUserId, creationFilters } = useFocusedInbox();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [ralphMode, setRalphMode] = useState<RalphMode>('normal');
  // Режим запуска воркера (spec §5): по умолчанию «Обычное изменение».
  const [runMode, setRunMode] = useState<RunMode>('quick');
  const [assigneeUserId, setAssigneeUserId] = useState<string | null>(user?.id ?? null);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [initialDeadline, setInitialDeadline] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const [priority, setPriority] = useState<TaskPriority | null>(null);
  // Тип и повтор задаёт шаблон (db/187); повтор можно выбрать и вручную в панели.
  const [taskType, setTaskType] = useState<TaskType | null>(null);
  const [recurrence, setRecurrence] = useState<TaskRecurrence | null>(null);
  const [saving, setSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateTaskCandidate[]>([]);
  const [dismissedDuplicates, setDismissedDuplicates] = useState(false);
  const [attachToolsFade, toolsFadeProps] = useEdgeFade();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Tiptap-редактор: ref для «+ Подзадача» (вставка чек-пункта + фокус). Форма — для
  // программного submit по Ctrl/Cmd+Enter из редактора.
  const editorRef = useRef<RichTextEditorHandle>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Inline-скрины: blob-URL превью в редакторе → File. Реальная загрузка отложена до
  // создания задачи (в handleSubmit blob-URL'ы заменяются на URL вложений). Как в TaskDrawer.
  const inlineImagesRef = useRef<Map<string, File>>(new Map());
  // Отложенный черновик прошлого закрытия (для кнопки «Восстановить»). Blob'ы этого снимка
  // НЕ ревокаем на закрытии — они нужны для превью восстановленных картинок/файлов.
  const stashRef = useRef<DraftStash | null>(null);
  const [hasStash, setHasStash] = useState(false);
  // autoFocus редактора — только на desktop (на мобильных клавиатура перекрывает диалог).
  const isCoarsePointer =
    typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  // Есть ли что сохранять в черновик (для «Восстановить»). Inline-картинки не проверяем
  // отдельно: их blob-URL всегда попадает в markdown описания → description непустой (и это
  // render-safe — без чтения ref во время рендера).
  const hasContent = (): boolean =>
    description.trim() !== '' ||
    pending.length > 0 ||
    deadline !== initialDeadline ||
    priority !== null ||
    taskType !== null ||
    recurrence !== null;

  // Освободить blob-URL'ы снимка и забыть его.
  const discardStash = (): void => {
    clearDraft(); // персистентный черновик тоже сбрасываем
    const s = stashRef.current;
    if (!s) return;
    s.pending.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
    s.inlineImages.forEach(([blobUrl]) => URL.revokeObjectURL(blobUrl));
    stashRef.current = null;
  };

  // Снять снимок текущего черновика (при закрытии окна пользователем). blob'ы НЕ ревокаем —
  // они переходят «во владение» снимка.
  const snapshotToStash = (): void => {
    if (!hasContent()) return;
    discardStash(); // старый снимок больше не нужен
    stashRef.current = {
      description,
      projectId,
      ralphMode,
      assigneeUserId,
      deadline,
      priority,
      taskType,
      recurrence,
      pending: [...pending],
      inlineImages: [...inlineImagesRef.current.entries()],
    };
    // Персистим сериализуемую часть — переживёт перезагрузку страницы (файлы/картинки — нет).
    writeDraft({ description, projectId, ralphMode, assigneeUserId, deadline, priority, taskType, recurrence });
  };

  // Закрытие пользователем (Esc / клик вне / крестик / «Отмена»): сохраняем черновик.
  const handleUserClose = (): void => {
    snapshotToStash();
    onOpenChange(false);
  };

  // «Восстановить»: возвращаем прошлый черновик со всеми параметрами и картинками.
  const handleRestore = (): void => {
    const s = stashRef.current;
    if (s) {
      // In-session снимок: восстанавливаем ВСЁ, включая файлы и inline-картинки.
      setDescription(s.description);
      setProjectId(s.projectId);
      setRalphMode(s.ralphMode);
      setAssigneeUserId(s.assigneeUserId ?? user?.id ?? null);
      setDeadline(s.deadline);
      setPriority(s.priority);
      setTaskType(s.taskType);
      setRecurrence(s.recurrence);
      setPending(s.pending);
      inlineImagesRef.current = new Map(s.inlineImages);
      stashRef.current = null; // blob'ы теперь снова «живые» в форме — не ревокаем
    } else {
      // После перезагрузки остался только персистентный черновик (без файлов/картинок) —
      // вставленные скрины в нём уже мёртвые blob-ссылки (пункт 2, файла для перезалива нет).
      const d = readDraft();
      if (!d) return;
      const { text: cleanedDescription, removed } = stripDeadBlobFigures(d.description);
      setDescription(cleanedDescription);
      setProjectId(d.projectId);
      setRalphMode(d.ralphMode);
      setAssigneeUserId(d.assigneeUserId ?? user?.id ?? null);
      setDeadline(d.deadline);
      setPriority(d.priority);
      setTaskType(d.taskType ?? null);
      setRecurrence(d.recurrence ?? null);
      if (removed) {
        toast.warning('Вставленные картинки не сохранились в черновике — вставьте их заново.');
      }
    }
    clearDraft();
    setHasStash(false);
  };

  useEffect(() => {
    if (wasOpenRef.current === open) return;
    wasOpenRef.current = open;
    if (open) {
      setHasStash(stashRef.current !== null || readDraft() !== null);
      setProjectId(creationFilters.projectId);
      setAssigneeUserId(defaultAssigneeUserId ?? user?.id ?? null);
      const defaultDeadline = getTaskCreationDeadline(creationFilters.due);
      setInitialDeadline(defaultDeadline);
      setDeadline(defaultDeadline);
      if (initialDescription) setDescription(initialDescription);
      return;
    }
    // Files belong to the stashed draft until restoration or explicit discard.
    setDescription('');
    setProjectId(null);
    setRalphMode('normal');
    setRunMode('quick');
    setAssigneeUserId(null);
    setDeadline(null);
    setPriority(null);
    setTaskType(null);
    setRecurrence(null);
    setError(null);
    setDragActive(false);
    setPending([]);
    setDuplicates([]);
    setDismissedDuplicates(false);
    inlineImagesRef.current = new Map();
  }, [open, user?.id, defaultAssigneeUserId, creationFilters, initialDescription]);

  // Быстрый ввод одной строкой: «завтра @Денис сверстать лендинг !высокий #Сайт». Участники
  // пространства — кандидаты для «@», грузим при открытии окна.
  const [quickMembers, setQuickMembers] = useState<{ id: string; label: string }[]>([]);
  const [ignoredTokens, setIgnoredTokens] = useState<ReadonlySet<QuickTaskTokenKind>>(() => new Set());
  useEffect(() => {
    if (!open) {
      setIgnoredTokens(new Set());
      return;
    }
    let cancelled = false;
    projectRepository
      .listSharedMembers()
      .then((list) => {
        if (!cancelled) setQuickMembers(list.map((m) => ({ id: m.id, label: m.displayName })));
      })
      .catch(() => {
        /* без списка «@имя» просто не распознаётся */
      });
    return () => {
      cancelled = true;
    };
  }, [open, projectRepository]);

  // При открытии этого окна закрываем inline-композер на доске (единая поверхность
  // создания — см. KanbanBoard). Слушатель — в KanbanBoard.
  useEffect(() => {
    if (open) window.dispatchEvent(new CustomEvent('pf:close-inline-composer'));
  }, [open]);

  // AssigneeSelect validates membership after a project change. A valid manual
  // choice or restored draft must not be overwritten by a default-setting effect.

  const addFiles = (raw: FileList | File[]): void => {
    const list = Array.from(raw);
    if (list.length === 0) return;
    setPending((prev) => [
      ...prev,
      ...list.map((file) => ({
        id: crypto.randomUUID(),
        file,
        previewUrl: isImageMime(file.type) ? URL.createObjectURL(file) : '',
      })),
    ]);
  };

  // Вставка картинки в текст (inline-блок): показываем сразу blob-превью, реальную загрузку
  // откладываем до создания задачи (см. handleSubmit). Задача ещё не существует.
  const uploadImageInline = async (
    file: File,
    onProgress: (pct: number) => void,
  ): Promise<string | null> => {
    const blobUrl = URL.createObjectURL(file);
    inlineImagesRef.current.set(blobUrl, file);
    onProgress(100);
    return blobUrl;
  };

  const removeFile = (id: string): void => {
    setPending((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handlePaste = (e: ClipboardEvent<HTMLFormElement>): void => {
    const files = extractClipboardFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    addFiles(files);
  };

  // Реагируем ТОЛЬКО на перетаскивание файлов извне. Внутренний drag блока (ручка-«6 точек»
  // в редакторе) тоже даёт dragover на форме — без этого гейта подсветка-рамка включалась и
  // не гасла при перестановке абзацев. У файлового drag в dataTransfer.types есть 'Files'.
  const isFileDrag = (e: DragEvent<HTMLFormElement>): boolean =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const handleDragOver = (e: DragEvent<HTMLFormElement>): void => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    setDragActive(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLFormElement>): void => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    setDragActive(false);
  };
  const handleDrop = (e: DragEvent<HTMLFormElement>): void => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  };

  // Только реальные проекты — inbox выбирается пунктом «Без проекта».
  const realProjects = useMemo(() => (projects ?? []).filter((p) => !p.isInbox), [projects]);
  const inboxProjectId = useMemo(
    () => (projects ?? []).find((p) => p.isInbox)?.id ?? null,
    [projects],
  );

  const trimmed = description.trim();
  const quick = useMemo(
    () =>
      parseQuickTask(trimmed, new Date(), {
        members: quickMembers,
        projects: realProjects.filter((p) => p.status !== 'archived').map((p) => ({ id: p.id, name: p.name })),
      }),
    [trimmed, quickMembers, realProjects],
  );
  const quickTokens = quick.tokens.filter((t) => !ignoredTokens.has(t.kind));
  const useToken = (kind: QuickTaskTokenKind): boolean => quickTokens.some((t) => t.kind === kind);
  // Что уйдёт в задачу: распознанное в строке важнее значений по умолчанию в контролах.
  const finalProjectId = (useToken('project') && quick.project?.id) || projectId;
  const finalAssigneeUserId = (useToken('assignee') && quick.assignee?.id) || assigneeUserId;
  const finalDeadline = (useToken('deadline') && quick.deadline) || deadline;
  const finalPriority = (useToken('priority') && quick.priority) || priority;
  const disabled = saving || trimmed.length === 0 || finalAssigneeUserId === null;
  const selectedName =
    finalProjectId === null
      ? 'Без проекта (Входящие)'
      : (realProjects.find((p) => p.id === finalProjectId)?.name ?? 'Без проекта (Входящие)');
  // Ручной выбор в контроле важнее слова в строке: чип этого поля гаснет.
  const ignoreToken = (kind: QuickTaskTokenKind): void => {
    if (quick.tokens.some((t) => t.kind === kind)) setIgnoredTokens((prev) => new Set(prev).add(kind));
  };

  // Проверка возможных дубликатов (600 мс debounce, от 20 символов чистого текста).
  const duplicateProjectId = finalProjectId ?? inboxProjectId;
  const duplicateQueryText = useMemo(
    () =>
      stripQuickTaskTokens(trimmed, quick, ignoredTokens)
        .replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    [trimmed, quick, ignoredTokens],
  );

  useEffect(() => {
    if (!open || !duplicateProjectId || duplicateQueryText.length < 20) {
      setDuplicates([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void semanticSearchRepository
        .checkDuplicates(duplicateProjectId, duplicateQueryText, 4)
        .then((found) => {
          if (cancelled) return;
          setDuplicates(found);
          if (found.length > 0) setDismissedDuplicates(false);
        })
        .catch(() => {
          if (!cancelled) setDuplicates([]);
        });
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, duplicateProjectId, duplicateQueryText, semanticSearchRepository]);

  // Шаблон заполняет то, что в нём сохранено: текст с чеклистом, приоритет, тип и повтор.
  // Проект, исполнитель и срок остаются выбранными здесь — они про конкретную задачу.
  const applyTemplate = (template: WorkspaceTaskTemplate): void => {
    setDescription(template.description);
    setPriority(template.priority);
    setTaskType(template.taskType);
    setRecurrence(template.recurrence);
    // Название шаблона — готовый текст, а не быстрый ввод: «Отчёт в пятницу» не должен
    // превратиться в срок и потерять слова. Распознанное в нём сразу помечаем «не трогать».
    const parsed = parseQuickTask(template.description.trim(), new Date(), {
      members: quickMembers,
      projects: realProjects.map((p) => ({ id: p.id, name: p.name })),
    });
    setIgnoredTokens(new Set(parsed.tokens.map((t) => t.kind)));
    if (!isCoarsePointer) window.setTimeout(() => editorRef.current?.focusEnd(), 0);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (disabled) return;
    setSaving(true);
    setError(null);
    try {
      // По умолчанию (без проекта) — во «Входящие»; иначе в выбранный проект.
      const createTargetId = finalProjectId ?? (await projectRepository.getInbox()).id;
      // Метки быстрого ввода («завтра», «@Денис», «!высокий», «#Сайт») из названия убираем.
      const finalDescription = stripQuickTaskTokens(trimmed, quick, ignoredTokens);
      const task = await taskRepository.create(createTargetId, {
        description: finalDescription,
        status: 'backlog',
        ralphMode,
        runMode,
        assigneeUserId: finalAssigneeUserId,
        deadline: finalDeadline,
        priority: finalPriority,
        taskType,
        recurrence,
      });
      // BUG E: дальше используем task.projectId ИЗ ОТВЕТА, а не createTargetId. Сервер мог
      // переселить задачу инбокса в инбокс ответственного (правило «я ответственный ⇒ задача
      // в моих личных», см. CreateTask.ts) — со старым targetId upload/update ниже падали бы
      // на гварде task.projectId !== input.projectId (UploadTaskAttachment/UpdateTask), и
      // вставленный скрин навсегда оставался мёртвой blob:-ссылкой в описании. Тот же паттерн,
      // что и в TaskDrawer.tsx (create-режим).
      const targetId = task.projectId;
      // Хоть одна догрузка/дозапись после создания упала — success-тост нельзя показывать
      // как ни в чём не бывало (сама задача уже создана, откатывать её мы не можем).
      let uploadFailed = false;
      // Inline-скрины: грузим отложенные картинки и заменяем blob-URL на URL вложений.
      if (inlineImagesRef.current.size > 0) {
        let desc = finalDescription;
        let changed = false;
        for (const [blobUrl, file] of inlineImagesRef.current) {
          if (desc.includes(blobUrl)) {
            try {
              const att = await taskRepository.uploadAttachment(targetId, task.id, file);
              desc = desc.split(blobUrl).join(att.url);
              changed = true;
              // Ревокаем ТОЛЬКО после успешной замены — раньше ревокали безусловно, даже
              // если загрузка упала, и упавшая blob-ссылка так и оставалась в описании без
              // рабочего превью.
              URL.revokeObjectURL(blobUrl);
            } catch (err) {
              uploadFailed = true;
              toast.error(`Не удалось загрузить картинку: ${(err as Error).message}`);
            }
          } else {
            URL.revokeObjectURL(blobUrl);
          }
        }
        inlineImagesRef.current.clear();
        if (changed) {
          try {
            await taskRepository.update(targetId, task.id, { description: desc });
          } catch (err) {
            uploadFailed = true;
            toast.error(`Не удалось сохранить картинки в описании: ${(err as Error).message}`);
          }
        }
      }
      // Загружаем вложения (не-картинки + явно добавленные файлы) в созданную задачу.
      for (const pf of pending) {
        try {
          await taskRepository.uploadAttachment(targetId, task.id, pf.file);
        } catch (err) {
          uploadFailed = true;
          toast.error(`Не удалось загрузить ${pf.file.name}: ${(err as Error).message}`);
        }
      }
      // Задача создана — черновик восстанавливать незачем; чистим снимок и превью.
      discardStash();
      pending.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
      onOpenChange(false);
      // Задачу уже не откатить — но радостный success-тост при упавшей догрузке маскировал
      // бы поломку (BUG E: диалог рапортовал успех, а картинка в описании умирала).
      if (uploadFailed) {
        toast.warning('Задача создана, но часть вложений не сохранилась — проверьте описание.');
      } else {
        toast.success(
          projectId !== null
            ? 'Задача добавлена в проект'
            : assigneeUserId && assigneeUserId !== user?.id
              ? 'Задача добавлена во «Входящие» сотрудника'
              : 'Задача добавлена во «Входящие»',
        );
      }
      navigate(projectId === null ? '/' : `/projects/${projectId}`);
    } catch (err) {
      setError(`Не удалось добавить задачу: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        // Пользовательское закрытие (Esc/клик вне/крестик) → сохраняем черновик.
        if (!o) handleUserClose();
        else onOpenChange(o);
      }}
    >
      <DialogContent
        className="sm:max-w-2xl max-sm:flex max-sm:flex-col max-sm:overflow-y-hidden"
        // Не отдаём фокус контенту диалога (иначе «чёрная рамка» и печатать нельзя, пока не
        // тыкнешь в поле). Фокусим редактор: autoFocus:'end' сработает при его маунте, плюс
        // одноразовая подстраховка на первый ленивый маунт.
        onOpenAutoFocus={(e) => {
          if (isCoarsePointer) return;
          e.preventDefault();
          window.setTimeout(() => editorRef.current?.focusEnd(), 80);
        }}
        // Клик/фокус/Escape внутри лайтбокса картинки (портал в body — формально «снаружи»
        // диалога) НЕ должны закрывать окно создания задачи. Отменяем закрытие, если
        // взаимодействие пришло из лайтбокса; сам лайтбокс закроется своим обработчиком.
        onInteractOutside={(e) => {
          const orig = (e.detail as { originalEvent?: Event } | undefined)?.originalEvent;
          const target = (orig?.target ?? null) as Element | null;
          if (target?.closest?.('[data-figure-lightbox]')) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Новая задача</DialogTitle>
        </DialogHeader>
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onPaste={handlePaste}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="max-sm:flex max-sm:min-h-0 max-sm:flex-1 max-sm:flex-col max-sm:gap-3 sm:space-y-3"
        >
          {/* На мобильных: scrollable-обёртка для textarea + pills, footer — за пределами скролла.
              На десктопе: sm:contents делает обёртку прозрачной, дети участвуют в space-y-3 формы. */}
          <div className="space-y-3 max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto sm:contents">
          {/* «Восстановить» — когда окно открыто пустым, но остался незавершённый черновик
              прошлого закрытия (текст, абзацы, картинки, дедлайн, приоритет, ответственный). */}
          {hasStash && !hasContent() && (
            <button
              type="button"
              onClick={handleRestore}
              className="flex w-full items-center gap-1.5 rounded-md border border-dashed px-3 py-2 text-start text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              title="Вернуть прошлую незавершённую задачу со всеми параметрами"
            >
              <RotateCcw className="size-3.5 shrink-0" />
              Восстановить прошлую задачу
            </button>
          )}
          {/* Drag overlay indicator. Не блокирует ввод — просто рамку подсветит. */}
          <div
            className={cn(
              'relative space-y-2 rounded-md border bg-background px-3 py-2 transition-colors',
              dragActive ? 'border-primary bg-primary/5' : 'border-input',
            )}
          >
            {pending.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pending.map((pf) => (
                  <span
                    key={pf.id}
                    className="inline-flex items-center gap-1.5 rounded border bg-background py-0.5 ps-1.5 pe-1 text-2xs"
                    title={pf.file.name}
                  >
                    {pf.previewUrl ? (
                      <img src={pf.previewUrl} alt="" className="size-4 rounded object-cover" />
                    ) : (
                      <FileText className="size-3.5 text-muted-foreground" />
                    )}
                    <span className="max-w-[160px] truncate">{pf.file.name}</span>
                    <button
                      type="button"
                      onClick={() => removeFile(pf.id)}
                      className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
                      aria-label="Убрать"
                    >
                      <X className="size-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Tiptap-редактор как в окне задачи: форматирование по выделению, WYSIWYG,
                вставка картинок. Ctrl/Cmd+Enter — submit формы. */}
            <Suspense fallback={<div className="min-h-[6rem]" />}>
              <RichTextEditor
                ref={editorRef}
                variant="description"
                toolbar
                taskDocument
                selectionMenu={false}
                value={description}
                onChange={setDescription}
                onSubmit={() => {
                  if (!disabled) formRef.current?.requestSubmit();
                }}
                onPasteFiles={addFiles}
                onUploadImage={uploadImageInline}
                disabled={saving}
                autoFocus={!isCoarsePointer}
                placeholder={isCoarsePointer ? 'Что нужно сделать?' : 'Что нужно сделать. Контекст, шаги, ссылки. Ctrl+V — скриншот вставится в текст.'}
                // Симметричные отступы: текст и картинки равно отстоят слева и справа (px-3 у поля).
                className="min-h-[6rem] text-sm leading-snug"
              />
            </Suspense>
          </div>

          {/* Неблокирующая подсказка о похожих задачах в выбранном проекте. */}
          {duplicates.length > 0 && !dismissedDuplicates && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-md border border-border bg-panel px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Copy className="size-3.5 shrink-0 text-primary-ink" aria-hidden />
                  <span>Похожие задачи уже есть</span>
                  <span className="font-normal text-muted-foreground">
                    ({duplicates.length}{' '}
                    {plural(duplicates.length, 'совпадение', 'совпадения', 'совпадений')})
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedDuplicates(true)}
                  aria-label="Скрыть похожие задачи"
                  className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <ul className="mbs-1.5 space-y-1">
                {duplicates.map((dup) => (
                  <li key={dup.taskId}>
                    <button
                      type="button"
                      onClick={() => {
                        snapshotToStash();
                        onOpenChange(false);
                        navigate(`/projects/${dup.projectId}?task=${dup.taskId}`);
                      }}
                      className="group flex w-full items-center gap-2 rounded px-1.5 py-1 text-start text-xs transition-colors hover:bg-hover"
                    >
                      <span className="min-w-0 flex-1 truncate text-foreground">{dup.title}</span>
                      <span className="shrink-0 text-2xs text-muted-foreground">
                        {STATUS_LABEL[dup.status] ?? dup.status}
                      </span>
                      <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                        {Math.round(dup.score * 100)}%
                      </span>
                      <ArrowUpRight
                        className="size-3 shrink-0 text-muted-foreground opacity-60 group-hover:text-foreground group-hover:opacity-100"
                        aria-hidden
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Быстрый ввод: что распознано в первой строке — срок, исполнитель, приоритет,
              проект. Крестик — не использовать (слово останется в названии). */}
          {quickTokens.length > 0 && (
            <div role="group" aria-label="Распознано в тексте" data-pf-quick-tokens className="flex flex-wrap items-center gap-1.5">
              {quickTokens.map((t) => {
                const label =
                  t.kind === 'deadline' && quick.deadline
                    ? formatQuickDate(quick.deadline)
                    : t.kind === 'assignee' && quick.assignee
                      ? quick.assignee.label
                      : t.kind === 'priority' && quick.priority
                        ? PRIORITY_META[quick.priority].label
                        : t.kind === 'project' && quick.project
                          ? quick.project.name
                          : t.text;
                const Icon = QUICK_TOKEN_ICON[t.kind];
                return (
                  <span
                    key={t.kind}
                    data-pf-quick-token={t.kind}
                    className="inline-flex h-7 max-w-full items-center gap-1 rounded-md bg-primary-soft pe-0.5 ps-2 text-meta text-foreground"
                  >
                    <Icon aria-hidden className="size-3.5 shrink-0 text-primary-ink" />
                    <span className="min-w-0 truncate">{label}</span>
                    <button
                      type="button"
                      aria-label={`Не использовать: ${label}`}
                      title="Не использовать"
                      onClick={() => setIgnoredTokens((prev) => new Set(prev).add(t.kind))}
                      className="relative grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground after:absolute after:-inset-2 after:content-['']"
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {/* Плюсики: + Подзадача / + Файл — как в окне создания задачи по проекту. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => editorRef.current?.appendChecklistItem()}
              className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              <Plus className="size-4 shrink-0" />
              Подзадача
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              <Plus className="size-4 shrink-0" />
              Файл
            </button>
            {/* Шаблоны пространства (db/187): заполняют текст, приоритет, тип и повтор. */}
            <TaskTemplatePicker onApply={applyTemplate} disabled={saving} className="ms-auto" />
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}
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
          </div>{/* /scrollable wrapper */}

          {/* Панель действий (разделитель-линия сразу под «+ Подзадача/+ Файл»):
              слева — выбор проекта + icon-кнопки (Приоритет, Дедлайн, Ответственный,
              Режим воркера, AI-перефразировка); справа по краю — Отмена/Добавить. */}
          {/* Телефон: инструменты — одна строка (при нехватке места листается вбок), под ней
              «Добавить» во всю ширину, под большой палец. Раньше ряд переносился на две
              строки, а «Добавить» висела третьей строкой у правого края. */}
          <div className="max-sm:flex-shrink-0 flex flex-col gap-2 border-bs pbs-2 sm:pbs-3 sm:flex-row sm:items-center sm:justify-between">
            <div ref={attachToolsFade} {...toolsFadeProps} className="pf-fade-x flex flex-wrap items-center gap-1 max-sm:-mx-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-1 max-sm:[&>*]:shrink-0 pf-scrollbar-hide">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    className="h-8 max-w-[45%] gap-1.5 px-2 text-xs font-normal"
                  >
                    <Inbox className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{selectedName}</span>
                    <ChevronDown className="size-3 shrink-0 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 min-w-[260px] overflow-y-auto">
                  <DropdownMenuRadioGroup
                    value={finalProjectId ?? INBOX_VALUE}
                    onValueChange={(v) => {
                      setProjectId(v === INBOX_VALUE ? null : v);
                      ignoreToken('project');
                    }}
                  >
                    <DropdownMenuRadioItem value={INBOX_VALUE}>
                      Без проекта (Входящие)
                    </DropdownMenuRadioItem>
                    {realProjects.map((p) => (
                      <DropdownMenuRadioItem key={p.id} value={p.id}>
                        {p.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <PrioritySelect
                value={finalPriority}
                onChange={(v) => {
                  setPriority(v);
                  ignoreToken('priority');
                }}
                disabled={saving}
                iconOnly
                className="size-8"
              />
              <DeadlinePicker
                value={finalDeadline}
                onChange={(v) => {
                  setDeadline(v);
                  ignoreToken('deadline');
                }}
                disabled={saving}
                iconOnly
                className={cn('h-8', finalDeadline === null ? 'w-8 px-0' : 'px-2')}
              />
              <TaskRecurrenceSelect
                value={recurrence}
                onChange={setRecurrence}
                anchorDate={recurrenceAnchorDate(finalDeadline, new Date())}
                disabled={saving}
                iconOnly
                className={cn('h-8', recurrence === null ? 'w-8 px-0' : 'max-w-48 px-2')}
              />
              {/* Тип приходит из шаблона: показываем, чтобы его было видно и можно было сбросить. */}
              {taskType !== null && (
                <TaskTypeSelect value={taskType} onChange={setTaskType} disabled={saving} compact className="h-8" />
              )}
              <AssigneeSelect
                value={finalAssigneeUserId}
                onChange={(v) => {
                  setAssigneeUserId(v);
                  ignoreToken('assignee');
                }}
                disabled={saving}
                projectId={finalProjectId ?? undefined}
                className="size-8"
              />
              <RalphModeSelect
                value={ralphMode}
                onChange={setRalphMode}
                disabled={saving}
                variant="ghost"
                iconOnly
                className="!size-8 shrink-0 !p-0"
              />
              <RunModeSelect
                value={runMode}
                onChange={setRunMode}
                disabled={saving}
                variant="ghost"
                iconOnly
                className="!size-8 shrink-0 !p-0"
              />
              <AiComposeDialog
                text={description}
                projectId={projectId}
                onImproved={setDescription}
                onDistributed={() => onOpenChange(false)}
                ralphMode={ralphMode}
                disabled={saving}
                iconOnly
              />
            </div>

            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs max-sm:hidden"
                onClick={handleUserClose}
              >
                Отмена
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8 px-3 text-xs max-sm:h-11 max-sm:flex-1 max-sm:text-sm"
                disabled={disabled}
              >
                {saving ? 'Добавляем…' : 'Добавить'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

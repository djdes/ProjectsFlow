import * as React from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { TextSelection, NodeSelection } from '@tiptap/pm/state';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { GripVertical, Plus } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/presentation/hooks/useMediaQuery';
import { buildExtensions, type MentionMember } from './extensions/buildExtensions';
import { SlashCommand, SLASH_ITEMS, applyBlockType } from './extensions/slashCommand';
import { SuggestionList, type SuggestionListHandle, type SuggestionItem } from './SuggestionList';
import { FloatingFormatMenu, type FloatingAnchor } from './FloatingFormatMenu';
import { FormatMenu } from './FormatMenu';
import { TaskTitleLine } from './extensions/taskTitleLine';
import { isSuggestionMenuOpen } from './suggestionRender';
import { extractClipboardFiles, isImageFile } from '@/presentation/components/attachments/files';

export type { MentionMember };

// Если выделения нет — выделяем слово под курсором в точке клика, чтобы форматирование
// из контекстного меню применилось к нему (поведение Notion). Возвращает true, если
// курсор попал в текст (меню имеет смысл открывать).
function selectWordAt(editor: Editor, clientX: number, clientY: number): boolean {
  const { view } = editor;
  const posInfo = view.posAtCoords({ left: clientX, top: clientY });
  if (!posInfo) return false;
  const { state } = view;
  const { selection } = state;

  // Уже есть непустое выделение — не трогаем его (правый клик не должен «сбрасывать»).
  if (!selection.empty) return true;

  const pos = posInfo.pos;
  const $pos = state.doc.resolve(pos);
  const parent = $pos.parent;
  if (!parent.isTextblock) {
    // Не текстовый блок (например, hr) — просто ставим курсор, меню всё равно полезно.
    return true;
  }

  const blockStart = $pos.start();
  const text = parent.textContent;
  if (!text) {
    return true; // пустой блок — оставляем курсор, форматирование применится к набору
  }

  const offset = pos - blockStart;
  const isWord = (ch: string): boolean => /[\p{L}\p{N}_]/u.test(ch);

  let from = offset;
  let to = offset;
  while (from > 0 && isWord(text[from - 1] ?? '')) from -= 1;
  while (to < text.length && isWord(text[to] ?? '')) to += 1;

  if (from === to) {
    // Курсор на пробеле/пунктуации — просто ставим каретку.
    editor.chain().setTextSelection(pos).run();
    return true;
  }

  const tr = state.tr.setSelection(
    TextSelection.create(state.doc, blockStart + from, blockStart + to),
  );
  view.dispatch(tr);
  return true;
}

// --- Асинхронная загрузка вставленной картинки (плейсхолдер → картинка) ---------------
// Плейсхолдер-нода figureImage адресуется по uploadId: находим её позицию в актуальном
// doc и меняем attrs (progress/src) или удаляем при ошибке. Позиция ищется каждый раз
// заново — документ мог измениться, пока шла загрузка.
let uploadCounter = 0;

function findFigurePos(editor: Editor, uploadId: string): number | null {
  let found: number | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.type.name === 'figureImage' && node.attrs.uploadId === uploadId) {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

function updateFigure(editor: Editor, uploadId: string, attrs: Record<string, unknown>): boolean {
  if (editor.isDestroyed) return false;
  const pos = findFigurePos(editor, uploadId);
  if (pos === null) return false;
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
  return true;
}

function insertLoadedFigureAtEnd(editor: Editor, src: string): void {
  if (editor.isDestroyed) return;
  editor.commands.insertContentAt(editor.state.doc.content.size, [
    { type: 'figureImage', attrs: { uploading: false, progress: 100, uploadId: null, src } },
    { type: 'paragraph' },
  ]);
}

// Императивный handle редактора — для действий извне (напр. кнопка «+ Подзадача»
// в TaskDrawer добавляет чек-лист-пункт и сразу ставит в него курсор).
export interface RichTextEditorHandle {
  /** Добавить пустой чек-лист-пункт в конец и поставить в него курсор (focus). */
  appendChecklistItem: () => void;
  /** Поставить фокус в конец содержимого. */
  focusEnd: () => void;
}

// Собрать src всех загруженных inline-картинок (figureImage) в документе — для детекта
// удаления ноды пользователем (сравнение прошлого/текущего набора в onUpdate).
function collectImageSrcs(editor: Editor): Set<string> {
  const srcs = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'figureImage' && typeof node.attrs.src === 'string' && node.attrs.src) {
      srcs.add(node.attrs.src);
    }
  });
  return srcs;
}

export interface RichTextEditorProps {
  /** Markdown-строка (хранение неизменно — backend/mock получают markdown). */
  value: string;
  onChange: (markdown: string) => void;
  /** Comment-variant: Enter; description-variant: Ctrl/Cmd+Enter. */
  onSubmit?: () => void;
  onEscape?: () => void;
  /**
   * Потеря фокуса полем редактора. НЕ срабатывает, когда фокус ушёл во
   * floating-UI самого редактора (bubble-меню / slash / @-упоминания —
   * они портируются в body с классом `bg-popover`).
   */
  onBlur?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  className?: string;
  variant?: 'description' | 'comment' | 'title';
  /**
   * Показывать меню форматирования при ВЫДЕЛЕНИИ текста. По умолчанию `true`. При `false`
   * меню открывается только по правой кнопке (contextmenu) — Notion-style для описаний задач.
   */
  selectionMenu?: boolean;
  /** Visible formatting controls for task creation/editing. */
  toolbar?: boolean;
  /** Give the first paragraph the visual hierarchy of a task title. */
  taskDocument?: boolean;
  /** Передать участников проекта, чтобы включить @-упоминания. */
  members?: MentionMember[];
  /** Вставка НЕ-картинок из буфера (файлы-вложения). Картинки идут через onUploadImage. */
  onPasteFiles?: (files: File[]) => void;
  /**
   * Загрузка вставленной картинки как блок в позицию курсора. Возвращает URL вложения
   * (или null при ошибке). onProgress(pct) двигает прогресс-бар плейсхолдера. Если проп
   * не задан — картинки идут прежним путём через onPasteFiles.
   */
  onUploadImage?: (file: File, onProgress: (pct: number) => void) => Promise<string | null>;
  /**
   * Inline-картинку убрали из редактора (backspace/delete по figureImage-ноде) — приходит
   * src убранной ноды. В edit-режиме картинка уже загружена как вложение, поэтому родитель
   * может удалить соответствующий attachment по url.
   */
  onImageRemoved?: (src: string) => void;
  /**
   * Inline-картинка ДОГРУЗИЛАСЬ (src проставлен) — приходит актуальный markdown документа с
   * этой картинкой. Родитель должен СРАЗУ сохранить его: иначе инлайн-картинка живёт только в
   * локальном состоянии редактора и теряется при reload, а загруженный аттач «осиротеет» и
   * вылезет отдельным файлом в ряд «Файлы».
   */
  onImageUploaded?: (markdown: string) => void;
}

// Notion-style WYSIWYG: форматирование видно при наборе (без сырых `**`/`#`),
// bubble-меню по выделению, slash-меню «/», @-упоминания. Хранит/отдаёт markdown.
// Прозрачно заменяет textarea (контракт value/onChange зеркалит textarea).
const PROSE_CLASS =
  'prose prose-sm dark:prose-invert max-w-none focus:outline-none min-w-0 [overflow-wrap:anywhere] ' +
  'prose-p:my-1.5 prose-headings:mbe-1 prose-headings:mbs-3 prose-pre:my-2 ' +
  'prose-ul:my-1.5 prose-ol:my-1.5 prose-blockquote:my-2';

// Высота ручки блока (кнопки size-7 = 28px). Нужна, чтобы центрировать ручку по первой
// строке наведённого блока: сдвиг = (высота первой строки − высота ручки) / 2.
const DRAG_HANDLE_H = 28;

// Высота ПЕРВОЙ строки блока (line-box). line-height='normal' → шрифт × 1.3 (эвристика).
// По ней центрируем drag-ручку, чтобы на блоках разной высоты (h1/h2/абзац/список) она
// стояла на одном уровне со своим текстом, а не «прыгала» по верхам блоков.
function firstLineHeight(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const lh = Number.parseFloat(cs.lineHeight);
  if (Number.isFinite(lh) && lh > 0) return lh;
  const fs = Number.parseFloat(cs.fontSize) || 16;
  return fs * 1.3;
}

export const RichTextEditor = React.forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  function RichTextEditor(
    {
      value,
      onChange,
      onSubmit,
      onEscape,
      onBlur,
      placeholder,
      autoFocus = false,
      disabled = false,
      className,
      variant = 'description',
      selectionMenu = true,
      toolbar = false,
      taskDocument = false,
      members,
      onPasteFiles,
      onUploadImage,
      onImageRemoved,
      onImageUploaded,
    },
    ref,
  ): React.ReactElement {
  const ownerId = React.useId();
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Колбэки через ref — чтобы не пересоздавать editor на каждом рендере.
  const onChangeRef = React.useRef(onChange);
  const onSubmitRef = React.useRef(onSubmit);
  const onEscapeRef = React.useRef(onEscape);
  const onBlurRef = React.useRef(onBlur);
  const onPasteFilesRef = React.useRef(onPasteFiles);
  const onUploadImageRef = React.useRef(onUploadImage);
  const onImageRemovedRef = React.useRef(onImageRemoved);
  const onImageUploadedRef = React.useRef(onImageUploaded);
  // Пока figure-плейсхолдер не получил постоянный URL, он отсутствует в markdown. Поэтому
  // внешняя синхронизация value не должна вызывать setContent: она бы удалила эту ноду.
  const pendingImageUploadsRef = React.useRef(new Set<string>());
  // Локальные blob:-превью показывают скрин сразу после Ctrl+V, ещё до завершения upload.
  // В markdown они не попадают и освобождаются после замены постоянным URL / unmount.
  const imagePreviewUrlsRef = React.useRef(new Map<string, string>());
  // Набор src уже загруженных inline-картинок в документе — база для детекта удаления ноды.
  const prevImageSrcsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    onChangeRef.current = onChange;
    onSubmitRef.current = onSubmit;
    onEscapeRef.current = onEscape;
    onBlurRef.current = onBlur;
    onPasteFilesRef.current = onPasteFiles;
    onUploadImageRef.current = onUploadImage;
    onImageRemovedRef.current = onImageRemoved;
    onImageUploadedRef.current = onImageUploaded;
  });

  // Плавающее меню форматирования (по выделению И по правому клику). Якорь в
  // координатах вьюпорта; null — меню скрыто.
  const [menuAnchor, setMenuAnchor] = React.useState<FloatingAnchor | null>(null);
  // Ключ «закрытого» выделения — чтобы после Escape/действия меню не всплывало
  // снова для того же выделения (всплывёт, когда выделение сменится).
  const dismissedKeyRef = React.useRef<string | null>(null);
  // Снимок диапазона выделения на момент открытия меню. Клик по кнопке меню (портал
  // в body) уводит фокус и схлопывает выделение редактора — поэтому перед каждой
  // командой восстанавливаем диапазон из снимка.
  const savedRangeRef = React.useRef<{ from: number; to: number } | null>(null);
  // editor нужен внутри handleDOMEvents, который создаётся до объявления editor —
  // читаем через ref, чтобы не пересоздавать конфигурацию.
  const editorRef = React.useRef<Editor | null>(null);

  // Вставка картинок: на каждую — плейсхолдер-блок в позицию курсора, затем загрузка
  // с прогрессом; по завершении блок превращается в картинку, при ошибке — убирается.
  const handleImagePaste = React.useCallback((images: File[]): void => {
    const editor = editorRef.current;
    const upload = onUploadImageRef.current;
    if (!editor || editor.isDestroyed || !upload) return;
    for (const file of images) {
      const uploadId = `up-${(uploadCounter += 1)}`;
      pendingImageUploadsRef.current.add(uploadId);
      let previewSrc = '';
      try {
        previewSrc = URL.createObjectURL(file);
        imagePreviewUrlsRef.current.set(uploadId, previewSrc);
      } catch {
        // В тестовом/встроенном браузере Blob URL может отсутствовать — останется прогресс-блок.
      }
      // Вставляем картинку + пустой абзац ПОСЛЕ неё и оставляем курсор в абзаце — чтобы
      // можно было сразу продолжить печатать в следующем абзаце. Без абзаца выделение
      // оставалось бы на самой картинке (NodeSelection), и первый же символ её заменял бы
      // (картинка «пропадала»). См. FigureImage — это atom-блок.
      editor
        .chain()
        .focus()
        .insertContent([
          {
            type: 'figureImage',
            attrs: {
              uploading: true,
              progress: 0,
              uploadId,
              src: null,
              previewSrc: previewSrc || null,
              uploadError: false,
            },
          },
          { type: 'paragraph' },
        ])
        .run();
      void (async () => {
        try {
          const url = await upload(file, (pct) => updateFigure(editor, uploadId, { progress: pct }));
          if (url) {
            // Убираем pending ДО финальной транзакции: её onUpdate уже должен отдать наружу
            // markdown с постоянной figure. Если ноду всё же удалил сторонний transaction,
            // не теряем загруженный файл — вставляем картинку отдельным блоком в конец.
            pendingImageUploadsRef.current.delete(uploadId);
            const replaced = updateFigure(editor, uploadId, {
              uploading: false,
              progress: 100,
              uploadId: null,
              src: url,
              previewSrc: null,
              uploadError: false,
            });
            if (!replaced) insertLoadedFigureAtEnd(editor, url);
            const preview = imagePreviewUrlsRef.current.get(uploadId);
            imagePreviewUrlsRef.current.delete(uploadId);
            if (preview) URL.revokeObjectURL(preview);
            // Персистим СРАЗУ: фигура теперь сериализуется в markdown (src проставлен). Без
            // этого инлайн-картинка живёт только в локальном состоянии редактора и теряется на
            // reload, а загруженный аттач «осиротеет» и вылезет отдельным файлом в «Файлы».
            if (!editor.isDestroyed && pendingImageUploadsRef.current.size === 0) {
              onImageUploadedRef.current?.(editor.getMarkdown());
            }
          } else {
            pendingImageUploadsRef.current.delete(uploadId);
            // Раньше нода молча удалялась и оставляла только пустой абзац. Сохраняем локальное
            // превью и явно показываем ошибку, чтобы вставка не выглядела как несколько пустых строк.
            updateFigure(editor, uploadId, { uploading: false, uploadError: true, progress: 0 });
          }
        } catch {
          pendingImageUploadsRef.current.delete(uploadId);
          updateFigure(editor, uploadId, { uploading: false, uploadError: true, progress: 0 });
        }
      })();
    }
  }, []);

  const routeClipboardPaste = React.useCallback(
    (event: ClipboardEvent): boolean => {
      const files = extractClipboardFiles(event.clipboardData ?? null);
      if (files.length === 0) return false;
      const upload = onUploadImageRef.current;
      const images = upload ? files.filter((file) => isImageFile(file.type, file.name)) : [];
      const imageSet = new Set(images);
      const others = files.filter((file) => !imageSet.has(file));
      if (images.length === 0 && !onPasteFilesRef.current) return false;

      event.preventDefault();
      event.stopPropagation();
      if (images.length > 0) handleImagePaste(images);
      if (others.length > 0) onPasteFilesRef.current?.(others);
      return true;
    },
    [handleImagePaste],
  );

  // Позиция блока под drag-ручкой (обновляется @tiptap/extension-drag-handle-react при
  // наведении). Нужна кнопке «+»: вставить новый блок ПОД этим и открыть меню типов блоков.
  const hoverPosRef = React.useRef<number | null>(null);
  // DOM-ref контейнера ручки: вертикальный сдвиг по первой строке наведённого блока
  // применяем напрямую в style.marginTop, без React-ререндера редактора на каждый hover.
  const dragHandleContentRef = React.useRef<HTMLDivElement>(null);
  // Последний markdown, отданный наружу из onUpdate: позволяет мгновенно пропустить
  // лишний editor.getMarkdown() в useEffect([value, editor]) на каждом нажатии клавиши.
  const lastEmittedRef = React.useRef<string | null>(null);

  // Меню типов блока по кнопке «+» (Notion-style): позиция на экране (курсор нового абзаца).
  // Не полагаемся на «/»-suggestion (ненадёжно триггерится программно) — рисуем своё меню
  // тем же списком SLASH_ITEMS с превью-карточкой.
  const [blockMenu, setBlockMenu] = React.useState<{ left: number; top: number } | null>(null);
  const blockMenuRef = React.useRef<SuggestionListHandle>(null);

  // «+» рядом с ручкой: добавить пустой абзац под наведённым блоком, поставить курсор и
  // открыть меню типов блока у курсора.
  const openBlockMenu = React.useCallback((): void => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const pos = hoverPosRef.current;
    const doc = editor.state.doc;
    let insertAt = editor.state.selection.to;
    if (pos !== null && pos >= 0 && pos <= doc.content.size) {
      const node = doc.nodeAt(pos);
      insertAt = node ? pos + node.nodeSize : pos;
    }
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, { type: 'paragraph' })
      .setTextSelection(insertAt + 1)
      .run();
    // Координаты курсора нового абзаца → позиция меню (после применения транзакции).
    requestAnimationFrame(() => {
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;
      const coords = ed.view.coordsAtPos(ed.state.selection.from);
      setBlockMenu({ left: Math.round(coords.left), top: Math.round(coords.bottom + 6) });
    });
  }, []);

  const closeBlockMenu = React.useCallback((): void => {
    setBlockMenu(null);
    const ed = editorRef.current;
    if (ed && !ed.isDestroyed) ed.chain().focus().run();
  }, []);

  const pickBlockType = React.useCallback((item: SuggestionItem): void => {
    const ed = editorRef.current;
    if (ed && !ed.isDestroyed) applyBlockType(ed, item.id);
    setBlockMenu(null);
  }, []);

  // Клавиатура для меню блока: стрелки/Enter → SuggestionList, Escape → закрыть.
  React.useEffect(() => {
    if (!blockMenu) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeBlockMenu();
        return;
      }
      if (blockMenuRef.current?.onKeyDown(e)) e.preventDefault();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [blockMenu, closeBlockMenu]);

  const selectionKey = (e: Editor): string => `${e.state.selection.from}-${e.state.selection.to}`;
  const closeMenu = React.useCallback(() => {
    const e = editorRef.current;
    if (e && !e.isDestroyed) dismissedKeyRef.current = selectionKey(e);
    setMenuAnchor(null);
  }, []);

  // Сенсорный экран: панель форматирования появляется с первым фокусом и остаётся (а не
  // прячется по blur — тап по её же кнопке снимает фокус с текста, и кнопка уезжала бы из-под
  // пальца). До правки окно задачи на телефоне не тратит ~56px на ряд B I U над текстом.
  const coarsePointer = useMediaQuery('(pointer: coarse)');
  const [toolbarRevealed, setToolbarRevealed] = React.useState(false);
  const extensions = React.useMemo(
    () => [...buildExtensions({ placeholder, members }), SlashCommand, ...(taskDocument ? [TaskTitleLine] : [])],
    [placeholder, members, taskDocument],
  );
  const editor = useEditor({
    onFocus: () => setToolbarRevealed(true),
    extensions,
    content: value,
    contentType: 'markdown',
    autofocus: autoFocus ? 'end' : false,
    editable: !disabled,
    // false: editor создаётся в эффекте после маунта, а не во время рендера. В React 19
    // StrictMode immediatelyRender:true двойным рендером плодит два инстанса (первый сразу
    // destroy), и команда на разрушенном editor падала «commandManager is null».
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: PROSE_CLASS,
        role: 'textbox',
        'data-pf-variant': variant,
        'aria-label': variant === 'comment' ? 'Комментарий' : variant === 'title' ? 'Название задачи' : 'Текст задачи',
        'aria-multiline': variant === 'title' ? 'false' : 'true',
      },
      handleDOMEvents: {
        // Правый клик внутри редактора → своё меню форматирования вместо нативного.
        contextmenu: (_view, event) => {
          const e = editorRef.current;
          if (!e || e.isDestroyed || !e.isEditable) return false; // read-only/teardown — нативное меню
          event.preventDefault();
          event.stopPropagation();
          // Нет выделения — выделяем слово под курсором, чтобы формат применился к нему.
          selectWordAt(e, event.clientX, event.clientY);
          // Якорим у курсора; снимок диапазона — для восстановления перед командой.
          dismissedKeyRef.current = null;
          const sel = e.state.selection;
          savedRangeRef.current = { from: sel.from, to: sel.to };
          setMenuAnchor({ x: event.clientX, top: event.clientY, bottom: event.clientY });
          return true;
        },
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Escape' && onEscapeRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onEscapeRef.current();
          return true;
        }
        if (event.key !== 'Enter') return false;
        // Открыт список @-упоминаний или slash-меню — Enter выбирает пункт (его ловит плагин
        // подсказок), а не отправляет комментарий с недописанным «@Ив».
        if (isSuggestionMenuOpen()) return false;
        if (variant === 'title') {
          event.preventDefault();
          onSubmitRef.current?.();
          return true;
        }
        if (variant === 'comment') {
          if (event.shiftKey) return false; // Shift+Enter → перенос строки
          event.preventDefault();
          if (pendingImageUploadsRef.current.size === 0) onSubmitRef.current?.();
          return true;
        }
        // description: отправка по Ctrl/Cmd+Enter
        if (event.metaKey || event.ctrlKey) {
          event.preventDefault();
          if (pendingImageUploadsRef.current.size === 0) onSubmitRef.current?.();
          return true;
        }
        return false;
      },
      // NB: no `handlePaste` here on purpose — see the native capture listener below. Both
      // hooks sit on the same `view.dom` node, and at the target phase the DOM invokes every
      // listener in registration order regardless of the capture flag: ProseMirror's ran first,
      // then ours, so a single Ctrl+V routed the clipboard twice and attached the file twice.
    },
    onUpdate: ({ editor: e }) => {
      if (e.isDestroyed) return;
      // Детект удаления inline-картинки: src, которые были в документе и пропали → onImageRemoved
      // (родитель уберёт вложение). База обновляется тут же и при внешней замене контента.
      const cur = collectImageSrcs(e);
      if (onImageRemovedRef.current) {
        for (const src of prevImageSrcsRef.current) {
          if (!cur.has(src)) onImageRemovedRef.current(src);
        }
      }
      prevImageSrcsRef.current = cur;
      const md = e.getMarkdown();
      lastEmittedRef.current = md;
      onChangeRef.current(md);
    },

  });

  // Держим ref на editor актуальным для handleDOMEvents (создаётся раньше editor).
  React.useEffect(() => {
    editorRef.current = editor;
    // База для детекта удаления картинок — по начальному содержимому редактора.
    if (editor && !editor.isDestroyed) prevImageSrcsRef.current = collectImageSrcs(editor);
  }, [editor]);

  // Capture Ctrl+V on the editable DOM itself before ProseMirror/default HTML paste. Some browser
  // and Windows clipboard combinations do not pass their binary item through Tiptap's handlePaste,
  // even though it is present on the native event — so this listener, not `handlePaste`, is the
  // single clipboard entry point. stopImmediatePropagation keeps ProseMirror's own paste handler
  // (registered on this very node) and the form-level attachment handler from running a second pass.
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const onNativePaste = (event: ClipboardEvent): void => {
      if (!editor.isEditable) return;
      if (routeClipboardPaste(event)) event.stopImmediatePropagation();
    };
    dom.addEventListener('paste', onNativePaste, true);
    return () => dom.removeEventListener('paste', onNativePaste, true);
  }, [editor, routeClipboardPaste]);

  React.useEffect(
    () => () => {
      for (const preview of imagePreviewUrlsRef.current.values()) URL.revokeObjectURL(preview);
      imagePreviewUrlsRef.current.clear();
    },
    [],
  );

  // Синяя линия-dropcursor должна пропадать СРАЗУ после дропа. drag-handle перехватывает
  // `drop` на уровне document, поэтому drop/dragend не доходят до DOM редактора и
  // prosemirror-dropcursor не гасит линию (она «залипает» до следующего движения мышью).
  // Форсируем гашение синтетическим `dragleave` (без relatedTarget) по DOM редактора.
  React.useEffect(() => {
    if (!editor) return;
    const clearDropcursor = (): void => {
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;
      const fire = (): void => {
        try {
          ed.view.dom.dispatchEvent(new DragEvent('dragleave', { bubbles: false }));
        } catch {
          /* окружение без конструктора DragEvent — no-op */
        }
      };
      fire();
      // Ещё раз на следующем кадре — после того как транзакция-дроп применилась (иначе линия
      // могла «залипнуть» до следующего движения мышью).
      requestAnimationFrame(fire);
    };
    // capture: drag-handle перехватывает `drop`/`dragend` на уровне document и глушит
    // всплытие, поэтому bubble-слушатель не срабатывал (линия оставалась). Ловим в capture.
    document.addEventListener('drop', clearDropcursor, true);
    document.addEventListener('dragend', clearDropcursor, true);
    return () => {
      document.removeEventListener('drop', clearDropcursor, true);
      document.removeEventListener('dragend', clearDropcursor, true);
    };
  }, [editor]);

  // Императивный API для родителя (кнопка «+ Подзадача» и т.п.). Читает editor через
  // editorRef, поэтому handle стабилен (deps []).
  React.useImperativeHandle(
    ref,
    () => ({
      focusEnd(): void {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return;
        ed.chain().focus('end').run();
      },
      appendChecklistItem(): void {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || !ed.isEditable) return;
        ed.chain()
          .focus()
          .command(({ tr, state, dispatch }) => {
            const { schema, doc } = state;
            const taskItemType = schema.nodes['taskItem'];
            const taskListType = schema.nodes['taskList'];
            const paragraphType = schema.nodes['paragraph'];
            if (!taskItemType || !taskListType || !paragraphType) return false;
            if (!dispatch) return true;

            const item = taskItemType.create({ checked: false }, paragraphType.create());

            // Если содержимое уже заканчивается чек-листом — добавляем пункт ВНУТРЬ него,
            // вплотную к предыдущему (без нового блока-списка и его блочного зазора).
            // Хвостовой пустой параграф (tiptap часто держит его в конце) игнорируем.
            let lastListPos = -1;
            let lastListSize = 0;
            doc.forEach((node, offset) => {
              if (node.type === taskListType) {
                lastListPos = offset;
                lastListSize = node.nodeSize;
              }
            });
            const lastChild = doc.lastChild;
            const trailingEmptyPara =
              lastChild != null && lastChild.type === paragraphType && lastChild.content.size === 0
                ? lastChild.nodeSize
                : 0;
            const listIsTrailing =
              lastListPos >= 0 && lastListPos + lastListSize === doc.content.size - trailingEmptyPara;

            if (listIsTrailing) {
              // Вставка перед закрывающим токеном списка → пункт становится последним.
              const insertPos = lastListPos + lastListSize - 1;
              tr.insert(insertPos, item);
              // Курсор внутрь пустого параграфа нового пункта: item(+1) para(+1).
              const cursor = Math.min(insertPos + 2, tr.doc.content.size);
              tr.setSelection(TextSelection.create(tr.doc, cursor));
            } else {
              const list = taskListType.create(null, item);
              const endPos = doc.content.size;
              tr.insert(endPos, list);
              // Курсор внутрь пустого параграфа нового пункта: list(+1) item(+1) para(+1).
              const cursor = Math.min(endPos + 3, tr.doc.content.size);
              tr.setSelection(TextSelection.create(tr.doc, cursor));
            }
            tr.scrollIntoView();
            return true;
          })
          .run();
      },
    }),
    [],
  );

  // Внешнее изменение value (AI-improve, сброс формы) → синхронизируем без эха onUpdate.
  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (pendingImageUploadsRef.current.size > 0) return;
    if (value === lastEmittedRef.current) return;
    if (value !== editor.getMarkdown()) {
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
      // Внешняя замена контента (AI-переработка / сброс формы) — обновляем базу картинок БЕЗ
      // onImageRemoved, чтобы переработка описания не удаляла вложения.
      prevImageSrcsRef.current = collectImageSrcs(editor);
    }
    lastEmittedRef.current = value;
  }, [value, editor]);

  React.useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [disabled, editor]);

  // Notion-style: непустое выделение → плавающее меню над ним. Дебаунс 150мс, чтобы
  // меню не дёргалось во время протяжки мышью. Закрытие — по схлопыванию выделения
  // ИЛИ клику вне меню и редактора (НЕ по blur: фокус уходит в портал-меню при работе
  // с цветом/преобразованием, и blur-закрытие убивало бы меню в момент клика).
  React.useEffect(() => {
    if (!editor) return;
    let timer: number | undefined;
    const compute = (): void => {
      if (editor.isDestroyed) return;
      const { state, view } = editor;
      if (!editor.isFocused && document.activeElement?.closest('[data-editor-owner]')?.getAttribute('data-editor-owner') !== ownerId) return;
      const { from, to, empty } = state.selection;
      // Блочное выделение (NodeSelection) создаёт drag-handle при захвате блока —
      // меню форматирования тут не нужно (иначе всплывает при перетаскивании).
      if (state.selection instanceof NodeSelection) {
        dismissedKeyRef.current = null;
        setMenuAnchor(null);
        return;
      }
      if (empty || !editor.isEditable) {
        // Выделение схлопнулось из-за клика по самому меню (фокус ушёл в портал) —
        // не закрываем, меню живёт по снимку диапазона. Иначе (клик/стрелки в
        // редакторе) — закрываем.
        if (document.activeElement?.closest('[data-format-menu]')) return;
        dismissedKeyRef.current = null;
        setMenuAnchor(null);
        return;
      }
      // Меню только по правой кнопке: выделение НЕ открывает его (ветки закрытия выше уже
      // отработали, поэтому меню, открытое contextmenu, штатно закроется при клике/схлопывании).
      if (!selectionMenu) return;
      const key = `${from}-${to}`;
      if (dismissedKeyRef.current === key) return; // уже закрыли это выделение
      savedRangeRef.current = { from, to };
      const start = view.coordsAtPos(from);
      const end = view.coordsAtPos(to);
      setMenuAnchor({
        x: Math.min(start.left, end.left),
        top: Math.min(start.top, end.top),
        bottom: Math.max(start.bottom, end.bottom),
      });
    };
    const onSel = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(compute, 150);
    };
    // pointerdown по самому меню — игнорируем (работа с меню). Новый жест в редакторе —
    // снимаем «закрытость» (чтобы повторное выделение того же диапазона снова открыло
    // меню); схлопывание выделения закроет меню через compute. Клик строго вне меню и
    // редактора — закрываем сразу.
    const onPointerDown = (ev: PointerEvent): void => {
      const t = ev.target as Node | null;
      if (!t) return;
      const el = t instanceof Element ? t : t.parentElement;
      if (el?.closest('[data-editor-owner]')?.getAttribute('data-editor-owner') === ownerId) return;
      if (editor.view?.dom.contains(t)) {
        dismissedKeyRef.current = null;
        return;
      }
      closeMenu();
    };
    editor.on('selectionUpdate', onSel);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.clearTimeout(timer);
      editor.off('selectionUpdate', onSel);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [editor, closeMenu, selectionMenu, ownerId]);

  return (
    <div ref={rootRef} onBlurCapture={() => {
      window.setTimeout(() => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || ed.isFocused || pendingImageUploadsRef.current.size > 0) return;
        const active = document.activeElement;
        if (rootRef.current?.contains(active) || active?.closest('[data-editor-owner]')?.getAttribute('data-editor-owner') === ownerId) return;
        onBlurRef.current?.();
      }, 0);
    }} className={cn('relative', taskDocument && '[&_.tiptap]:leading-relaxed [&_.pf-task-title-line]:text-lg [&_.pf-task-title-line]:font-medium [&_.pf-task-title-line]:leading-7 [&_.pf-task-title-line]:text-foreground [&_.tiptap>p:first-child]:mbe-3 [&_.tiptap_strong]:font-bold', className)}>
      {editor && toolbar && !disabled && (!coarsePointer || toolbarRevealed) ? (
        <div data-editor-owner={ownerId} className="mbe-3 border-be border-border pbe-1">
          <FormatMenu editor={editor} inline />
        </div>
      ) : null}
      {editor && !disabled ? (
        <FloatingFormatMenu
          editor={editor}
          anchor={menuAnchor}
          onClose={closeMenu}
          ownerId={ownerId}
          getRange={() => savedRangeRef.current}
        />
      ) : null}
      {/* Слева при наведении на блок (Notion-style): «+» (добавить блок под этим + меню типов)
          и ручка-«6 точек» (drag-reorder). Только в описании (не в комментариях), в
          редактируемом режиме. onNodeChange даёт позицию наведённого блока для кнопки «+». */}
      {editor && variant === 'description' && !disabled ? (
        <DragHandle
          editor={editor}
          computePositionConfig={{ placement: 'left-start' }}
          onNodeChange={({ pos }) => {
            hoverPosRef.current = typeof pos === 'number' ? pos : null;
            // Центрируем ручку по первой строке наведённого блока (issue 1: не «прыгает»).
            const ed = editorRef.current;
            if (!ed || ed.isDestroyed || typeof pos !== 'number' || pos < 0) return;
            const dom = ed.view.nodeDOM(pos);
            if (dom instanceof HTMLElement && dragHandleContentRef.current) {
              dragHandleContentRef.current.style.marginTop = `${Math.round((firstLineHeight(dom) - DRAG_HANDLE_H) / 2)}px`;
            }
          }}
        >
          {/* pr-1.5 — чуть больший зазор между кнопками и абзацем (ручка позиционируется правым
              краем к блоку, паддинг отодвигает кнопки левее). marginTop центрирует ручку по
              первой строке блока (issue 1). */}
          <div ref={dragHandleContentRef} className="flex items-center pe-1.5">
            <button
              type="button"
              aria-label="Добавить блок"
              title="Добавить блок ниже"
              // Не drag: mousedown не должен начинать перетаскивание ручки.
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                openBlockMenu();
              }}
              className="flex size-7 items-center justify-center rounded text-muted-foreground/50 transition-colors hover:bg-hover hover:text-muted-foreground"
            >
              <Plus className="size-[18px]" />
            </button>
            <button
              type="button"
              aria-label="Переместить блок"
              title="Потяните, чтобы переместить блок"
              className="flex h-7 w-7 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/50 transition-colors hover:bg-hover hover:text-muted-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-5" />
            </button>
          </div>
        </DragHandle>
      ) : null}
      <EditorContent editor={editor} />
      {/* Меню типов блока по «+» (Notion-style): бэкдроп для клика-мимо + список у курсора. */}
      {blockMenu && editor ? (
        <>
          {/* eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- невидимый бэкдроп для клика-мимо, не элемент управления */}
          <div
            className="fixed inset-0 z-[59]"
            onMouseDown={(e) => {
              e.preventDefault();
              closeBlockMenu();
            }}
          />
          <div
            className="fixed z-[60]"
            style={{ left: `${blockMenu.left}px`, top: `${blockMenu.top}px` }}
          >
            <SuggestionList ref={blockMenuRef} items={SLASH_ITEMS} command={pickBlockType} />
          </div>
        </>
      ) : null}
    </div>
  );
  },
);

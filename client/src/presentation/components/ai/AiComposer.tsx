import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, FileText, ImagePlus, Lightbulb, Paperclip, Sparkles, Square, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import type { AiSelectionRef } from '@/domain/ai-chat/AiSelectionRef';
import { AiSelectionChip } from './AiSelectionChip';
import { composeAiMessage, prepareAiAttachment, type AiAttachmentDraft } from './aiAttachments';
import { useAiActiveRunId } from './aiActiveRun';
import {
  AI_COMPOSER_MAX_LENGTH,
  clampComposerText,
  fitInsertion,
  isComposerBlank,
  normalizePastedText,
  plainTextFromEditable,
} from './composerText';

function moveCaretToEnd(element: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * `execCommand` формально устарел, но остаётся единственным способом положить текст
 * в contenteditable, не сломав нативный undo-стек. Ручная вставка через Range — фолбэк
 * для окружений, где команда не поддерживается.
 */
function insertPlainText(element: HTMLElement, text: string): void {
  if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount) {
    element.append(document.createTextNode(text));
    moveCaretToEnd(element);
    return;
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/**
 * Режим композера.
 *
 * `build` — режим ПО УМОЛЧАНИЮ: агент делает. Есть выделенная зона — промпт уходит
 * правкой сайта тем же путём, что и из правой панели; зоны нет — уходит планировщику
 * с правом предлагать действия над проектом и задачами.
 *
 * `discuss` — «Размышление»: агент только думает. Прав на действия ему не выдают вовсе
 * (сервер не отдаёт actionProtocol), поэтому он физически не может ничего создать —
 * это режим, а не просьба «не трогай».
 */
export type AiComposerMode = 'discuss' | 'build';

/** Тумблер «Размышление». Есть только в студии проекта; без него композер прежний. */
export type AiComposerModeSwitch = {
  readonly mode: AiComposerMode;
  readonly onChange: (mode: AiComposerMode) => void;
};

/** Программное заполнение поля (пресет на пустом чате, чип-подсказка). Токен — нонс. */
export type AiComposerInsert = {
  readonly text: string;
  readonly token: number;
  readonly focus?: boolean;
};

// Плейсхолдер объясняет, куда уйдёт текст. У build их два: с выделенной зоной правка
// адресная, без неё — задача по проекту целиком, и путать эти два случая нельзя.
function placeholderFor(mode: AiComposerMode, hasSelection: boolean): string {
  if (mode === 'discuss') return 'О чём подумаем?';
  return hasSelection ? 'Что изменить в выделенной зоне?' : 'Что сделать в проекте?';
}

export function AiComposer({
  conversationId,
  sending,
  onSend,
  compact = false,
  autoFocus = false,
  modeSwitch,
  selection,
  onOpenSelection,
  insert,
  imageMode,
}: {
  conversationId: string | null;
  sending: boolean;
  onSend: (body: string, mode: AiComposerMode) => Promise<void>;
  compact?: boolean;
  autoFocus?: boolean;
  modeSwitch?: AiComposerModeSwitch;
  // Зона, выделенная в предпросмотре прямо сейчас. У base44 композер о выделении молчит
  // и узнать о нём можно только по отправленному пузырю — здесь по прямому требованию
  // владельца зона видна ДО отправки.
  selection?: AiSelectionRef | null;
  onOpenSelection?: (selection: AiSelectionRef) => void;
  insert?: AiComposerInsert | null;
  imageMode?: {
    enabled: boolean;
    onChange: (enabled: boolean) => void;
    onSend: (prompt: string) => Promise<void>;
  };
}): React.ReactElement {
  const { aiConversationRepository } = useContainer();
  const storageKey = `pf-ai-draft:${conversationId ?? 'new'}`;
  const [body, setBody] = useState(() => {
    try { return sessionStorage.getItem(storageKey) ?? ''; } catch { return ''; }
  });
  const [attachments, setAttachments] = useState<AiAttachmentDraft[]>([]);
  const [cancelling, setCancelling] = useState(false);
  const editor = useRef<HTMLDivElement | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const activeRunId = useAiActiveRunId(conversationId);
  const insertTokenRef = useRef<number | null>(null);
  const submitting = useRef(false);
  const photoMode = imageMode?.enabled === true;
  // Умолчание — «делать»: кнопка «Размышление» выключена, пока её не нажали.
  const mode = modeSwitch?.mode ?? 'build';

  const updateBody = useCallback((value: string): void => {
    setBody(value);
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch { /* sessionStorage unavailable */ }
  }, [storageKey]);

  // Поле не управляется React: содержимое живёт в DOM, чтобы каретка не прыгала на
  // каждый ввод. Программные изменения текста идут только через этот хелпер.
  const setEditorText = useCallback((value: string): void => {
    const element = editor.current;
    if (element) element.textContent = value;
    updateBody(value);
  }, [updateBody]);

  const syncFromEditor = (): void => {
    const element = editor.current;
    if (!element) return;
    let text = plainTextFromEditable(element);
    if (text.length > AI_COMPOSER_MAX_LENGTH) {
      text = clampComposerText(text, AI_COMPOSER_MAX_LENGTH);
      element.textContent = text;
      moveCaretToEnd(element);
    }
    updateBody(text);
  };

  useEffect(() => {
    let draft: string;
    try { draft = sessionStorage.getItem(storageKey) ?? ''; } catch { draft = ''; }
    setBody(draft);
    setAttachments([]);
    if (editor.current) editor.current.textContent = draft;
  }, [storageKey]);

  useEffect(() => {
    if (!autoFocus) return;
    const element = editor.current;
    if (!element) return;
    element.focus();
    moveCaretToEnd(element);
  }, [autoFocus]);

  // Заполнение поля снаружи. Реагируем на токен, а не на текст: повторный клик по тому
  // же чипу-подсказке обязан сработать снова. Композер при этом НЕ перемонтируется —
  // иначе слетал бы фокус, а в референсе после клика по чипу он остаётся на чипе.
  useEffect(() => {
    if (!insert || insertTokenRef.current === insert.token) return;
    insertTokenRef.current = insert.token;
    setEditorText(insert.text);
    if (!insert.focus) return;
    const element = editor.current;
    if (!element) return;
    element.focus();
    moveCaretToEnd(element);
  }, [insert, setEditorText]);

  const addFiles = async (files: FileList | File[]): Promise<void> => {
    if (photoMode) { toast.info('Для генерации фото напишите описание без вложений'); return; }
    const selected = [...files].slice(0, Math.max(0, 8 - attachments.length));
    if (!selected.length) return;
    try {
      const next = await Promise.all(selected.map(prepareAiAttachment));
      setAttachments((current) => [...current, ...next].slice(0, 8));
    } catch {
      toast.error('Не удалось подготовить вложение');
    }
  };

  const insertText = (value: string): void => {
    const element = editor.current;
    if (!element) return;
    const insert = fitInsertion(body, value);
    if (!insert) return;
    if (document.activeElement !== element) {
      element.focus();
      moveCaretToEnd(element);
    }
    insertPlainText(element, insert);
    syncFromEditor();
  };

  const submit = async (): Promise<void> => {
    const value = photoMode ? body.trim() : composeAiMessage(body, attachments);
    if (!value || sending || submitting.current) return;
    if (photoMode && value.length > 8000) { toast.error('Описание фотографии — до 8000 символов'); return; }
    submitting.current = true;
    const previousBody = body;
    const previousAttachments = attachments;
    setEditorText('');
    setAttachments([]);
    try {
      if (photoMode && imageMode) await imageMode.onSend(value);
      else await onSend(value, mode);
      try { sessionStorage.removeItem(storageKey); } catch { /* ignore */ }
    } catch {
      setEditorText(previousBody);
      setAttachments(previousAttachments);
    } finally {
      submitting.current = false;
    }
  };

  const stop = async (): Promise<void> => {
    if (!conversationId || !activeRunId || cancelling) return;
    setCancelling(true);
    try {
      await aiConversationRepository.cancelRun(conversationId, activeRunId);
      toast.success('Генерация остановлена');
    } catch {
      toast.error('Не удалось остановить генерацию');
    } finally {
      setCancelling(false);
    }
  };

  const empty = isComposerBlank(body) && (photoMode || attachments.length === 0);

  return (
    <div className={cn(
      // Поле ИИ — залитая капсула без рамки, как в приложении Claude; фокус — мягкий ореол.
      'pf-field-capsule rounded-3xl bg-muted transition-shadow focus-within:ring-2 focus-within:ring-ring/30',
      compact ? 'pbe-2' : 'pbe-3',
    )}>
      {/* Выделенная зона — над полем ввода, как бейдж в отправленном пузыре. Показываем
          её независимо от режима: выделение принадлежит рабочей области, а не режиму,
          и его появление/исчезновение не должно выглядеть как побочный эффект тумблера. */}
      {selection && (
        <div className="flex min-w-0 items-center gap-2 px-3 pbs-2.5">
          <AiSelectionChip selection={selection} onOpen={onOpenSelection} />
          <span className="min-w-0 truncate text-2xs leading-4 text-muted-foreground">Выделенная зона</span>
        </div>
      )}
      {/* Плейсхолдер и поле лежат в одной ячейке сетки: длинная подсказка переносится,
          как набранный текст, и растягивает поле, а не обрезается у правого края. */}
      <div className="grid grid-cols-1">
        {/* Плейсхолдер прячем по факту непустого DOM, а не по trim: иначе он ляжет под набранные пробелы. */}
        {body === '' && (
          <span aria-hidden="true" className="pointer-events-none col-start-1 row-start-1 min-w-0 select-none whitespace-pre-wrap break-words ps-[14px] pe-3 pbs-3 text-base leading-6 text-muted-foreground/70">
            {photoMode ? 'Опишите фотографию, которую хотите создать' : modeSwitch ? placeholderFor(mode, Boolean(selection)) : 'О чём хотите подумать или что сделать?'}
          </span>
        )}
        <div
          ref={editor}
          role="textbox"
          contentEditable
          suppressContentEditableWarning
          tabIndex={0}
          aria-multiline="true"
          aria-label={photoMode ? 'Описание фотографии' : 'Сообщение для ИИ'}
          className="col-start-1 row-start-1 max-h-[40dvh] min-h-6 w-full min-w-0 overflow-y-auto whitespace-pre-wrap break-words pbe-0 ps-[14px] pe-3 pbs-3 text-base leading-6 outline-none"
          onInput={syncFromEditor}
          onKeyDown={(event) => {
            // IME: во время набора иероглифов Enter подтверждает вариант, а не переносит строку.
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (event.shiftKey) insertText('\n');
            else if (!event.repeat) void submit();
          }}
          onPaste={(event) => {
            const images = [...event.clipboardData.items]
              .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
              .flatMap((item) => item.getAsFile() ? [item.getAsFile()!] : []);
            if (images.length) {
              event.preventDefault();
              void addFiles(images);
              return;
            }
            // contenteditable по умолчанию втягивает HTML со стилями — вставляем только текст.
            event.preventDefault();
            insertText(normalizePastedText(event.clipboardData.getData('text/plain')));
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (event.dataTransfer.files.length) {
              void addFiles(event.dataTransfer.files);
              return;
            }
            insertText(normalizePastedText(event.dataTransfer.getData('text/plain')));
          }}
        />
      </div>
      {attachments.length > 0 && (
        <div className="mbe-2 mbs-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto px-3">
          {attachments.map((attachment) => (
            <div key={attachment.id} className="group relative flex h-14 max-w-[220px] items-center gap-2 rounded-xl bg-background p-1.5 pe-7">
              {attachment.previewUrl ? <img src={attachment.previewUrl} alt="" className="size-10 shrink-0 rounded-lg object-cover" /> : <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-background">{attachment.kind === 'text' ? <FileText className="size-4" /> : <Paperclip className="size-4" />}</span>}
              <span className="min-w-0"><span className="block truncate text-xs font-medium">{attachment.name}</span><span className="block text-2xs text-muted-foreground">{Math.max(1, Math.round(attachment.size / 1024))} КБ</span></span>
              <button type="button" className="absolute end-1 inset-bs-1 grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => setAttachments((items) => items.filter((item) => item.id !== attachment.id))} aria-label={`Убрать ${attachment.name}`}><X className="size-3.5" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="mbs-2 flex flex-wrap items-center gap-1.5 px-2.5">
        <input ref={fileInput} type="file" multiple className="hidden" onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = ''; }} />
        <button type="button" disabled={photoMode} title={photoMode ? 'Для генерации фото напишите описание' : 'Вставьте скрин Ctrl+V или выберите файл'} aria-label="Прикрепить файл" className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-hover hover:text-foreground disabled:opacity-40 max-sm:size-10" onClick={() => fileInput.current?.click()}><Paperclip className="size-4" /></button>
        {/* «Авто» is only a hint: on a 320px phone it pushed the send button onto a second
            row, so below 360px it gives way and the toolbar stays one even line. */}
        <span className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground max-[359px]:hidden"><Sparkles className="size-3.5" /> Авто</span>
        {imageMode && <button
          type="button"
          aria-pressed={photoMode}
          disabled={sending || attachments.length > 0}
          title={attachments.length ? 'Уберите вложения, чтобы включить генерацию фото' : 'Создать фотографию по описанию'}
          onClick={() => imageMode.onChange(!photoMode)}
          aria-label="Генерация фото"
          className={cn('inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium max-[359px]:capitalize transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring active:opacity-80 disabled:opacity-50', photoMode ? 'bg-primary-soft text-primary-ink' : 'bg-muted text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground')}
        ><ImagePlus className="size-3.5 shrink-0" aria-hidden /><span><span className="max-[359px]:hidden">Генерация </span>фото</span></button>}
        <div className="flex-1" />
        {/* Чистый тумблер: коробка кнопки не меняется, меняются только заливка/цвет и
            плейсхолдер поля. Черновик и фокус остаются на месте — поле не перемонтируется. */}
        {modeSwitch && !photoMode && (
          <button
            type="button"
            aria-pressed={modeSwitch.mode === 'discuss'}
            title="Только обдумать, ничего не менять"
            onClick={() => modeSwitch.onChange(modeSwitch.mode === 'discuss' ? 'build' : 'discuss')}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-[5px] rounded-md py-0 ps-1.5 pe-2 text-xs font-medium leading-4',
              'transition-colors duration-150',
              modeSwitch.mode === 'discuss'
                ? 'bg-primary-soft text-primary-ink'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            <Lightbulb className="size-4 shrink-0" aria-hidden />
            Размышление
          </button>
        )}
        {activeRunId && !photoMode ? (
          <button
            type="button"
            onClick={() => void stop()}
            disabled={cancelling}
            aria-label="Остановить генерацию"
            title="Остановить генерацию"
            className="grid size-9 place-items-center rounded-full bg-foreground text-background transition-[color,background-color,border-color,box-shadow,opacity] motion-safe:transition motion-safe:hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100 max-sm:size-10"
          >
            <Square className="size-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void submit()}
            disabled={empty || sending}
            aria-label="Отправить"
            title="Отправить"
            className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground transition-[color,background-color,border-color,box-shadow,opacity] motion-safe:transition motion-safe:hover:scale-105 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:hover:scale-100 max-sm:size-10"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}

import { useId, useMemo, useRef, useState } from 'react';
import { Loader2, Shuffle, Trash2, Search, ImageUp, Link2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { useUpdateProject } from '@/presentation/hooks/useUpdateProject';
import { defaultProjectIcon as FolderIcon } from '@/presentation/layout/projectIcons';
import { EMOJI_CATEGORIES } from './emojiData';
import { EMOJI_KEYWORDS } from './emojiKeywords';
import { LUCIDE_ICONS, LUCIDE_COLORS, LUCIDE_COLOR_MAP } from './lucideIconList';
import { ProjectIconView } from './projectIconView';

// Курируемая палитра (Notion-style) — используется формой «Новый проект» (EmojiGrid).
// Полный набор для пикера иконки проекта живёт в emojiData.ts (EMOJI_CATEGORIES).
export const EMOJI = [
  '🚀', '🎯', '⭐', '🔥', '💡', '📦', '🛠️', '⚙️',
  '💻', '🖥️', '📱', '🌐', '🤖', '🧠', '🔬', '🧪',
  '📈', '📊', '💰', '🏦', '🛒', '🏷️', '📝', '📚',
  '🎵', '🎧', '🎬', '🎨', '📷', '🎮', '🏠', '🏗️',
  '✈️', '🚗', '🌱', '🌍', '☀️', '🌙', '❤️', '✅',
] as const;

const RECENT_KEY = 'pf:recent-emojis';
const RECENT_MAX = 27;

// Все эмодзи одним плоским списком (для фильтра/рандома).
const ALL_EMOJIS: readonly string[] = EMOJI_CATEGORIES.flatMap((c) => c.emojis);

// Случайная иконка из всего набора (кнопка-шафл, Notion-style).
export function randomEmoji(): string {
  return ALL_EMOJIS.length ? ALL_EMOJIS[Math.floor(Math.random() * ALL_EMOJIS.length)] : '🚀';
}

// «Недавние» — только обычные эмодзи. lucide-иконки (`lucide:…`) и картинки (`data:`/URL)
// не годятся для этой сетки (рендерились бы сырым текстом), поэтому не сохраняем/фильтруем их.
export function isPlainEmoji(s: string): boolean {
  return !(
    s.startsWith('lucide:') || s.startsWith('data:') || s.startsWith('http') || s.startsWith('/')
  );
}

export function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string' && isPlainEmoji(x)).slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

export function pushRecent(emoji: string): string[] {
  const next = [emoji, ...loadRecent().filter((e) => e !== emoji)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* localStorage недоступен — просто не персистим */
  }
  return next;
}

// Загруженный файл → квадратный data-URL (клиентский ресайз, без бэкенда): рисуем cover
// в canvas 128×128 и кодируем в webp. Хранится прямо в строковом поле `icon`.
async function fileToIconDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const SIZE = 128;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas недоступен');
  // cover: масштабируем по меньшей стороне, центрируем.
  const scale = Math.max(SIZE / bitmap.width, SIZE / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  ctx.drawImage(bitmap, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.85);
}

type Props = {
  projectId: string;
  icon: string | null;
  onChanged?: (icon: string | null) => void;
  disabled?: boolean;
  // Крупный вариант (для большого заголовка проекта в шапке страницы, Notion-style).
  big?: boolean;
  // Иконка стоит в ОДНОМ flex-ряду с названием проекта (шапка страницы задач). Тогда на
  // десктопе её сторона равна строке названия, чтобы высоту ряда задавало название.
  // Без флага крупный вариант остаётся 48px на всех ширинах — так он живёт в «Обзоре»
  // Студии, где иконка стоит в собственной 64px-рамке и ни с чем не выравнивается.
  titleRow?: boolean;
  // 'inline' (по умолчанию) — квадрат-иконка рядом с заголовком. 'head' — текстовая кнопка
  // «Добавить иконку» в ряду hover-действий шапки (когда иконки нет, чтобы название не
  // получало лишний левый отступ от пустого инлайн-триггера).
  variant?: 'inline' | 'head';
};

// Иконка проекта рядом с заголовком. Клик открывает пикер с тремя вкладками (Notion-style):
// «Эмодзи» (категории + недавние), «Иконки» (lucide), «Загрузить» (файл/ссылка). Сверху —
// фильтр, справа — «случайная» и «убрать». Сама иконка занимает квадрат целиком.
export function ProjectIconPicker({ projectId, icon, onChanged, disabled = false, big = false, titleRow = false, variant = 'inline' }: Props): React.ReactElement {
  const { submit, saving } = useUpdateProject();
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [tab, setTab] = useState<'emoji' | 'icons' | 'upload'>('emoji');
  const [query, setQuery] = useState('');

  // Геометрия крупного варианта.
  // `titleRow`: сторона квадрата на десктопе = ровно одна строка названия проекта
  // (EditableProjectTitle рендерит text-[2rem] × leading-[1.2] = 38.4px = 2.4rem). Всё, что
  // выше строки, начинает задавать высоту flex-ряда: при size-12 (48px) ряд выходил 48px
  // вместо эталонных 38px (MEASURED.md §2 — название y=80, h=38), само название центрировалось
  // на 4.8px ниже, а вкладки и доска под ним съезжали на 9.6px. Теперь высоту ряда держит
  // название, как в эталоне. Мобилу оставляем 48px: там это тач-цель, а не декор (глобальное
  // min-height:44px сюда не достаёт — в классе есть подстрока `size-`).
  const bigBoxClass = titleRow ? 'size-12 sm:size-[2.4rem]' : 'size-12';
  // Эмодзи — 0.78 стороны квадрата: чуть меньше, чтобы глиф гарантированно влез целиком
  // (37.6/48 на мобиле, 30/38.4 на десктопе).
  const bigEmojiClass = titleRow ? 'text-[2.35rem] sm:text-[1.875rem]' : 'text-[2.35rem]';
  // pixelSize уходит в inline-style (lucide-иконки), медиазапросом его не переключить — для
  // ряда названия берём одно число с той же долей стороны, что и раньше: 32/38.4 = 40/48 = 0.83.
  const bigPixelSize = titleRow ? 32 : 40;

  const choose = async (next: string | null): Promise<void> => {
    if (disabled) return;
    setOpen(false);
    if (next && next !== icon && isPlainEmoji(next)) setRecent(pushRecent(next));
    if (next === icon) return;
    try {
      await submit(projectId, { icon: next });
      onChanged?.(next);
    } catch (e) {
      toast.error(`Не удалось сменить иконку: ${(e as Error).message}`);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {variant === 'head' ? (
          // Текстовая кнопка «Добавить иконку» для ряда hover-действий шапки (Notion-style).
          // Геометрия — 1:1 с соседней HeadToolButton (TasksPage): sm:min-h-7 + sm:py-0 даёт
          // ровно 28px, как у ряда-контейнера (sm:h-7) и как в MEASURED.md §2. Без них
          // натуральная высота была 31.5px (19.5 текста + 12 паддинга): кнопка вылезала из
          // ряда на 1.75px сверху и снизу, съедала зазор до названия, а её ховер-подложка
          // была выше подложки соседней кнопки. Мобильные min-h-10/py-1.5 не трогаем —
          // это тач-цель (плюс глобальный min-height:44px из globals.css: в классе нет
          // подстроки `size-`, значит правило действует и здесь, как у HeadToolButton).
          <button
            type="button"
            disabled={saving || disabled}
            aria-label="Добавить иконку проекта"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:opacity-50 sm:min-h-7 sm:rounded-md sm:py-0 sm:text-ui [&>svg]:shrink-0"
          >
            {saving ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <FolderIcon className="size-4" />}
            <span className="sm:hidden">Иконка</span>
            <span className="hidden sm:inline">Добавить иконку</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={saving || disabled}
            aria-label={icon ? 'Сменить иконку проекта' : 'Добавить иконку проекта'}
            title="Иконка проекта"
            className={cn(
              'shrink-0 cursor-pointer select-none leading-none disabled:opacity-50',
              icon || saving
                ? cn('grid place-items-center overflow-clip rounded-md', big ? bigBoxClass : 'size-9')
                : cn('grid place-items-center rounded-md', 'size-9'),
            )}
          >
            {saving ? (
              <Loader2 className="size-5 motion-safe:animate-spin text-muted-foreground" />
            ) : icon ? (
              <ProjectIconView
                icon={icon}
                pixelSize={big ? bigPixelSize : 26}
                className={big ? bigEmojiClass : 'text-[1.5rem]'}
              />
            ) : (
              <FolderIcon className="size-8 text-muted-foreground" />
            )}
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[24rem] max-w-[94vw] overflow-hidden p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          {/* Шапка: вкладки + «случайная» + «убрать». */}
          <div className="flex items-center gap-1 border-be px-2 py-1.5">
            <TabsList className="h-7 gap-0.5 bg-transparent p-0">
              <TabsTrigger value="emoji" className="h-7 px-2 text-xs">Эмодзи</TabsTrigger>
              <TabsTrigger value="icons" className="h-7 px-2 text-xs">Иконки</TabsTrigger>
              <TabsTrigger value="upload" className="h-7 px-2 text-xs">Загрузить</TabsTrigger>
            </TabsList>
            <div className="ms-auto flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void choose(randomEmoji())}
                aria-label="Случайная иконка"
                title="Случайная иконка"
                className="grid size-7 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              >
                <Shuffle className="size-4" />
              </button>
              {icon && (
                <button
                  type="button"
                  onClick={() => void choose(null)}
                  aria-label="Убрать иконку"
                  title="Убрать иконку"
                  className="grid size-7 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          </div>

          {/* Фильтр — для «Эмодзи» и «Иконки». */}
          {tab !== 'upload' && (
            <div className="border-be px-2 py-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute start-2 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Фильтр…"
                  aria-label="Фильтр иконок"
                  className="h-7 w-full rounded-md border bg-transparent ps-7 pe-2 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-foreground/30"
                />
              </div>
            </div>
          )}

          <TabsContent value="emoji" className="m-0">
            <EmojiPane query={query} recent={recent} current={icon} onPick={(e) => void choose(e)} />
          </TabsContent>
          <TabsContent value="icons" className="m-0">
            <IconsPane query={query} current={icon} onPick={(value) => void choose(value)} />
          </TabsContent>
          <TabsContent value="upload" className="m-0">
            <UploadPane onPick={(url) => void choose(url)} />
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}

// ── Вкладка «Эмодзи» ────────────────────────────────────────────────────────
export function EmojiPane({
  query,
  recent,
  current,
  onPick,
}: {
  query: string;
  recent: string[];
  current: string | null;
  onPick: (emoji: string) => void;
}): React.ReactElement {
  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!q) return null;
    return ALL_EMOJIS.filter((e) => e === query || (EMOJI_KEYWORDS[e] ?? '').includes(q));
  }, [q, query]);

  return (
    <div className="pf-scroll-visible max-h-[46vh] min-h-[12rem] p-2">
      {filtered ? (
        filtered.length > 0 ? (
          <EmojiGridInner emojis={filtered} current={current} onPick={onPick} />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Ничего не найдено</p>
        )
      ) : (
        <>
          {recent.length > 0 && (
            <EmojiSection label="Недавние" emojis={recent} current={current} onPick={onPick} />
          )}
          {EMOJI_CATEGORIES.map((c) => (
            <EmojiSection key={c.id} label={c.label} emojis={c.emojis} current={current} onPick={onPick} />
          ))}
        </>
      )}
    </div>
  );
}

// ── Вкладка «Иконки» (lucide) ───────────────────────────────────────────────
// onPick получает готовую строку иконки `lucide:<Name>[:<colorKey>]`.
export function IconsPane({
  query,
  current,
  onPick,
}: {
  query: string;
  current: string | null;
  onPick: (value: string) => void;
}): React.ReactElement {
  const [color, setColor] = useState('default');
  const q = query.trim().toLowerCase();
  const items = useMemo(
    () => (q ? LUCIDE_ICONS.filter((i) => i.keywords.includes(q) || i.name.toLowerCase().includes(q)) : LUCIDE_ICONS),
    [q],
  );
  const currentName = current?.startsWith('lucide:') ? current.slice('lucide:'.length).split(':')[0] : null;
  const previewHex = LUCIDE_COLOR_MAP[color]; // undefined для 'default'
  const compose = (name: string): string => `lucide:${name}${color !== 'default' ? `:${color}` : ''}`;

  return (
    <div className="pf-scroll-visible max-h-[46vh] min-h-[12rem]">
      {/* Палитра цветов (Notion-style) — закреплена сверху. */}
      <div className="sticky inset-bs-0 z-10 flex flex-wrap items-center gap-1.5 border-be bg-popover px-2 py-2">
        {LUCIDE_COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setColor(c.key)}
            aria-label={c.label}
            title={c.label}
            className={cn(
              'size-5 rounded-full border border-border transition',
              color === c.key && 'ring-2 ring-primary ring-offset-1 ring-offset-popover',
            )}
            style={{ backgroundColor: c.hex || undefined }}
          >
            {/* «По умолчанию» — точка цвета текста. */}
            {!c.hex && <span className="block size-full rounded-full bg-foreground/70" />}
          </button>
        ))}
      </div>

      <div className="p-2">
        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Ничего не найдено</p>
        ) : (
          <div className="grid grid-cols-8 gap-0.5">
            {items.map(({ name, Icon }) => (
              <button
                key={name}
                type="button"
                onClick={() => onPick(compose(name))}
                aria-label={`Иконка ${name}`}
                title={name}
                className={cn(
                  'grid aspect-square place-items-center rounded-md text-muted-foreground transition-colors hover:bg-hover',
                  !previewHex && 'hover:text-foreground',
                  name === currentName && 'bg-primary-soft ring-1 ring-primary/40',
                )}
              >
                <Icon className="size-5" style={{ color: previewHex }} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Вкладка «Загрузить» ─────────────────────────────────────────────────────
export function UploadPane({ onPick }: { onPick: (url: string) => void }): React.ReactElement {
  const fileRef = useRef<HTMLInputElement>(null);
  const linkId = useId();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');

  const handleFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setBusy(true);
    try {
      onPick(await fileToIconDataUrl(file));
    } catch (e) {
      toast.error(`Не удалось загрузить: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[12rem] space-y-3 p-3">
      <button
        type="button"
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        className="flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed py-8 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-hover disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-5 motion-safe:animate-spin" /> : <ImageUp className="size-5" />}
        {busy ? 'Загрузка…' : 'Выбрать файл'}
        <span className="text-xs text-muted-foreground/70">PNG, JPG, WEBP, GIF — квадрат 128×128</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      {/* Ссылка на изображение. */}
      <div className="space-y-1.5">
        <label htmlFor={linkId} className="text-xs text-muted-foreground">Или вставьте ссылку на картинку</label>
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute start-2 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              id={linkId}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://…"
              className="h-8 w-full rounded-md border bg-transparent ps-7 pe-2 text-sm outline-none placeholder:text-muted-foreground/70 focus:border-foreground/30"
            />
          </div>
          <button
            type="button"
            disabled={!/^https?:\/\//.test(link.trim())}
            onClick={() => onPick(link.trim())}
            className="h-8 shrink-0 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            Ок
          </button>
        </div>
      </div>
    </div>
  );
}

// Секция эмодзи одной категории (заголовок + сетка кнопок).
function EmojiSection({
  label,
  emojis,
  current,
  onPick,
}: {
  label: string;
  emojis: readonly string[];
  current: string | null;
  onPick: (emoji: string) => void;
}): React.ReactElement {
  return (
    <div className="mbe-2 last:mbe-0">
      <p className="mbe-1 px-1 text-2xs font-medium text-muted-foreground/70">
        {label}
      </p>
      <EmojiGridInner emojis={emojis} current={current} onPick={onPick} />
    </div>
  );
}

function EmojiGridInner({
  emojis,
  current,
  onPick,
}: {
  emojis: readonly string[];
  current: string | null;
  onPick: (emoji: string) => void;
}): React.ReactElement {
  return (
    <div className="grid grid-cols-9 gap-0.5">
      {emojis.map((e, i) => (
        <button
          key={`${e}-${i}`}
          type="button"
          onClick={() => onPick(e)}
          aria-label={`Иконка ${e}`}
          className={cn(
            'grid aspect-square place-items-center rounded-md text-xl leading-none transition-colors hover:bg-hover',
            e === current && 'bg-primary-soft ring-1 ring-primary/40',
          )}
        >
          <span aria-hidden>{e}</span>
        </button>
      ))}
    </div>
  );
}

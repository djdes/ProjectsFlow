// Слияние задач перетаскиванием: «удержал карточку над серединой другой ~500 мс» →
// цель раскрывается, бросок открывает окно подтверждения. Быстрый пролёт — обычная
// перестановка. Чистая логика + поиск карточки под указателем по data-merge-task-id.

export type CardHit = { readonly taskId: string; readonly rect: { readonly top: number; readonly height: number } };

export const MERGE_HOLD_MS = 500;
const CENTER_FROM = 0.25;
const CENTER_TO = 0.75;

export type MergeHoverTracker = {
  // Возвращает id «раскрытой» карточки или null.
  update(hit: CardHit | null, pointerY: number, now: number): string | null;
  // Пересчитать по последнему положению: dnd-kit не шлёт onDragMove, пока указатель стоит.
  tick(now: number): string | null;
  // Текущий кандидат в центральной зоне и сколько мс осталось до раскрытия (null — нет ожидания).
  pendingHold(now: number): { readonly taskId: string; readonly remainingMs: number } | null;
  reset(): void;
};

export function createMergeHoverTracker(opts: { holdMs?: number } = {}): MergeHoverTracker {
  const holdMs = opts.holdMs ?? MERGE_HOLD_MS;
  let candidate: string | null = null;
  let since = 0;
  return {
    tick(now) {
      return candidate !== null && now - since >= holdMs ? candidate : null;
    },
    pendingHold(now) {
      if (candidate === null) return null;
      const remainingMs = holdMs - (now - since);
      return remainingMs > 0 ? { taskId: candidate, remainingMs } : null;
    },
    update(hit, pointerY, now) {
      const inCenter =
        hit !== null &&
        pointerY >= hit.rect.top + hit.rect.height * CENTER_FROM &&
        pointerY <= hit.rect.top + hit.rect.height * CENTER_TO;
      if (!hit || !inCenter) {
        candidate = null;
        return null;
      }
      if (candidate !== hit.taskId) {
        candidate = hit.taskId;
        since = now;
      }
      return now - since >= holdMs ? candidate : null;
    },
    reset() {
      candidate = null;
    },
  };
}

export const MERGE_CARD_ATTR = 'data-merge-task-id';

// Карточка под указателем (кроме перетаскиваемой): ближайший предок с data-merge-task-id.
export function findCardUnderPointer(x: number, y: number, activeTaskId: string): CardHit | null {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return null;
  for (const el of document.elementsFromPoint(x, y)) {
    const card = el.closest(`[${MERGE_CARD_ATTR}]`);
    if (!card) continue;
    const taskId = card.getAttribute(MERGE_CARD_ATTR);
    if (!taskId || taskId === activeTaskId) continue;
    const r = card.getBoundingClientRect();
    return { taskId, rect: { top: r.top, height: r.height } };
  }
  return null;
}

// Настоящие координаты указателя на время перетаскивания. delta из dnd-kit сдвинута на
// прокрутку контейнеров (scrollAdjustedTranslate): пока колонка автопрокручивается,
// «старт + delta» уезжает от курсора и попадает в соседнюю карточку.
export function trackPointer(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  onMove: (x: number, y: number) => void,
): () => void {
  const onPointer = (e: Event): void => {
    const p = e as unknown as { clientX?: number; clientY?: number };
    if (typeof p.clientX === 'number' && typeof p.clientY === 'number') onMove(p.clientX, p.clientY);
  };
  const onTouch = (e: Event): void => {
    const t = (e as unknown as { touches?: ArrayLike<{ clientX: number; clientY: number }> }).touches?.[0];
    if (t) onMove(t.clientX, t.clientY);
  };
  const opts = { capture: true, passive: true } as const;
  target.addEventListener('pointermove', onPointer, opts);
  target.addEventListener('touchmove', onTouch, opts);
  return () => {
    target.removeEventListener('pointermove', onPointer, opts);
    target.removeEventListener('touchmove', onTouch, opts);
  };
}

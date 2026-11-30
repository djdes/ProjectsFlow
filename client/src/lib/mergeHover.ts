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

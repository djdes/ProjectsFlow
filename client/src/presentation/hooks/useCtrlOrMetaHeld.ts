import { useEffect, useSyncExternalStore } from 'react';

// Глобальное состояние «зажат ли Ctrl (или ⌘ на macOS)». Один ref-counted набор слушателей
// на всё приложение: переключает data-pf-ctrl-held на <html> (для CSS-реакции 100–300+
// AcceptedCard без React-ререндера), а также поддерживает подписку через useCtrlOrMetaHeld.
let held = false;
const listeners = new Set<() => void>();
let attrRefs = 0;
let attached = false;

function syncRootAttr(next: boolean): void {
  if (typeof document === 'undefined') return;
  if (next) document.documentElement.setAttribute('data-pf-ctrl-held', 'true');
  else document.documentElement.removeAttribute('data-pf-ctrl-held');
}

function emit(): void {
  for (const l of listeners) l();
}

function setHeld(next: boolean): void {
  if (next === held) return;
  held = next;
  syncRootAttr(next);
  emit();
}

// На keydown/keyup флаги ctrlKey/metaKey уже отражают актуальное состояние модификатора
// (в т.ч. keyup самого Ctrl приходит с ctrlKey=false) — одного обработчика хватает для обоих.
function onKey(e: KeyboardEvent): void {
  setHeld(e.ctrlKey || e.metaKey);
}

// Уводя фокус/скрывая вкладку, keyup можно не получить — сбрасываем, чтобы флаг не «залип».
function reset(): void {
  setHeld(false);
}

function ensureAttached(): void {
  if (attached || typeof window === 'undefined') return;
  attached = true;
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);
}

function maybeDetach(): void {
  if (!attached || listeners.size > 0 || attrRefs > 0) return;
  attached = false;
  window.removeEventListener('keydown', onKey);
  window.removeEventListener('keyup', onKey);
  window.removeEventListener('blur', reset);
  document.removeEventListener('visibilitychange', reset);
  setHeld(false);
}

function subscribe(cb: () => void): () => void {
  ensureAttached();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    maybeDetach();
  };
}

/**
 * Подключает общий слушатель Ctrl/⌘ для CSS-атрибута `data-pf-ctrl-held` на `<html>`
 * без подписки компонента на React-состояние (0 ре-рендеров карточек при нажатии Ctrl/⌘).
 */
export function useCtrlOrMetaHeldAttr(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    attrRefs += 1;
    ensureAttached();
    return () => {
      attrRefs = Math.max(0, attrRefs - 1);
      maybeDetach();
    };
  }, [enabled]);
}

export function useCtrlOrMetaHeld(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => held,
    () => false,
  );
}

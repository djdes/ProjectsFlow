import { useCallback, useRef, useState } from 'react';
import { TASK_PAGE_WIDE_KEY, TASK_PEEK_MODE_KEY, readPeekMode, type PeekMode } from './drawerStorage';

export function useDrawerChrome() {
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
  return { topZoneHover, versionsOpen, setVersionsOpen, enterTopZone, leaveTopZone, asPageWide, toggleAsPageWide, peekMode, setPeekMode };
}


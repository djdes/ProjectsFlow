import { useEffect, useRef, useState } from 'react';
import type { TaskDrawerState } from './types';

export function useStickyTitle(state: TaskDrawerState | null, openTaskId: string | null, editTaskId: string | null) {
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
  return { titleSentinelRef, stickyBarRef, showStickyTitle, scrollToTaskTop };
}


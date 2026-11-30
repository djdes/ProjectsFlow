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

export function isInteractiveOutsideTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_OUTSIDE_SELECTOR) !== null;
}

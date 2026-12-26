// Counts real input on the page (never its content) since the last API call. The server uses it
// to tell a person from a program copying the product.

// `click` too: screen readers activate controls without pointer events.
const EVENTS = ['pointermove', 'pointerdown', 'touchstart', 'touchmove', 'keydown', 'wheel', 'click'] as const;

let count = 0;

export function trackUiSignals(target: Pick<Window, 'addEventListener'>): void {
  const onEvent = (event: Event): void => {
    if (event.isTrusted) count += 1;
  };
  for (const name of EVENTS) target.addEventListener(name, onEvent, { capture: true, passive: true });
}

// Value of the X-UI-Signals header; the counter starts over.
export function takeUiSignals(webdriver: boolean = navigatorIsAutomated()): string {
  const humanEvents = count;
  count = 0;
  return `w=${webdriver ? 1 : 0};h=${humanEvents}`;
}

function navigatorIsAutomated(): boolean {
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

if (typeof window !== 'undefined') trackUiSignals(window);

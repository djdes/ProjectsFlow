import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import type { ConfirmFn, ConfirmOptions } from './confirm-dialog';

// Loaded after the DOM globals exist: react-dom and Radix portals read `document` on load.
const { createRoot } = await import('react-dom/client');
const { ConfirmProvider, useConfirm } = await import('./confirm-dialog');
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let confirmFn: ConfirmFn | null = null;
function Probe({ onReady }: { onReady: (confirm: ConfirmFn) => void }): null {
  const confirm = useConfirm();
  React.useEffect(() => onReady(confirm), [confirm, onReady]);
  return null;
}

async function mount(): Promise<{ root: Root; host: HTMLElement }> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(ConfirmProvider, null, React.createElement(Probe, { onReady: (fn: ConfirmFn) => { confirmFn = fn; } })));
  });
  return { root, host };
}

// Returns the promise in a wrapper: an async function that returned it directly would
// adopt it and wait for the answer while the dialog is still open.
async function ask(options: ConfirmOptions): Promise<{ answer: Promise<boolean> }> {
  let answer: Promise<boolean> | undefined;
  await act(async () => {
    answer = confirmFn!(options);
  });
  return { answer: answer! };
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function buttonByText(text: string): HTMLButtonElement {
  const found = Array.from(dialog()?.querySelectorAll('button') ?? []).find((b) => b.textContent?.trim() === text);
  assert.ok(found, `button "${text}" is rendered in the dialog`);
  return found;
}

async function clickButton(text: string): Promise<void> {
  await act(async () => buttonByText(text).click());
}

const DELETE_OPTIONS: ConfirmOptions = {
  description: 'Удалить комментарий?',
  confirmLabel: 'Удалить',
  destructive: true,
};

test('the dialog shows the question and resolves true only on the confirm button', async () => {
  const { root, host } = await mount();
  const { answer: pending } = await ask(DELETE_OPTIONS);

  assert.ok(dialog(), 'dialog is open');
  assert.match(dialog()!.textContent ?? '', /Удалить комментарий\?/);

  await clickButton('Удалить');
  assert.equal(await pending, true);
  assert.equal(dialog(), null, 'dialog closes after confirming');

  await act(async () => root.unmount());
  host.remove();
});

test('cancel, Escape and the close control all resolve false', async () => {
  const { root, host } = await mount();

  const { answer: byCancel } = await ask(DELETE_OPTIONS);
  await clickButton('Отмена');
  assert.equal(await byCancel, false);

  const { answer: byEscape } = await ask(DELETE_OPTIONS);
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(await byEscape, false);
  assert.equal(dialog(), null);

  const { answer: byClose } = await ask(DELETE_OPTIONS);
  await act(async () => {
    document.querySelector<HTMLElement>('[data-pf-window-close]')?.click();
  });
  assert.equal(await byClose, false);

  await act(async () => root.unmount());
  host.remove();
});

test('destructive confirms move focus to the safe cancel button; others focus confirm', async () => {
  const { root, host } = await mount();

  await ask(DELETE_OPTIONS);
  assert.equal(document.activeElement?.textContent?.trim(), 'Отмена');
  await clickButton('Отмена');

  await ask({ description: 'Перенести задачу в «Готово»?', confirmLabel: 'Перенести' });
  assert.equal(document.activeElement?.textContent?.trim(), 'Перенести');
  await clickButton('Перенести');

  await act(async () => root.unmount());
  host.remove();
});

test('a newer request settles the unanswered one as false', async () => {
  const { root, host } = await mount();

  const { answer: first } = await ask(DELETE_OPTIONS);
  const { answer: second } = await ask({ description: 'Второй вопрос?' });
  assert.equal(await first, false);

  await clickButton('Подтвердить');
  assert.equal(await second, true);

  await act(async () => root.unmount());
  host.remove();
});

test('unmounting the provider with a pending question resolves it as false', async () => {
  const { root, host } = await mount();
  const { answer: pending } = await ask(DELETE_OPTIONS);

  await act(async () => root.unmount());
  host.remove();
  assert.equal(await pending, false);
});

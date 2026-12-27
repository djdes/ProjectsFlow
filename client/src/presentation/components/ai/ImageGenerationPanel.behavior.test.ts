import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';

// Loaded after the DOM globals exist: react-dom and Radix portals read `document` on load.
const { createRoot } = await import('react-dom/client');
const { ContainerProvider } = await import('@/infrastructure/di/container');
const { ImageGenerationPanel } = await import('./ImageGenerationPanel');

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const REFUSED = 'Доступ к ИИ-шлюзу выдаёт администратор ProjectsFlow.';

test('a refused create stays on screen while the list keeps polling, until the next try', async () => {
  const originalFetch = globalThis.fetch;
  let refuse = true;
  let listCalls = 0;
  globalThis.fetch = async (_url, init) => {
    const json = (body: unknown, status = 200): Response =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (init?.method === 'POST') {
      return refuse
        ? json({ error: 'ai_gateway_forbidden', message: REFUSED }, 403)
        : json({ id: 'job-1', prompt: 'Кружка', status: 'queued', error: null, imageUrl: null });
    }
    listCalls++;
    return json({ items: [] });
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const alerts = (): string[] => [...host.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? '');
  const submit = async (): Promise<void> => {
    const prompt = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(prompt, 'Кружка');
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  };
  try {
    await act(async () => root.render(React.createElement(ContainerProvider, null, React.createElement(ImageGenerationPanel))));
    await submit();
    assert.deepEqual(alerts(), [REFUSED]);
    const before = listCalls;
    // Simulate a real tab return (blur -> away > 15s -> focus), as ImageGenerationPanel uses onTabReturn.
    const realNow = performance.now.bind(performance);
    const ownNow = Object.getOwnPropertyDescriptor(performance, 'now');
    await act(async () => window.dispatchEvent(new Event('blur')));
    Object.defineProperty(performance, 'now', { configurable: true, value: () => realNow() + 60_000 });
    try {
      await act(async () => window.dispatchEvent(new Event('focus')));
    } finally {
      if (ownNow) Object.defineProperty(performance, 'now', ownNow);
      else delete (performance as { now?: unknown }).now;
    }
    assert.equal(listCalls, before + 1, 'the list was re-read');
    assert.deepEqual(alerts(), [REFUSED], 'a successful poll does not hide the refusal');

    refuse = false;
    await submit();
    assert.deepEqual(alerts(), []);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    globalThis.fetch = originalFetch;
  }
});

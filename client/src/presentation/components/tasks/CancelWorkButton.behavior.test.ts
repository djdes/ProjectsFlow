import { GlobalRegistrator } from '@happy-dom/global-registrator';
GlobalRegistrator.register();
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import type { Task } from '@/domain/task/Task';

// Loaded after the DOM globals exist: react-dom and Radix portals read `document` on load.
const { createRoot } = await import('react-dom/client');
const { ContainerProvider } = await import('@/infrastructure/di/container');
const { ConfirmProvider } = await import('@/components/ui/confirm-dialog');
const { CancelWorkButton } = await import('./CancelWorkButton');

(globalThis as typeof globalThis & { React: typeof React }).React = React;

// The worker cancel request is confirmed in the in-app dialog, so the tree needs its provider.
const withProviders = (child: React.ReactElement): React.ReactElement =>
  React.createElement(ContainerProvider, null, React.createElement(ConfirmProvider, null, child));

test('read-only task does not expose worker cancellation', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(withProviders(
      React.createElement(CancelWorkButton, {
        task: { id: 'foreign', projectId: 'project', status: 'in_progress', canEdit: false, ralphCancelRequestedAt: null } as Task,
        workerRunning: true, onChanged: () => {},
      }))));
    assert.equal(host.querySelector('button'), null);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test('editor who does not manage the task can stop a running worker, but gets no other edit controls', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(withProviders(
      React.createElement(CancelWorkButton, {
        task: { id: 'foreign', projectId: 'project', status: 'in_progress', canEdit: false, canCancelWork: true, ralphCancelRequestedAt: null } as Task,
        workerRunning: true, onChanged: () => {},
      }))));
    assert.match(host.textContent!, /Отменить работу/);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

test('revoke applies the response without a parent refetch, errors retain pending, fresh props win', async () => {
  const source = {
    id: 'task', projectId: 'project', status: 'in_progress',
    assignee: { userId: 'user', displayName: 'Пользователь', avatarUrl: null },
    createdAt: new Date(0), updatedAt: new Date(0),
    ralphCancelRequestedAt: new Date(), ralphCancelRequestedBy: 'user',
    ralphCancelRequestedByDisplayName: 'Пользователь',
  } as Task;
  const originalFetch = globalThis.fetch;
  let fail = true;
  let changes = 0;
  globalThis.fetch = async (_url, init) => {
    assert.equal(init?.method, 'DELETE');
    return new Response(JSON.stringify(fail ? { error: 'failure' } : {
      task: { ...source, ralphCancelRequestedAt: null, ralphCancelRequestedBy: null,
        ralphCancelRequestedByDisplayName: null },
    }), { status: fail ? 500 : 200, headers: { 'Content-Type': 'application/json' } });
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = async (task: Task) => act(async () => {
    root.render(withProviders(
      React.createElement(CancelWorkButton, { task, onChanged: () => { changes++; } })));
  });
  const click = async () => act(async () => {
    host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  try {
    await render(source);
    await click();
    assert.match(host.textContent!, /Отозвать запрос/);
    assert.equal(changes, 0);
    fail = false;
    await click();
    assert.doesNotMatch(host.textContent!, /Отмена запрошена/);
    assert.match(host.textContent!, /Отменить работу/);
    assert.equal(changes, 1);
    await render(source); // The parent still has the original task.
    assert.doesNotMatch(host.textContent!, /Отозвать запрос/);
    await render({ ...source, updatedAt: new Date() }); // A new request from SSE.
    assert.match(host.textContent!, /Отозвать запрос/);
  } finally {
    globalThis.fetch = originalFetch;
    await act(async () => root.unmount());
    host.remove();
  }
});

test('a resumed worker remains stoppable in review; completed review has no stop control', async () => {
  const task = { id: 't', projectId: 'p', status: 'pending_approval', ralphCancelRequestedAt: null,
    assignee: { userId: 'u', displayName: 'Пользователь', avatarUrl: null }, createdAt: new Date(), updatedAt: new Date() } as Task;
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const fetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /\/projects\/p\/tasks\/t\/ralph-cancel$/);
    assert.equal(init?.method, 'POST');
    requests++;
    return new Response(JSON.stringify({ task: { ...task, ralphCancelRequestedAt: new Date(), ralphCancelRequestedBy: 'u' } }), { headers: { 'Content-Type': 'application/json' } });
  };
  const render = async (workerRunning: boolean) => act(async () => {
    root.render(withProviders(
      React.createElement(CancelWorkButton, { task, workerRunning, onChanged: () => {} })));
  });
  try {
    await render(false);
    assert.equal(host.querySelector('button'), null);
    await render(true);
    assert.match(host.textContent!, /Отменить работу/);
    await act(async () => { host.querySelector('button')!.click(); });
    await act(async () => {
      const confirmButton = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
        .find((b) => b.textContent?.trim() === 'Отправить запрос');
      confirmButton!.click();
    });
    assert.equal(requests, 1);
    assert.match(host.textContent!, /Остановка ещё не подтверждена/);
  } finally {
    globalThis.fetch = fetch;
    await act(async () => root.unmount()); host.remove();
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PUBLIC_APPEARANCE, type Project } from '../../domain/project/Project.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import {
  GetDispatchedProjectsSignature,
  computeDispatchedProjectsSignature,
} from './GetDispatchedProjectsSignature.js';

function makeProject(over: Partial<Project> & { id: string; name: string }): Project {
  return {
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    icon: null,
    status: 'active',
    gitRepoUrl: 'https://github.com/org/repo',
    kbRepoFullName: null,
    kbKind: 'local',
    financeVisibility: 'owner',
    dispatcherUserId: 'dispatcher-1',
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    updatedAt: new Date('2026-06-02T12:00:00.000Z'),
    ...over,
  };
}

function createUseCase(list: readonly Project[], onCall?: (userId: string) => void) {
  const projects = {
    listDispatchedByUser: async (userId: string) => {
      onCall?.(userId);
      return [...list];
    },
  } as unknown as Pick<ProjectRepository, 'listDispatchedByUser'>;
  return new GetDispatchedProjectsSignature({ projects });
}

test('runs a single project query and returns deterministic SHA-256 independent of row order', async () => {
  const pA = makeProject({
    id: 'aaa-1',
    name: 'Alpha',
    gitRepoUrl: 'https://github.com/org/alpha',
    kbKind: 'github',
    kbRepoFullName: 'org/alpha-kb',
    updatedAt: new Date('2026-06-10T08:00:00.000Z'),
  });
  const pB = makeProject({
    id: 'bbb-2',
    name: 'Beta',
    gitRepoUrl: null,
    kbKind: 'none',
    updatedAt: new Date('2026-06-11T09:30:00.000Z'),
  });

  const calls: string[] = [];
  const res1 = await createUseCase([pA, pB], (uid) => calls.push(uid)).execute('dispatcher-1');
  const res2 = await createUseCase([pB, pA]).execute('dispatcher-1');

  assert.deepEqual(calls, ['dispatcher-1']);
  assert.match(res1.signature, /^[a-f0-9]{64}$/);
  assert.equal(res1.signature, res2.signature);
  assert.equal(res1.signature, computeDispatchedProjectsSignature([pB, pA]));
  assert.equal(res1.count, 2);
  assert.deepEqual(res1.projects, [
    {
      id: 'aaa-1',
      name: 'Alpha',
      updatedAt: '2026-06-10T08:00:00.000Z',
      gitRepoUrl: 'https://github.com/org/alpha',
      hasKb: true,
    },
    {
      id: 'bbb-2',
      name: 'Beta',
      updatedAt: '2026-06-11T09:30:00.000Z',
      gitRepoUrl: null,
      hasKb: false,
    },
  ]);
});

test('handles empty dispatched project list deterministically', async () => {
  const res = await createUseCase([]).execute('dispatcher-empty');
  assert.match(res.signature, /^[a-f0-9]{64}$/);
  assert.equal(res.count, 0);
  assert.deepEqual(res.projects, []);
  assert.equal(res.signature, computeDispatchedProjectsSignature([]));
});

test('signature changes when any sync-relevant project metadata changes', async () => {
  const base = makeProject({
    id: 'p-1',
    name: 'App',
    gitRepoUrl: 'https://github.com/org/app',
    kbKind: 'github',
    kbRepoFullName: 'org/app-kb',
    appRepoFullName: 'org/pf-app-12345678',
    multiTaskWorker: false,
    updatedAt: new Date('2026-06-10T08:00:00.000Z'),
  });

  const baseSig = computeDispatchedProjectsSignature([base]);

  const mutations: Array<[string, Project]> = [
    ['name changed', { ...base, name: 'App Renamed' }],
    ['gitRepoUrl changed', { ...base, gitRepoUrl: 'https://github.com/org/app-v2' }],
    ['kbKind changed', { ...base, kbKind: 'local' }],
    ['kbRepoFullName changed', { ...base, kbRepoFullName: 'org/app-kb-2' }],
    ['appRepoFullName changed', { ...base, appRepoFullName: null }],
    ['multiTaskWorker toggled', { ...base, multiTaskWorker: true }],
    ['status changed', { ...base, status: 'paused' }],
    ['updatedAt bumped', { ...base, updatedAt: new Date('2026-06-10T08:00:01.000Z') }],
  ];

  for (const [label, mutated] of mutations) {
    assert.notEqual(
      computeDispatchedProjectsSignature([mutated]),
      baseSig,
      `expected signature to change on: ${label}`,
    );
  }
});

test('falls back to createdAt when updatedAt is omitted on legacy project objects', async () => {
  const createdAt = new Date('2026-05-01T00:00:00.000Z');
  const p = makeProject({ id: 'p-legacy', name: 'Legacy', createdAt, updatedAt: undefined });

  const res = await createUseCase([p]).execute('dispatcher-1');
  assert.equal(res.projects[0]?.updatedAt, createdAt.toISOString());
});

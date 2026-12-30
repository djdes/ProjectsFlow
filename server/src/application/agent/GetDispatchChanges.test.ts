import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectAccessDeps } from '../project/projectAccess.js';
import { GetDispatchChanges, type CommentStamp, type KbStamp, type TaskStamp } from './GetDispatchChanges.js';

const user = 'dispatcher';
const instant = new Date('2026-12-30T00:00:00Z');
const card = (id: string, status = 'backlog'): TaskStamp => ({
  id, status, projectId: 'p', createdBy: user, assignee: { userId: user }, hasDescription: true,
  updatedAt: instant, fingerprint: id + '-content',
});
const note = (id: string): CommentStamp => ({ id, taskId: 'x', updatedAt: instant, fingerprint: id + '-body' });
const project = (id: string, kind: Project['kbKind'] = 'local') =>
  ({ id, kbKind: kind, dispatcherUserId: id === 'other' ? 'someone' : user } as Project);

function fixture() {
  const projects = [project('p'), project('hidden'), project('guest'), project('other'), project('git', 'github')];
  const cards = [card('x'), card('closed', 'done'), card('not-visible')];
  const notes = [note('1'), note('2')];
  const files: KbStamp[] = [
    { path: 'a.md', sha: 'a', updatedAt: instant.toISOString() },
    { path: 'b.md', sha: 'b', updatedAt: '2026-12-28T15:00:00.000Z' },
  ];
  const deps = {
    projects: { getById: async (id: string) => projects.find(p => p.id === id) },
    members: {
      findForProject: async (id: string) => id === 'hidden' ? null :
        { role: 'editor', projectId: id, userId: user, joinedAt: instant, guest: id === 'guest' },
      listAccessibleProjectIds: async () => ['p', 'other', 'guest'],
      filterVisibleTasks: async (_: string, rows: TaskStamp[]) => rows.filter(t => t.id !== 'not-visible'),
    },
  } as unknown as ProjectAccessDeps;
  const service = new GetDispatchChanges({
    ...deps,
    reader: {
      tasks: async ids => { assert.deepEqual(ids, ['p','guest']); return cards; },
      comments: async ids => { assert.deepEqual(ids, ['x']); return notes; },
      localKb: async ids => {
        assert.deepEqual(ids, ['p']);
        return files.map(file => ({ projectId: 'p', file }));
      },
    },
    github: { read: async () => { throw new Error('offline'); } },
  });
  return { service, projects, cards, notes, files };
}

test('tasks use assigned projects, read access and workspace visibility before loading comments', async () => {
  const { service, projects } = fixture();
  const result = await service.tasks(user, projects);
  assert.deepEqual([...result.keys()], ['p', 'guest']);
  assert.equal(result.get('guest')?.count, 0);
  const p = result.get('p')!;
  assert.equal(p.planCount, 1);
  assert.equal(p.count, 2);
  assert.equal(p.updatedAt, instant.toISOString());
  assert.equal(p.comments.length, 1);
  assert.equal(p.comments[0]!.count, 2);
  assert.doesNotMatch(JSON.stringify(p), /-body|-content|not-visible/);
});

test('same-second card and comment changes, reordering and removal', async () => {
  const { service, projects, cards, notes } = fixture();
  const load = async () => (await service.tasks(user, projects)).get('p')!;
  const start = await load();
  cards.reverse();
  notes.reverse();
  assert.deepEqual(await load(), start);
  cards[1] = { ...card('closed', 'done'), fingerprint: 'edited' };
  const changed = await load();
  assert.notEqual(changed.revision, start.revision);
  assert.deepEqual(changed.comments, start.comments);
  notes[0] = { ...notes[0]!, fingerprint: 'modified' };
  const edited = await load();
  assert.notEqual(edited.comments[0]!.revision, start.comments[0]!.revision);
  assert.notEqual(edited.revision, changed.revision);
  notes.pop();
  assert.notEqual((await load()).revision, edited.revision);
  cards.splice(1, 1);
  assert.equal((await load()).count, 1);
});

test('KB distinguishes empty from unavailable and refuses hidden, guest and unassigned data', async () => {
  const { service, projects, files } = fixture();
  const all = await service.kb(user, projects);
  assert.deepEqual([...all.keys()], ['p']);
  const start = all.get('p')!;
  assert.equal(start.updatedAt, instant.toISOString());
  files.reverse();
  assert.deepEqual((await service.kb(user, projects)).get('p'), start);
  files[0] = { ...files[0]!, sha: 'changed' };
  const edited = (await service.kb(user, projects)).get('p')!;
  assert.equal(edited.updatedAt, start.updatedAt);
  assert.notEqual(edited.revision, start.revision);
  files.shift();
  const removed = (await service.kb(user, projects)).get('p')!;
  assert.equal(removed.updatedAt, start.updatedAt);
  assert.notEqual(removed.revision, edited.revision);
  files.length = 0;
  const empty = (await service.kb(user, projects)).get('p')!;
  assert.deepEqual(empty.files, []);
  assert.equal(empty.updatedAt, null);
});

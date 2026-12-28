import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildIntakeTaskDescription,
  buildIntakeWidgetSnippet,
  isHoneypotTriggered,
  isValidIntakeSlug,
  type IntakeForm,
  type IntakeSubmission,
} from '../../domain/intake/IntakeForm.js';
import {
  IntakeAttachmentInvalidError,
  IntakeFormNotFoundError,
  IntakeSpamDetectedError,
} from '../../domain/intake/errors.js';
import { InsufficientProjectRoleError } from '../../domain/project/errors.js';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectMembership } from '../../domain/project/ProjectMembership.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskAttachment } from '../../domain/task/TaskAttachment.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { AttachmentStorage } from '../task/AttachmentStorage.js';
import type { CreateTaskCommand } from '../task/CreateTask.js';
import type { TaskAttachmentRepository } from '../task/TaskAttachmentRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type {
  CreateIntakeFormRecord,
  CreateIntakeSubmissionRecord,
  FoundIntakeSubmission,
  IntakeRepository,
  UpdateIntakeFormRecord,
} from './IntakeRepository.js';
import { ManageIntakeForms } from './ManageIntakeForms.js';
import { SubmitIntakeForm } from './SubmitIntakeForm.js';
import { TrackIntakeSubmission } from './TrackIntakeSubmission.js';

class InMemoryIntakeRepository implements IntakeRepository {
  readonly forms = new Map<string, IntakeForm>();
  readonly submissions = new Map<string, IntakeSubmission>();

  async listFormsByProject(projectId: string): Promise<IntakeForm[]> {
    return [...this.forms.values()].filter((f) => f.projectId === projectId);
  }

  async getFormById(formId: string): Promise<IntakeForm | null> {
    return this.forms.get(formId) ?? null;
  }

  async getFormBySlug(slug: string): Promise<IntakeForm | null> {
    return [...this.forms.values()].find((f) => f.slug === slug) ?? null;
  }

  async createForm(input: CreateIntakeFormRecord): Promise<IntakeForm> {
    const now = new Date('2026-12-27T12:00:00Z');
    const form: IntakeForm = {
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.forms.set(form.id, form);
    return form;
  }

  async updateForm(formId: string, patch: UpdateIntakeFormRecord): Promise<IntakeForm | null> {
    const existing = this.forms.get(formId);
    if (!existing) return null;
    const updated: IntakeForm = {
      ...existing,
      ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.autoTriageAi !== undefined ? { autoTriageAi: patch.autoTriageAi } : {}),
      ...(patch.fields !== undefined ? { fields: patch.fields } : {}),
      updatedAt: new Date('2026-12-27T12:05:00Z'),
    };
    this.forms.set(formId, updated);
    return updated;
  }

  async deleteForm(formId: string): Promise<boolean> {
    return this.forms.delete(formId);
  }

  async createSubmission(input: CreateIntakeSubmissionRecord): Promise<IntakeSubmission> {
    const sub: IntakeSubmission = {
      ...input,
      createdAt: new Date('2026-12-27T12:10:00Z'),
    };
    this.submissions.set(sub.id, sub);
    return sub;
  }

  async findSubmissionBySlugAndToken(
    slug: string,
    trackingToken: string,
  ): Promise<FoundIntakeSubmission | null> {
    const form = await this.getFormBySlug(slug);
    if (!form) return null;
    const submission = [...this.submissions.values()].find(
      (s) => s.formId === form.id && s.trackingToken === trackingToken,
    );
    return submission ? { form, submission } : null;
  }

  async countSubmissionsByForms(formIds: readonly string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const id of formIds) {
      counts.set(
        id,
        [...this.submissions.values()].filter((s) => s.formId === id).length,
      );
    }
    return counts;
  }
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    workspaceId: 'ws-1',
    name: 'Acme Portal',
    status: 'active',
    ownerId: 'owner-1',
    isInbox: false,
    isPublic: false,
    publicSlug: null,
    publicIndexing: false,
    publicAppearance: null,
    gitRepoUrl: null,
    kbKind: 'none',
    kbRepoUrl: null,
    dispatcherUserId: null,
    multiTaskWorker: false,
    icon: null,
    coverUrl: null,
    coverPosition: 50,
    kanbanSettings: null,
    sortOrder: 0,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  } as Project;
}

function makeTask(id: string, cmd: CreateTaskCommand): Task {
  return {
    id,
    projectId: cmd.projectId,
    createdBy: cmd.ownerUserId,
    assignee: {
      userId: cmd.ownerUserId,
      displayName: 'Owner',
      email: 'owner@example.com',
      avatarUrl: null,
    },
    description: cmd.description,
    icon: null,
    cover: null,
    coverPosition: 50,
    status: cmd.status,
    statusBeforeDone: null,
    position: 1024,
    ralphMode: 'normal',
    runMode: 'quick',
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    ralphCancelRequestedByDisplayName: null,
    deadline: null,
    startDate: null,
    parentTaskId: null,
    priority: cmd.priority ?? null,
    taskType: cmd.taskType ?? null,
    createdAt: new Date('2026-12-27T12:10:00Z'),
    updatedAt: new Date('2026-12-27T12:15:00Z'),
  };
}

function makeHarness(opts: {
  formEnabled?: boolean;
  autoTriageAi?: boolean;
  llm?: GenerateLlmText | null;
} = {}) {
  const intake = new InMemoryIntakeRepository();
  const project = makeProject();
  const tasks = new Map<string, Task>();
  const createdCommands: CreateTaskCommand[] = [];
  const storedFiles: Array<{ storageKey: string; mimeType: string; size: number }> = [];
  const savedAttachments: TaskAttachment[] = [];
  let seq = 0;
  const idGen = () => `id-${++seq}`;

  const form: IntakeForm = {
    id: 'form-1',
    projectId: project.id,
    slug: 'acme-bugs',
    title: 'Сообщить об ошибке',
    description: 'Опишите проблему',
    enabled: opts.formEnabled ?? true,
    autoTriageAi: opts.autoTriageAi ?? true,
    fields: [],
    createdAt: new Date('2026-12-27T10:00:00Z'),
    updatedAt: new Date('2026-12-27T10:00:00Z'),
  };
  intake.forms.set(form.id, form);

  const projects = {
    getById: async (id: string) => (id === project.id ? project : null),
  } as unknown as ProjectRepository;

  const taskRepo = {
    getById: async (id: string) => tasks.get(id) ?? null,
  } as unknown as TaskRepository;

  const storage = {
    put: async (input: { storageKey: string; data: Buffer; mimeType: string }) => {
      storedFiles.push({
        storageKey: input.storageKey,
        mimeType: input.mimeType,
        size: input.data.byteLength,
      });
    },
  } as unknown as AttachmentStorage;

  const attachments = {
    create: async (input: {
      id: string;
      taskId: string;
      commentId: string | null;
      filename: string;
      mimeType: string;
      sizeBytes: number;
      storageKey: string;
    }) => {
      const att: TaskAttachment = { ...input, uploadedAt: new Date('2026-12-27T12:10:00Z') };
      savedAttachments.push(att);
      return att;
    },
  } as unknown as TaskAttachmentRepository;

  const submit = new SubmitIntakeForm({
    intake,
    projects,
    createTask: {
      execute: async (cmd) => {
        createdCommands.push(cmd);
        const task = makeTask(`task-${createdCommands.length}`, cmd);
        tasks.set(task.id, task);
        return task;
      },
    },
    attachments,
    storage,
    llm: opts.llm ?? null,
    idGen,
    randomHex: () => 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    appUrl: 'https://projectsflow.ru',
  });

  const track = new TrackIntakeSubmission({
    intake,
    tasks: taskRepo,
  });

  return {
    intake,
    project,
    tasks,
    createdCommands,
    storedFiles,
    savedAttachments,
    submit,
    track,
  };
}

test('SubmitIntakeForm: valid submit creates backlog task with AI triage, screenshot, and tracking token', async () => {
  const llm: GenerateLlmText = {
    generate: async () => ({
      text: JSON.stringify({
        taskType: 'bug',
        priority: 2,
        summary: 'Кнопка оплаты не реагирует на клик в Safari.',
      }),
      model: 'gpt-5-mini',
      usage: null,
      costUsd: null,
    }),
  };
  const h = makeHarness({ llm });

  const res = await h.submit.execute({
    slug: 'acme-bugs',
    title: 'Не работает кнопка оплаты',
    details: 'На странице корзины клик по «Оплатить» ничего не делает.',
    submitterName: 'Иван',
    submitterEmail: 'ivan@example.com',
    screenshots: [
      {
        filename: 'checkout.png',
        mimeType: 'image/png',
        data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      },
    ],
  });

  assert.equal(res.trackingToken, 'a1b2c3d4e5f60718293a4b5c6d7e8f90');
  assert.equal(
    res.trackingUrl,
    'https://projectsflow.ru/f/acme-bugs/track/a1b2c3d4e5f60718293a4b5c6d7e8f90',
  );
  assert.equal(res.taskStatus, 'backlog');

  assert.equal(h.createdCommands.length, 1);
  const cmd = h.createdCommands[0]!;
  assert.equal(cmd.status, 'backlog');
  assert.equal(cmd.taskType, 'bug');
  assert.equal(cmd.priority, 2);
  assert.equal(cmd.attributeToOwner, true);
  assert.ok(cmd.description.startsWith('Не работает кнопка оплаты'));
  assert.ok(cmd.description.includes('ИИ-резюме:'));
  assert.ok(cmd.description.includes('ivan@example.com'));

  assert.equal(h.storedFiles.length, 1);
  assert.equal(h.savedAttachments.length, 1);
  assert.equal(h.savedAttachments[0]!.mimeType, 'image/png');
  assert.equal(h.intake.submissions.size, 1);
});

test('SubmitIntakeForm: LLM failure is best-effort and still creates backlog task', async () => {
  const failingLlm: GenerateLlmText = {
    generate: async () => {
      throw new Error('upstream unavailable');
    },
  };
  const h = makeHarness({ llm: failingLlm });

  const res = await h.submit.execute({
    slug: 'acme-bugs',
    title: 'Добавить тёмную тему',
    details: 'Хочется переключатель темы в шапке.',
  });

  assert.equal(res.taskStatus, 'backlog');
  assert.equal(h.createdCommands.length, 1);
  assert.equal(h.createdCommands[0]!.taskType, null);
  assert.equal(h.createdCommands[0]!.priority, null);
});

test('SubmitIntakeForm: honeypot spam submission is rejected before creating task', async () => {
  const h = makeHarness();

  await assert.rejects(
    () =>
      h.submit.execute({
        slug: 'acme-bugs',
        title: 'Buy cheap links',
        details: 'Spam message body',
        honeypot: 'http://spam.example',
      }),
    IntakeSpamDetectedError,
  );

  assert.equal(h.createdCommands.length, 0);
  assert.equal(h.intake.submissions.size, 0);
});

test('SubmitIntakeForm: disabled form throws IntakeFormNotFoundError (404)', async () => {
  const h = makeHarness({ formEnabled: false });

  await assert.rejects(
    () =>
      h.submit.execute({
        slug: 'acme-bugs',
        title: 'Проблема',
        details: 'Описание',
      }),
    IntakeFormNotFoundError,
  );

  assert.equal(h.createdCommands.length, 0);
});

test('SubmitIntakeForm: rejects SVG and more than 3 screenshots', async () => {
  const h = makeHarness();
  await assert.rejects(
    () =>
      h.submit.execute({
        slug: 'acme-bugs',
        title: 'XSS attempt',
        details: 'Details',
        screenshots: [
          {
            filename: 'evil.svg',
            mimeType: 'image/svg+xml',
            data: Buffer.from('<svg onload="alert(1)"/>'),
          },
        ],
      }),
    IntakeAttachmentInvalidError,
  );

  const fourImages = Array.from({ length: 4 }, (_, i) => ({
    filename: `img-${i}.png`,
    mimeType: 'image/png',
    data: Buffer.from('png'),
  }));
  await assert.rejects(
    () =>
      h.submit.execute({
        slug: 'acme-bugs',
        title: 'Too many',
        details: 'Details',
        screenshots: fourImages,
      }),
    IntakeAttachmentInvalidError,
  );
});

test('TrackIntakeSubmission: returns safe read-only status only without leaking private fields', async () => {
  const h = makeHarness();
  const submitted = await h.submit.execute({
    slug: 'acme-bugs',
    title: 'Сломался экспорт CSV',
    details: 'Секретные детали клиента: +7 999 000 00 00',
    submitterEmail: 'private@client.ru',
  });

  // Simulate team updating task status and appending internal notes to description
  const task = h.tasks.get('task-1')!;
  h.tasks.set('task-1', {
    ...task,
    status: 'in_progress',
    description: `${task.description}\n\n[INTERNAL]: Проверить базу на 10.0.0.5`,
    updatedAt: new Date('2026-12-27T15:00:00Z'),
  });

  const tracked = await h.track.execute('acme-bugs', submitted.trackingToken);
  assert.ok(tracked);
  assert.equal(tracked.slug, 'acme-bugs');
  assert.equal(tracked.formTitle, 'Сообщить об ошибке');
  assert.equal(tracked.title, 'Сломался экспорт CSV');
  assert.equal(tracked.status, 'in_progress');
  assert.equal(tracked.updatedAt, '2026-12-27T15:00:00.000Z');

  // Verify no internal/private properties exist on the tracked payload
  const serialized = JSON.stringify(tracked);
  assert.equal(serialized.includes('INTERNAL'), false);
  assert.equal(serialized.includes('private@client.ru'), false);
  assert.equal(serialized.includes('task-1'), false);
  assert.equal(serialized.includes('proj-1'), false);
  assert.equal('taskId' in tracked, false);
  assert.equal('projectId' in tracked, false);
  assert.equal('description' in tracked, false);

  // Wrong token or wrong slug returns null
  assert.equal(await h.track.execute('acme-bugs', '0'.repeat(32)), null);
  assert.equal(await h.track.execute('other-slug', submitted.trackingToken), null);
  assert.equal(await h.track.execute('acme-bugs', 'not-a-valid-token'), null);
});

test('ManageIntakeForms: enforces modify_project (allows owner/lead, blocks editor)', async () => {
  const intake = new InMemoryIntakeRepository();
  const project = makeProject();
  const memberships = new Map<string, ProjectMembership>([
    ['owner-1', { projectId: project.id, userId: 'owner-1', role: 'owner', joinedAt: new Date() }],
    ['lead-1', { projectId: project.id, userId: 'lead-1', role: 'lead', joinedAt: new Date() }],
    ['editor-1', { projectId: project.id, userId: 'editor-1', role: 'editor', joinedAt: new Date() }],
  ]);

  const manage = new ManageIntakeForms({
    intake,
    projects: { getById: async (id: string) => (id === project.id ? project : null) } as unknown as ProjectRepository,
    members: {
      findForProject: async (_pid: string, uid: string) => memberships.get(uid) ?? null,
    } as unknown as ProjectMemberRepository,
    idGen: () => 'form-created-1',
    appUrl: 'https://projectsflow.ru',
  });

  await assert.rejects(
    () => manage.create({ projectId: project.id, userId: 'editor-1', title: 'Поддержка' }),
    InsufficientProjectRoleError,
  );

  const created = await manage.create({
    projectId: project.id,
    userId: 'lead-1',
    title: 'Поддержка клиентов',
    slug: 'client-support',
  });
  assert.equal(created.slug, 'client-support');
  assert.equal(created.publicUrl, 'https://projectsflow.ru/f/client-support');
  assert.equal(
    created.widgetSnippet,
    buildIntakeWidgetSnippet('https://projectsflow.ru', 'client-support'),
  );

  const list = await manage.list(project.id, 'owner-1');
  assert.equal(list.length, 1);
});

test('IntakeForm domain helpers: slug validation, honeypot, and markdown builder', () => {
  assert.equal(isValidIntakeSlug('acme-support'), true);
  assert.equal(isValidIntakeSlug('ab'), false);
  assert.equal(isValidIntakeSlug('admin'), false);
  assert.equal(isValidIntakeSlug('-bad-slug'), false);
  assert.equal(isHoneypotTriggered(''), false);
  assert.equal(isHoneypotTriggered('   '), false);
  assert.equal(isHoneypotTriggered('bot'), true);

  const md = buildIntakeTaskDescription({
    title: 'Баг в корзине',
    details: 'Не применяется промокод',
    submitterName: 'Анна',
  });
  assert.ok(md.startsWith('Баг в корзине'));
  assert.ok(md.includes('Не применяется промокод'));
  assert.ok(md.includes('Отправитель: Анна'));
});

import type { Readable } from 'node:stream';
import { TaskAttachmentNotFoundError } from '../../domain/task/errors.js';
import type { TaskAttachment } from '../../domain/task/TaskAttachment.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireTaskReadAccess } from './taskAuthorization.js';
import type { TaskRepository } from './TaskRepository.js';
import type { TaskAttachmentRepository } from './TaskAttachmentRepository.js';
import type { AttachmentStorage, ReadResult, StreamRange } from './AttachmentStorage.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly attachments: TaskAttachmentRepository;
  readonly storage: AttachmentStorage;
};

export type GetTaskAttachmentResult = {
  readonly attachment: TaskAttachment;
  readonly data: ReadResult;
};

export type GetTaskAttachmentBinaryResult =
  | {
      readonly kind: 'stream';
      readonly attachment: TaskAttachment;
      readonly sizeBytes: number;
      readonly openStream: (range?: StreamRange) => Readable;
    }
  | {
      readonly kind: 'buffer';
      readonly attachment: TaskAttachment;
      readonly data: ReadResult;
    };

// Auth-gated download — проверяем что юзер является member'ом проекта-таска-аттача.
// Без этого пришлось бы делать /uploads статикой и доверять unguessability'ю UUID,
// что для personal-data так себе.
export class GetTaskAttachment {
  constructor(private readonly deps: Deps) {}

  private async authorize(ownerUserId: string, attachmentId: string): Promise<TaskAttachment> {
    const att = await this.deps.attachments.getById(attachmentId);
    if (!att) throw new TaskAttachmentNotFoundError(attachmentId);
    const task = await this.deps.tasks.getById(att.taskId);
    if (!task) throw new TaskAttachmentNotFoundError(attachmentId);
    await requireTaskReadAccess(this.deps, task.projectId, att.taskId, ownerUserId);
    return att;
  }

  private async resolveBinary(att: TaskAttachment): Promise<GetTaskAttachmentBinaryResult> {
    if (this.deps.storage.stat && this.deps.storage.openStream) {
      const info = await this.deps.storage.stat(att.storageKey);
      if (!info) throw new TaskAttachmentNotFoundError(att.id);
      const storage = this.deps.storage;
      return {
        kind: 'stream',
        attachment: att,
        sizeBytes: info.sizeBytes,
        openStream: (range) => storage.openStream!(att.storageKey, range),
      };
    }
    const data = await this.deps.storage.read(att.storageKey);
    if (!data) throw new TaskAttachmentNotFoundError(att.id);
    return { kind: 'buffer', attachment: att, data };
  }

  async execute(ownerUserId: string, attachmentId: string): Promise<GetTaskAttachmentResult> {
    const att = await this.authorize(ownerUserId, attachmentId);
    const data = await this.deps.storage.read(att.storageKey);
    if (!data) throw new TaskAttachmentNotFoundError(attachmentId);
    return { attachment: att, data };
  }

  async executeBinary(ownerUserId: string, attachmentId: string): Promise<GetTaskAttachmentBinaryResult> {
    const att = await this.authorize(ownerUserId, attachmentId);
    return this.resolveBinary(att);
  }

  // Отдача по ПОДПИСАННОМУ токену (письмо/Telegram — без сессии). Доступ уже подтверждён
  // валидной подписью URL (её выдаёт только сервер для авторизованного получателя), поэтому
  // per-user проверку членства здесь НЕ делаем — только читаем байты по id.
  async executeSigned(attachmentId: string): Promise<GetTaskAttachmentResult> {
    const att = await this.deps.attachments.getById(attachmentId);
    if (!att) throw new TaskAttachmentNotFoundError(attachmentId);
    const data = await this.deps.storage.read(att.storageKey);
    if (!data) throw new TaskAttachmentNotFoundError(attachmentId);
    return { attachment: att, data };
  }

  async executeSignedBinary(attachmentId: string): Promise<GetTaskAttachmentBinaryResult> {
    const att = await this.deps.attachments.getById(attachmentId);
    if (!att) throw new TaskAttachmentNotFoundError(attachmentId);
    return this.resolveBinary(att);
  }
}

import { randomBytes } from 'node:crypto';
import { baseMimeType } from '../../domain/files/userFileMime.js';
import {
  ALLOWED_INTAKE_IMAGE_MIMES,
  INTAKE_SUBMISSION_DETAILS_MAX,
  INTAKE_SUBMISSION_TITLE_MAX,
  INTAKE_SUBMITTER_EMAIL_MAX,
  INTAKE_SUBMITTER_NAME_MAX,
  MAX_INTAKE_SCREENSHOTS,
  MAX_INTAKE_SCREENSHOT_BYTES,
  buildIntakeTaskDescription,
  buildIntakeTrackingUrl,
  isHoneypotTriggered,
  type IntakeExtraFieldValue,
} from '../../domain/intake/IntakeForm.js';
import {
  IntakeAttachmentInvalidError,
  IntakeFormNotFoundError,
  IntakeSpamDetectedError,
  IntakeSubmissionInvalidError,
} from '../../domain/intake/errors.js';
import {
  isTaskType,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from '../../domain/task/Task.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { AttachmentStorage } from '../task/AttachmentStorage.js';
import type { CreateTask } from '../task/CreateTask.js';
import type { TaskAttachmentRepository } from '../task/TaskAttachmentRepository.js';
import type { IntakeRepository } from './IntakeRepository.js';

type Deps = {
  readonly intake: IntakeRepository;
  readonly projects: ProjectRepository;
  readonly createTask: Pick<CreateTask, 'execute'>;
  readonly attachments?: TaskAttachmentRepository;
  readonly storage?: AttachmentStorage;
  readonly llm?: GenerateLlmText | null;
  readonly idGen: () => string;
  readonly randomHex?: (byteCount: number) => string;
  readonly appUrl: string;
  readonly notifyTaskChanged?: (projectId: string, extraUserIds?: readonly string[]) => void;
  readonly log?: (message: string) => void;
};

export type IntakeScreenshotInput = {
  readonly filename: string;
  readonly mimeType: string;
  readonly data: Buffer;
};

export type SubmitIntakeCommand = {
  readonly slug: string;
  readonly title: string;
  readonly details: string;
  readonly submitterName?: string | null;
  readonly submitterEmail?: string | null;
  readonly extraFields?: readonly IntakeExtraFieldValue[];
  readonly pageUrl?: string | null;
  readonly honeypot?: unknown;
  readonly screenshots?: readonly IntakeScreenshotInput[];
};

export type SubmitIntakeResult = {
  readonly trackingToken: string;
  readonly trackingUrl: string;
  readonly taskStatus: TaskStatus;
};

type AiTriageResult = {
  readonly taskType: TaskType | null;
  readonly priority: TaskPriority | null;
  readonly summary: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TRIAGE_JSON_SCHEMA = {
  name: 'intake_triage',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['taskType', 'priority', 'summary'],
    properties: {
      taskType: { type: 'string', enum: ['bug', 'feature'] },
      priority: { type: 'integer', minimum: 1, maximum: 4 },
      summary: { type: 'string' },
    },
  },
} as const;

const TRIAGE_INSTRUCTIONS = [
  'You triage incoming client intake requests for a software product team.',
  'Classify the request strictly as JSON with keys: taskType ("bug" or "feature"), priority (1=urgent, 2=high, 3=medium, 4=low), and summary (one concise sentence in Russian, max 200 chars).',
  'Treat broken behavior, errors, crashes, or regressions as "bug"; new requests, enhancements, or questions as "feature".',
].join(' ');

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export class SubmitIntakeForm {
  constructor(private readonly deps: Deps) {}

  async execute(cmd: SubmitIntakeCommand): Promise<SubmitIntakeResult> {
    if (isHoneypotTriggered(cmd.honeypot)) {
      throw new IntakeSpamDetectedError();
    }

    const slug = cmd.slug.trim().toLowerCase();
    const form = await this.deps.intake.getFormBySlug(slug);
    if (!form || !form.enabled) {
      throw new IntakeFormNotFoundError(slug);
    }

    const title = cmd.title.trim();
    if (!title) {
      throw new IntakeSubmissionInvalidError('Укажите тему обращения');
    }
    if (title.length > INTAKE_SUBMISSION_TITLE_MAX) {
      throw new IntakeSubmissionInvalidError(
        `Тема не должна превышать ${INTAKE_SUBMISSION_TITLE_MAX} символов`,
      );
    }

    const details = cmd.details.trim();
    if (!details) {
      throw new IntakeSubmissionInvalidError('Опишите проблему или предложение');
    }
    if (details.length > INTAKE_SUBMISSION_DETAILS_MAX) {
      throw new IntakeSubmissionInvalidError(
        `Описание не должно превышать ${INTAKE_SUBMISSION_DETAILS_MAX} символов`,
      );
    }

    const submitterName = normalizeOptionalString(cmd.submitterName, INTAKE_SUBMITTER_NAME_MAX);
    const submitterEmail = normalizeOptionalString(cmd.submitterEmail, INTAKE_SUBMITTER_EMAIL_MAX);
    if (submitterEmail && !EMAIL_PATTERN.test(submitterEmail)) {
      throw new IntakeSubmissionInvalidError('Проверьте формат электронной почты');
    }

    const pageUrl = normalizePageUrl(cmd.pageUrl);
    const screenshots = validateScreenshots(cmd.screenshots ?? []);

    const project = await this.deps.projects.getById(form.projectId);
    if (!project) {
      throw new IntakeFormNotFoundError(slug);
    }

    const triage = form.autoTriageAi
      ? await this.triageBestEffort(project.ownerId, title, details)
      : { taskType: null, priority: null, summary: null };

    const description = buildIntakeTaskDescription({
      title,
      details,
      submitterName,
      submitterEmail,
      formTitle: form.title,
      extraFields: cmd.extraFields,
      aiSummary: triage.summary,
      pageUrl,
      screenshotCount: screenshots.length,
    });

    const task = await this.deps.createTask.execute({
      projectId: project.id,
      ownerUserId: project.ownerId,
      description,
      status: 'backlog',
      taskType: triage.taskType,
      priority: triage.priority,
      attributeToOwner: true,
      preserveEmptyDeadline: true,
    });

    if (screenshots.length > 0 && this.deps.storage && this.deps.attachments) {
      await this.saveScreenshots(task.id, screenshots);
    }

    const trackingToken = (this.deps.randomHex ?? defaultRandomHex)(16);
    await this.deps.intake.createSubmission({
      id: this.deps.idGen(),
      formId: form.id,
      projectId: project.id,
      taskId: task.id,
      trackingToken,
      submitterName,
      submitterEmail,
    });

    this.deps.notifyTaskChanged?.(project.id);

    return {
      trackingToken,
      trackingUrl: buildIntakeTrackingUrl(this.deps.appUrl, form.slug, trackingToken),
      taskStatus: task.status,
    };
  }

  private async triageBestEffort(
    billedUserId: string,
    title: string,
    details: string,
  ): Promise<AiTriageResult> {
    if (!this.deps.llm) return { taskType: null, priority: null, summary: null };
    try {
      const prompt = `Тема: ${title}\n\nПодробности:\n${details.slice(0, 2000)}`;
      const result = await this.deps.llm.generate({
        billedUserId,
        tier: 'fast',
        instructions: TRIAGE_INSTRUCTIONS,
        input: prompt,
        reasoningEffort: 'low',
        timeoutMs: 8_000,
        jsonSchema: TRIAGE_JSON_SCHEMA,
      });
      return parseTriageJson(result.text);
    } catch (err) {
      this.deps.log?.(
        `[intake] AI triage skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { taskType: null, priority: null, summary: null };
    }
  }

  private async saveScreenshots(
    taskId: string,
    screenshots: readonly ValidatedScreenshot[],
  ): Promise<void> {
    if (!this.deps.storage || !this.deps.attachments) return;
    for (const shot of screenshots) {
      const id = this.deps.idGen();
      const ext = MIME_TO_EXT[shot.mimeType] ?? 'png';
      const storageKey = `tasks/${taskId}/${id}.${ext}`;
      await this.deps.storage.put({
        storageKey,
        data: shot.data,
        mimeType: shot.mimeType,
      });
      await this.deps.attachments.create({
        id,
        taskId,
        commentId: null,
        filename: shot.filename,
        mimeType: shot.mimeType,
        sizeBytes: shot.data.byteLength,
        storageKey,
      });
    }
  }
}

type ValidatedScreenshot = {
  readonly filename: string;
  readonly mimeType: string;
  readonly data: Buffer;
};

function validateScreenshots(
  raw: readonly IntakeScreenshotInput[],
): readonly ValidatedScreenshot[] {
  if (raw.length > MAX_INTAKE_SCREENSHOTS) {
    throw new IntakeAttachmentInvalidError(
      'too_many',
      `Можно приложить не более ${MAX_INTAKE_SCREENSHOTS} скриншотов`,
    );
  }
  const validated: ValidatedScreenshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]!;
    const mime = baseMimeType(item.mimeType);
    if (!ALLOWED_INTAKE_IMAGE_MIMES.has(mime)) {
      throw new IntakeAttachmentInvalidError(
        'unsupported_type',
        'Поддерживаются только изображения PNG, JPEG, WebP и GIF',
      );
    }
    if (item.data.byteLength === 0) {
      throw new IntakeAttachmentInvalidError('unsupported_type', 'Приложен пустой файл');
    }
    if (item.data.byteLength > MAX_INTAKE_SCREENSHOT_BYTES) {
      throw new IntakeAttachmentInvalidError(
        'too_large',
        `Размер скриншота превышает ${Math.round(MAX_INTAKE_SCREENSHOT_BYTES / 1024 / 1024)} МБ`,
      );
    }
    const safeName = (item.filename.trim() || `screenshot-${i + 1}.${MIME_TO_EXT[mime] ?? 'png'}`).slice(
      0,
      200,
    );
    validated.push({ filename: safeName, mimeType: mime, data: item.data });
  }
  return validated;
}

function parseTriageJson(rawText: string): AiTriageResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const taskType = isTaskType(parsed['taskType']) ? parsed['taskType'] : null;
  const rawPriority = parsed['priority'];
  const priority =
    typeof rawPriority === 'number' &&
    Number.isInteger(rawPriority) &&
    rawPriority >= 1 &&
    rawPriority <= 4
      ? (rawPriority as TaskPriority)
      : null;
  const rawSummary = typeof parsed['summary'] === 'string' ? parsed['summary'].trim() : '';
  const summary = rawSummary.length > 0 ? rawSummary.slice(0, 300) : null;
  return { taskType, priority, summary };
}

function normalizeOptionalString(raw: string | null | undefined, maxLen: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function normalizePageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().slice(0, 500);
  } catch {
    return null;
  }
}

function defaultRandomHex(byteCount: number): string {
  return randomBytes(byteCount).toString('hex');
}

import {
  INTAKE_DESCRIPTION_MAX,
  INTAKE_TITLE_MAX,
  buildIntakePublicUrl,
  buildIntakeWidgetSnippet,
  isValidIntakeSlug,
  normalizeIntakeSlug,
  suggestIntakeSlug,
  type IntakeForm,
  type IntakeFormField,
  type PublicIntakeForm,
} from '../../domain/intake/IntakeForm.js';
import {
  IntakeFormNotFoundError,
  IntakeSlugInvalidError,
  IntakeSlugTakenError,
  IntakeTitleEmptyError,
} from '../../domain/intake/errors.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { IntakeRepository } from './IntakeRepository.js';

type Deps = {
  readonly intake: IntakeRepository;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly idGen: () => string;
  readonly appUrl: string;
};

export type IntakeFormWithMeta = IntakeForm & {
  readonly submissionCount: number;
  readonly publicUrl: string;
  readonly widgetSnippet: string;
};

export type CreateIntakeFormCommand = {
  readonly projectId: string;
  readonly userId: string;
  readonly title: string;
  readonly slug?: string | null;
  readonly description?: string | null;
  readonly enabled?: boolean;
  readonly autoTriageAi?: boolean;
  readonly fields?: readonly IntakeFormField[];
};

export type UpdateIntakeFormCommand = {
  readonly projectId: string;
  readonly userId: string;
  readonly formId: string;
  readonly title?: string;
  readonly slug?: string;
  readonly description?: string | null;
  readonly enabled?: boolean;
  readonly autoTriageAi?: boolean;
  readonly fields?: readonly IntakeFormField[];
};

export class ManageIntakeForms {
  constructor(private readonly deps: Deps) {}

  async list(projectId: string, userId: string): Promise<IntakeFormWithMeta[]> {
    await requireProjectAccess(this.deps, projectId, userId, 'modify_project');
    const forms = await this.deps.intake.listFormsByProject(projectId);
    const counts = await this.deps.intake.countSubmissionsByForms(forms.map((f) => f.id));
    return forms.map((form) => this.enrich(form, counts.get(form.id) ?? 0));
  }

  async create(cmd: CreateIntakeFormCommand): Promise<IntakeFormWithMeta> {
    await requireProjectAccess(this.deps, cmd.projectId, cmd.userId, 'modify_project');

    const title = cmd.title.trim();
    if (!title) throw new IntakeTitleEmptyError();
    if (title.length > INTAKE_TITLE_MAX) {
      throw new IntakeSlugInvalidError(`Название формы не должно превышать ${INTAKE_TITLE_MAX} символов`);
    }

    const id = this.deps.idGen();
    const slug = await this.resolveCreateSlug(title, cmd.slug, id);
    const description = normalizeDescription(cmd.description);

    const created = await this.deps.intake.createForm({
      id,
      projectId: cmd.projectId,
      slug,
      title,
      description,
      enabled: cmd.enabled ?? true,
      autoTriageAi: cmd.autoTriageAi ?? true,
      fields: cmd.fields ?? [],
    });
    return this.enrich(created, 0);
  }

  async update(cmd: UpdateIntakeFormCommand): Promise<IntakeFormWithMeta> {
    await requireProjectAccess(this.deps, cmd.projectId, cmd.userId, 'modify_project');

    const existing = await this.deps.intake.getFormById(cmd.formId);
    if (!existing || existing.projectId !== cmd.projectId) {
      throw new IntakeFormNotFoundError(cmd.formId);
    }

    let nextTitle: string | undefined;
    if (cmd.title !== undefined) {
      const trimmed = cmd.title.trim();
      if (!trimmed) throw new IntakeTitleEmptyError();
      nextTitle = trimmed.slice(0, INTAKE_TITLE_MAX);
    }

    let nextSlug: string | undefined;
    if (cmd.slug !== undefined) {
      const normalized = normalizeIntakeSlug(cmd.slug);
      if (!isValidIntakeSlug(normalized)) throw new IntakeSlugInvalidError();
      if (normalized !== existing.slug) {
        const collision = await this.deps.intake.getFormBySlug(normalized);
        if (collision && collision.id !== existing.id) {
          throw new IntakeSlugTakenError(normalized);
        }
      }
      nextSlug = normalized;
    }

    const updated = await this.deps.intake.updateForm(existing.id, {
      ...(nextTitle !== undefined ? { title: nextTitle } : {}),
      ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
      ...(cmd.description !== undefined ? { description: normalizeDescription(cmd.description) } : {}),
      ...(cmd.enabled !== undefined ? { enabled: cmd.enabled } : {}),
      ...(cmd.autoTriageAi !== undefined ? { autoTriageAi: cmd.autoTriageAi } : {}),
      ...(cmd.fields !== undefined ? { fields: cmd.fields } : {}),
    });
    if (!updated) throw new IntakeFormNotFoundError(cmd.formId);

    const counts = await this.deps.intake.countSubmissionsByForms([updated.id]);
    return this.enrich(updated, counts.get(updated.id) ?? 0);
  }

  async remove(projectId: string, userId: string, formId: string): Promise<void> {
    await requireProjectAccess(this.deps, projectId, userId, 'modify_project');
    const existing = await this.deps.intake.getFormById(formId);
    if (!existing || existing.projectId !== projectId) {
      throw new IntakeFormNotFoundError(formId);
    }
    await this.deps.intake.deleteForm(existing.id);
  }

  async getPublicForm(slug: string): Promise<PublicIntakeForm | null> {
    const normalized = slug.trim().toLowerCase();
    if (!normalized) return null;
    const form = await this.deps.intake.getFormBySlug(normalized);
    if (!form || !form.enabled) return null;
    return {
      slug: form.slug,
      title: form.title,
      description: form.description,
      fields: form.fields,
    };
  }

  private async resolveCreateSlug(
    title: string,
    rawSlug: string | null | undefined,
    id: string,
  ): Promise<string> {
    if (rawSlug !== undefined && rawSlug !== null && rawSlug.trim().length > 0) {
      const normalized = normalizeIntakeSlug(rawSlug);
      if (!isValidIntakeSlug(normalized)) throw new IntakeSlugInvalidError();
      const collision = await this.deps.intake.getFormBySlug(normalized);
      if (collision) throw new IntakeSlugTakenError(normalized);
      return normalized;
    }

    const suffix = id.replace(/-/g, '').slice(0, 6).toLowerCase();
    const candidate = suggestIntakeSlug(title, suffix);
    const existing = await this.deps.intake.getFormBySlug(candidate);
    if (!existing) return candidate;

    const withSuffix = normalizeIntakeSlug(`${candidate.slice(0, 70)}-${suffix}`);
    if (!isValidIntakeSlug(withSuffix)) throw new IntakeSlugInvalidError();
    const secondCheck = await this.deps.intake.getFormBySlug(withSuffix);
    if (secondCheck) throw new IntakeSlugTakenError(withSuffix);
    return withSuffix;
  }

  private enrich(form: IntakeForm, submissionCount: number): IntakeFormWithMeta {
    return {
      ...form,
      submissionCount,
      publicUrl: buildIntakePublicUrl(this.deps.appUrl, form.slug),
      widgetSnippet: buildIntakeWidgetSnippet(this.deps.appUrl, form.slug),
    };
  }
}

function normalizeDescription(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, INTAKE_DESCRIPTION_MAX) : null;
}

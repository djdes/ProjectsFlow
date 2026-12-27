import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  intakeSubmissions,
  projectIntakeForms,
  type IntakeSubmissionRow,
  type ProjectIntakeFormRow,
} from '../db/schema.js';
import {
  parseIntakeFieldsJson,
  serializeIntakeFieldsJson,
  type IntakeForm,
  type IntakeSubmission,
} from '../../domain/intake/IntakeForm.js';
import { IntakeSlugTakenError } from '../../domain/intake/errors.js';
import type {
  CreateIntakeFormRecord,
  CreateIntakeSubmissionRecord,
  FoundIntakeSubmission,
  IntakeRepository,
  UpdateIntakeFormRecord,
} from '../../application/intake/IntakeRepository.js';

function toFormDomain(row: ProjectIntakeFormRow): IntakeForm {
  return {
    id: row.id,
    projectId: row.projectId,
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    enabled: row.enabled !== 0,
    autoTriageAi: row.autoTriageAi !== 0,
    fields: parseIntakeFieldsJson(row.fieldsJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSubmissionDomain(row: IntakeSubmissionRow): IntakeSubmission {
  return {
    id: row.id,
    formId: row.formId,
    projectId: row.projectId,
    taskId: row.taskId,
    trackingToken: row.trackingToken,
    submitterName: row.submitterName ?? null,
    submitterEmail: row.submitterEmail ?? null,
    createdAt: row.createdAt,
  };
}

function isDuplicateSlugError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; errno?: unknown; cause?: { code?: unknown; errno?: unknown } };
  const code = rec.code ?? rec.cause?.code;
  const errno = rec.errno ?? rec.cause?.errno;
  return code === 'ER_DUP_ENTRY' || errno === 1062;
}

export class DrizzleIntakeRepository implements IntakeRepository {
  constructor(private readonly db: Database) {}

  async listFormsByProject(projectId: string): Promise<IntakeForm[]> {
    const rows = await this.db
      .select()
      .from(projectIntakeForms)
      .where(eq(projectIntakeForms.projectId, projectId))
      .orderBy(desc(projectIntakeForms.createdAt), desc(projectIntakeForms.id));
    return rows.map(toFormDomain);
  }

  async getFormById(formId: string): Promise<IntakeForm | null> {
    const rows = await this.db
      .select()
      .from(projectIntakeForms)
      .where(eq(projectIntakeForms.id, formId))
      .limit(1);
    return rows[0] ? toFormDomain(rows[0]) : null;
  }

  async getFormBySlug(slug: string): Promise<IntakeForm | null> {
    const rows = await this.db
      .select()
      .from(projectIntakeForms)
      .where(eq(projectIntakeForms.slug, slug))
      .limit(1);
    return rows[0] ? toFormDomain(rows[0]) : null;
  }

  async createForm(input: CreateIntakeFormRecord): Promise<IntakeForm> {
    try {
      await this.db.insert(projectIntakeForms).values({
        id: input.id,
        projectId: input.projectId,
        slug: input.slug,
        title: input.title,
        description: input.description,
        enabled: input.enabled ? 1 : 0,
        autoTriageAi: input.autoTriageAi ? 1 : 0,
        fieldsJson: serializeIntakeFieldsJson(input.fields),
      });
    } catch (err) {
      if (isDuplicateSlugError(err)) throw new IntakeSlugTakenError(input.slug);
      throw err;
    }
    const created = await this.getFormById(input.id);
    if (!created) throw new Error('Failed to read back intake form after insert');
    return created;
  }

  async updateForm(formId: string, patch: UpdateIntakeFormRecord): Promise<IntakeForm | null> {
    const values: Partial<typeof projectIntakeForms.$inferInsert> = {};
    if (patch.slug !== undefined) values.slug = patch.slug;
    if (patch.title !== undefined) values.title = patch.title;
    if (patch.description !== undefined) values.description = patch.description;
    if (patch.enabled !== undefined) values.enabled = patch.enabled ? 1 : 0;
    if (patch.autoTriageAi !== undefined) values.autoTriageAi = patch.autoTriageAi ? 1 : 0;
    if (patch.fields !== undefined) values.fieldsJson = serializeIntakeFieldsJson(patch.fields);

    if (Object.keys(values).length > 0) {
      try {
        await this.db
          .update(projectIntakeForms)
          .set(values)
          .where(eq(projectIntakeForms.id, formId));
      } catch (err) {
        if (patch.slug && isDuplicateSlugError(err)) {
          throw new IntakeSlugTakenError(patch.slug);
        }
        throw err;
      }
    }
    return this.getFormById(formId);
  }

  async deleteForm(formId: string): Promise<boolean> {
    const result = await this.db
      .delete(projectIntakeForms)
      .where(eq(projectIntakeForms.id, formId));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async createSubmission(input: CreateIntakeSubmissionRecord): Promise<IntakeSubmission> {
    await this.db.insert(intakeSubmissions).values({
      id: input.id,
      formId: input.formId,
      projectId: input.projectId,
      taskId: input.taskId,
      trackingToken: input.trackingToken,
      submitterName: input.submitterName,
      submitterEmail: input.submitterEmail,
    });
    const rows = await this.db
      .select()
      .from(intakeSubmissions)
      .where(eq(intakeSubmissions.id, input.id))
      .limit(1);
    if (!rows[0]) throw new Error('Failed to read back intake submission after insert');
    return toSubmissionDomain(rows[0]);
  }

  async findSubmissionBySlugAndToken(
    slug: string,
    trackingToken: string,
  ): Promise<FoundIntakeSubmission | null> {
    const rows = await this.db
      .select({
        form: projectIntakeForms,
        submission: intakeSubmissions,
      })
      .from(intakeSubmissions)
      .innerJoin(projectIntakeForms, eq(projectIntakeForms.id, intakeSubmissions.formId))
      .where(
        and(
          eq(projectIntakeForms.slug, slug),
          eq(intakeSubmissions.trackingToken, trackingToken),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      form: toFormDomain(row.form),
      submission: toSubmissionDomain(row.submission),
    };
  }

  async countSubmissionsByForms(formIds: readonly string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (formIds.length === 0) return out;
    const rows = await this.db
      .select({
        formId: intakeSubmissions.formId,
        count: sql<number>`COUNT(*)`,
      })
      .from(intakeSubmissions)
      .where(inArray(intakeSubmissions.formId, [...formIds]))
      .groupBy(intakeSubmissions.formId);
    for (const row of rows) {
      out.set(row.formId, Number(row.count));
    }
    return out;
  }
}

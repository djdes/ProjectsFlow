import type {
  IntakeForm,
  IntakeFormField,
  IntakeSubmission,
} from '../../domain/intake/IntakeForm.js';

export type CreateIntakeFormRecord = {
  readonly id: string;
  readonly projectId: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly enabled: boolean;
  readonly autoTriageAi: boolean;
  readonly fields: readonly IntakeFormField[];
};

export type UpdateIntakeFormRecord = {
  readonly slug?: string;
  readonly title?: string;
  readonly description?: string | null;
  readonly enabled?: boolean;
  readonly autoTriageAi?: boolean;
  readonly fields?: readonly IntakeFormField[];
};

export type CreateIntakeSubmissionRecord = {
  readonly id: string;
  readonly formId: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly trackingToken: string;
  readonly submitterName: string | null;
  readonly submitterEmail: string | null;
};

export type FoundIntakeSubmission = {
  readonly form: IntakeForm;
  readonly submission: IntakeSubmission;
};

export interface IntakeRepository {
  listFormsByProject(projectId: string): Promise<IntakeForm[]>;
  getFormById(formId: string): Promise<IntakeForm | null>;
  getFormBySlug(slug: string): Promise<IntakeForm | null>;
  createForm(input: CreateIntakeFormRecord): Promise<IntakeForm>;
  updateForm(formId: string, patch: UpdateIntakeFormRecord): Promise<IntakeForm | null>;
  deleteForm(formId: string): Promise<boolean>;
  createSubmission(input: CreateIntakeSubmissionRecord): Promise<IntakeSubmission>;
  findSubmissionBySlugAndToken(slug: string, trackingToken: string): Promise<FoundIntakeSubmission | null>;
  countSubmissionsByForms(formIds: readonly string[]): Promise<Map<string, number>>;
}

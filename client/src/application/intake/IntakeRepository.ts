import type {
  IntakeForm,
  IntakeFormField,
  IntakeSubmissionResult,
  PublicIntakeForm,
  TrackedIntakeSubmission,
} from '@/domain/intake/IntakeForm';

export type CreateIntakeFormInput = {
  readonly title: string;
  readonly slug?: string | null;
  readonly description?: string | null;
  readonly enabled?: boolean;
  readonly autoTriageAi?: boolean;
  readonly fields?: readonly IntakeFormField[];
};

export type UpdateIntakeFormInput = {
  readonly title?: string;
  readonly slug?: string;
  readonly description?: string | null;
  readonly enabled?: boolean;
  readonly autoTriageAi?: boolean;
  readonly fields?: readonly IntakeFormField[];
};

export type SubmitIntakeFormInput = {
  readonly title: string;
  readonly details: string;
  readonly submitterName?: string;
  readonly submitterEmail?: string;
  readonly extraFields?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  readonly pageUrl?: string;
  readonly honeypot?: string;
  readonly screenshots?: readonly File[];
};

export interface IntakeRepository {
  listForms(projectId: string): Promise<IntakeForm[]>;
  createForm(projectId: string, input: CreateIntakeFormInput): Promise<IntakeForm>;
  updateForm(projectId: string, formId: string, patch: UpdateIntakeFormInput): Promise<IntakeForm>;
  deleteForm(projectId: string, formId: string): Promise<void>;
  getPublicForm(slug: string): Promise<PublicIntakeForm | null>;
  submitPublicForm(slug: string, input: SubmitIntakeFormInput): Promise<IntakeSubmissionResult>;
  trackSubmission(slug: string, token: string): Promise<TrackedIntakeSubmission | null>;
}

import type { TaskPriority, TaskStatus, TaskType } from '@/domain/task/Task';

export const MAX_INTAKE_SCREENSHOTS = 3;
export const MAX_INTAKE_SCREENSHOT_BYTES = 5 * 1024 * 1024;

export const ALLOWED_INTAKE_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

export type IntakeFormFieldType = 'text' | 'textarea' | 'select';

export type IntakeFormField = {
  readonly id: string;
  readonly label: string;
  readonly type: IntakeFormFieldType;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly options?: readonly string[];
};

export type IntakeForm = {
  readonly id: string;
  readonly projectId: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly enabled: boolean;
  readonly autoTriageAi: boolean;
  readonly fields: readonly IntakeFormField[];
  readonly submissionCount: number;
  readonly publicUrl: string;
  readonly widgetSnippet: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type PublicIntakeForm = {
  readonly slug: string;
  readonly title: string;
  readonly description: string | null;
  readonly fields: readonly IntakeFormField[];
};

export type IntakeSubmissionResult = {
  readonly trackingToken: string;
  readonly trackingUrl: string;
  readonly taskStatus: TaskStatus;
};

export type TrackedIntakeSubmission = {
  readonly slug: string;
  readonly formTitle: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly taskType: TaskType | null;
  readonly priority: TaskPriority | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type IntakeTrackStepKey = 'received' | 'in_progress' | 'review' | 'done';

export type IntakeTrackStep = {
  readonly key: IntakeTrackStepKey;
  readonly label: string;
  readonly description: string;
};

export const INTAKE_TRACK_STEPS: readonly IntakeTrackStep[] = [
  {
    key: 'received',
    label: 'Принято',
    description: 'Обращение зарегистрировано и ждёт разбора командой',
  },
  {
    key: 'in_progress',
    label: 'В работе',
    description: 'Команда работает над задачей',
  },
  {
    key: 'review',
    label: 'Проверка',
    description: 'Уточняем детали или проверяем результат',
  },
  {
    key: 'done',
    label: 'Выполнено',
    description: 'Задача завершена',
  },
];

export function intakeTrackStepIndex(status: TaskStatus): number {
  switch (status) {
    case 'backlog':
    case 'todo':
      return 0;
    case 'in_progress':
    case 'manual':
    case 'custom_1':
    case 'custom_2':
    case 'custom_3':
    case 'custom_4':
    case 'custom_5':
      return 1;
    case 'awaiting_clarification':
    case 'pending_approval':
      return 2;
    case 'done':
      return 3;
  }
}

export function intakeStatusLabel(status: TaskStatus): string {
  switch (status) {
    case 'backlog':
      return 'Принято в очередь';
    case 'todo':
      return 'Запланировано';
    case 'in_progress':
      return 'В работе';
    case 'awaiting_clarification':
      return 'Нужно уточнение';
    case 'pending_approval':
      return 'На проверке';
    case 'done':
      return 'Выполнено';
    case 'manual':
    case 'custom_1':
    case 'custom_2':
    case 'custom_3':
    case 'custom_4':
    case 'custom_5':
      return 'В работе';
  }
}

export function normalizeIntakeSlugInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 80);
}

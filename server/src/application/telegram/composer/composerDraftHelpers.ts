import { type TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';

// Колонка, в которую можно поставить новую задачу «как у той»: рабочие колонки доски. Готовую,
// сданную на утверждение или занятую воркером не наследуем — новая задача начинается заново.
export function activeColumn(status: string | null): VisibleKanbanStatus | null {
  return status === 'backlog' || status === 'manual' || status === 'todo' ? status : null;
}

// Одно значение на всех — или null, если они различаются (или их нет).
export function same<T>(values: readonly T[]): T | null {
  return values.length > 0 && values.every((value) => value === values[0]) ? values[0]! : null;
}

// Модель не назвала ответственного (нет или сам автор) — берём того, что по умолчанию.
export function withDefaultAssignee(
  resolved: string | null,
  fallback: string | null,
  creatorUserId: string,
): string | null {
  return (resolved === null || resolved === creatorUserId) && fallback ? fallback : resolved;
}

export function withDefaultAttachmentTargets(
  attachments: readonly TelegramDraftAttachment[],
): TelegramDraftAttachment[] {
  return attachments.map((attachment) => {
    const targets = attachment.targetSegmentIndexes ?? [];
    return {
      ...attachment,
      targetSegmentIndexes: targets.length > 0 ? [...new Set(targets)] : [0],
    };
  });
}

export function appendNewAttachments(
  current: readonly TelegramDraftAttachment[],
  incoming: readonly TelegramDraftAttachment[],
): { readonly attachments: TelegramDraftAttachment[]; readonly added: number } {
  const attachments: TelegramDraftAttachment[] = current.map((attachment) => ({
    ...attachment,
    targetSegmentIndexes: [...attachment.targetSegmentIndexes],
  }));
  const keys = new Set(attachments.map((attachment) => attachment.key));
  let added = 0;
  for (const attachment of withDefaultAttachmentTargets(incoming)) {
    if (keys.has(attachment.key)) continue;
    keys.add(attachment.key);
    attachments.push(attachment);
    added += 1;
  }
  return { attachments, added };
}

// «@мне» / «@я» / «@me» / «@себе» — ответственный сам автор.
export function isSelfAssigneeQuery(query: string): boolean {
  return /^(мне|я|себе|меня|me)$/i.test(query.trim().replace(/[.,:;!]+$/, ''));
}

// Режим прогона задачи воркеру из группы — флаг проекта «Полный прогон по умолчанию» (db/193).
export function groupRunMode(project: { readonly groupFullRunDefault?: boolean } | null): 'full' | 'quick' {
  return project?.groupFullRunDefault ? 'full' : 'quick';
}

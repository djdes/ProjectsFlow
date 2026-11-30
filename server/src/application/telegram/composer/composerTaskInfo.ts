import { type TelegramDraftSegment } from '../TelegramTaskDraftRepository.js';
import { VISIBLE_KANBAN_STATUSES, type VisibleKanbanStatus, type KanbanBoardSettings, resolveColumnLabel, isColumnHidden } from '../../../domain/kanban/KanbanSettings.js';
import { DEFAULT_COLUMN, STATUS_TO_CODE } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { escapeHtml } from './composerText.js';

// Куда легла задача — для итогового сообщения: проект (с пространством, если их несколько)
// или «Входящие · ответственный · пространство» (ответственный — у делегированных).
export async function destinationLabel(
  c: ComposerCtx,
  projectId: string | null,
  inboxWorkspaceId: string | undefined,
  spaces: ReadonlyMap<string, string> | null,
  inboxOwnerName?: string,
): Promise<string> {
  if (projectId) return projNameOf(c, projectId, spaces);
  const space = inboxWorkspaceId && spaces ? spaces.get(inboxWorkspaceId) : undefined;
  return ['Входящие', inboxOwnerName, space].filter(Boolean).join(' · ');
}

// Имена пространств пользователя для подписей проектов — только если их больше одного:
// одноимённые проекты разных пространств иначе неотличимы. null — подписывать незачем.
export async function spaceNames(c: ComposerCtx, userId: string): Promise<ReadonlyMap<string, string> | null> {
  const deps = c.deps.workspaces;
  if (!deps) return null;
  try {
    const mine = await deps.listForUser(userId);
    return mine.length > 1 ? new Map(mine.map((workspace) => [workspace.id, workspace.name])) : null;
  } catch {
    return null;
  }
}

// «Входящие» владельца. Пространство — решённое для черновика (workspaceForInbox). Не решено
// (старый черновик или зависимость не задана) — при делегировании пространство
// ответственного (если отправитель там тоже состоит), а не вкладка, которую отправитель
// последней открыл в браузере.
export async function inboxFor(c: ComposerCtx, ownerUserId: string, actorUserId: string, workspaceId?: string) {
  const delegated =
    workspaceId === undefined && ownerUserId !== actorUserId && c.deps.resolveDelegatedInboxWorkspace
      ? await c.deps.resolveDelegatedInboxWorkspace(ownerUserId, actorUserId).catch(() => null)
      : null;
  return c.deps.getOrCreateInbox.execute(ownerUserId, actorUserId, workspaceId ?? delegated ?? undefined);
}

export function taskUrl(c: ComposerCtx, projectId: string, taskId: string): string {
  return `${c.deps.appUrl.replace(/\/$/, '')}/projects/${projectId}?task=${taskId}`;
}

// spaces — имена пространств (см. spaceNames): у проекта подписываем его пространство,
// когда их у пользователя несколько.
export async function projNameOf(
  c: ComposerCtx,
  projectId: string | null,
  spaces: ReadonlyMap<string, string> | null = null,
): Promise<string> {
  if (!projectId) return 'Входящие';
  const project = await c.deps.projects.getById(projectId);
  if (!project) return 'проект';
  const space = spaces && project.workspaceId ? spaces.get(project.workspaceId) : undefined;
  return space ? `${project.name} · ${space}` : project.name;
}

// --- Колонки канбана конкретного проекта ---
export async function kanbanSettingsOf(c: ComposerCtx, projectId: string | null): Promise<KanbanBoardSettings | null> {
  if (!projectId) return null; // «Входящие»/без проекта → встроенные дефолты
  try {
    return await c.deps.projects.getKanbanSettings(projectId);
  } catch (err) {
    console.warn('[tg-composer] getKanbanSettings failed:', err);
    return null;
  }
}

// Видимые колонки проекта (статус+код+подпись) в фикс-порядке backlog→manual→todo→done.
// Скрытые (hidden) пропускаем, как на доске; backlog оставляем всегда (это дефолт-фолбэк).
export function columnOptions(
  c: ComposerCtx,
  settings: KanbanBoardSettings | null,
): { status: VisibleKanbanStatus; code: string; label: string }[] {
  const out: { status: VisibleKanbanStatus; code: string; label: string }[] = [];
  for (const status of VISIBLE_KANBAN_STATUSES) {
    const per = settings?.[status];
    if (status !== 'backlog' && isColumnHidden(per)) continue;
    out.push({ status, code: STATUS_TO_CODE[status], label: resolveColumnLabel(per, status) });
  }
  return out;
}

// Подпись выбранной (или дефолтной backlog) колонки под нужный проект.
export async function columnLabelFor(
  c: ComposerCtx,
  projectId: string | null,
  status: VisibleKanbanStatus | null,
): Promise<string> {
  const s = status ?? DEFAULT_COLUMN;
  const settings = await kanbanSettingsOf(c, projectId);
  return resolveColumnLabel(settings?.[s], s);
}

export async function createdTaskMetadata(
  c: ComposerCtx,
  assigneeName: string | undefined,
  projectId: string,
  status: VisibleKanbanStatus | null,
): Promise<string> {
  const label = !status || status === 'backlog'
    ? 'Черновик'
    : await columnLabelFor(c, projectId, status);
  return `👤 Ответственный: <b>${escapeHtml(assigneeName ?? 'Не назначен')}</b>\n📋 Статус: <b>${escapeHtml(label)}</b>`;
}

// Имя ответственного для показа. Показываем ТОЛЬКО того, кто реально станет ответственным:
// сматчился участник — его, иначе создателя (именно он и будет назначен при создании).
//
// Раньше здесь был третий вариант — показать сырое `assigneeName` от модели, когда id не
// сматчился. Это и вводило в заблуждение: карточка обещала одного ответственного, а задача
// уезжала на автора. Имя без id теперь не показываем: карточка должна отражать результат,
// а не намерение модели.
export async function assigneeLabelOf(
  c: ComposerCtx,
  seg: TelegramDraftSegment,
  fallbackUserId: string,
): Promise<string> {
  if (seg.assigneeUserId) {
    return (
      (await c.deps.users.getById(seg.assigneeUserId))?.displayName ??
      seg.assigneeName ??
      'Ответственный'
    );
  }
  return (await c.deps.users.getById(fallbackUserId))?.displayName ?? 'Вы';
}

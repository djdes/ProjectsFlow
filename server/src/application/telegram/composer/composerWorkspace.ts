import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { allowedWorkspaces, isGroupChat, resolveDraftWorkspace, sortWorkspaceOptions, type WorkspaceOption } from './resolveDraftWorkspace.js';
import { pickDraftWorkspaceWithAi } from './pickDraftWorkspaceWithAi.js';
import { WORKSPACE_OFF } from './composerConstants.js';
import { type ComposerCtx, composerNow } from './composerContext.js';
import { escapeHtml, excerpt, replyContextBlock, workspaceButtonText } from './composerText.js';
import { type Card, type WorkspaceView } from './composerTypes.js';

// ========================= Пространство задач без проекта =========================

// Задачи черновика, которые лягут во «Входящие» (без проекта), и их ответственные, если
// это не автор: «Входящие» такой задачи — у ответственного, и пространство должно быть общим.
export function inboxTargets(c: ComposerCtx, draft: TelegramTaskDraft): { any: boolean; delegates: string[] } {
  const delegatesOf = (ids: readonly (string | null)[]): string[] => [
    ...new Set(ids.filter((id): id is string => !!id && id !== draft.creatorUserId)),
  ];
  if (draft.segments) {
    const inbox = draft.segments.filter((segment) => segment.included && !segment.projectId);
    return { any: inbox.length > 0, delegates: delegatesOf(inbox.map((s) => s.assigneeUserId)) };
  }
  if (draft.projectId) return { any: false, delegates: [] };
  return { any: true, delegates: delegatesOf([draft.assigneeUserId]) };
}

// Первичное решение по пространству — когда содержимое черновика известно (после AI или в
// ручном флоу). Ошибка справочника оставляет черновик ждать выбора.
export async function decideWorkspace(c: ComposerCtx, draft: TelegramTaskDraft): Promise<TelegramTaskDraft> {
  const deps = c.deps.workspaces;
  if (!deps) return draft;
  try {
    const decision = await resolveDraftWorkspace(deps, {
      userId: draft.creatorUserId,
      chatId: draft.tgChatId,
      delegateIds: inboxTargets(c, draft).delegates,
      now: composerNow(c),
    });
    if (!decision) return draft;
    const patch =
      decision.kind === 'resolved'
        ? { workspaceId: decision.workspaceId, workspacePending: false }
        : { workspaceId: null, workspacePending: true };
    return (await c.deps.drafts.patchComposing(draft.id, patch)) ?? draft;
  } catch (err) {
    console.warn('[tg-composer] workspace decision failed:', err);
    return inboxTargets(c, draft).any
      ? (await c.deps.drafts.patchComposing(draft.id, { workspaceId: null, workspacePending: true })) ?? draft
      : draft;
  }
}

// Состояние пространства на момент показа/создания. Пересчитывается каждый раз: пользователь
// мог поменять проект или ответственного сегмента, и выбранное раньше пространство могло
// перестать подходить (ответственный там не состоит) — тогда снова спрашиваем.
export async function workspaceView(c: ComposerCtx, draft: TelegramTaskDraft): Promise<WorkspaceView> {
  const deps = c.deps.workspaces;
  if (!deps) return WORKSPACE_OFF;
  const targets = inboxTargets(c, draft);
  if (!targets.any) return WORKSPACE_OFF;
  // Черновик старше выбора пространства (ни решения, ни ожидания) — прежнее поведение.
  if (draft.workspaceId === null && !draft.workspacePending && targets.delegates.length === 0) return WORKSPACE_OFF;
  try {
    const mine = sortWorkspaceOptions(await deps.listForUser(draft.creatorUserId));
    if (mine.length === 0) return { mode: 'pending', current: null, options: [], multiple: true };
    const options = await allowedWorkspaces(deps, mine, targets.delegates);
    const current =
      options.find((workspace) => workspace.id === draft.workspaceId) ??
      (options.length === 1 ? options[0]! : null);
    return {
      mode: current ? 'decided' : 'pending',
      current,
      options,
      multiple: mine.length > 1 || !current,
    };
  } catch (err) {
    console.warn('[tg-composer] workspace view failed:', err);
    return { mode: 'pending', current: null, options: [], multiple: true, transientError: true };
  }
}

// Пространство для getOrCreateInbox. undefined — прежнее поведение (активное пространство);
// 'blocked' — не выбрано при ручном клике или нет ни одного общего пространства с исполнителем.
export async function workspaceForInbox(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  automatic: boolean,
): Promise<string | undefined | 'blocked'> {
  const view = await workspaceView(c, draft);
  if (view.mode === 'off') return undefined;
  if (view.current) return view.current.id;
  if (!automatic) return 'blocked';
  if (view.transientError) {
    throw new Error('workspace lookup temporarily unavailable during auto-create');
  }
  if (view.options.length === 0) return 'blocked';
  const picked = await autoPickPendingWorkspace(c, draft, view.options);
  if (!picked) return 'blocked';
  // Фиксируем выбранное ботом пространство в черновике, но НЕ записываем в chats.saveChoice,
  // чтобы автоматическое решение на таймауте не подменяло явный выбор человека для следующих задач.
  await c.deps.drafts
    .patch(draft.id, { workspaceId: picked, workspacePending: false })
    .catch(() => null);
  return picked;
}

// Автовыбор пространства по истечении таймера, когда никто не нажал кнопку в карточке:
// собирает контекст (проекты каждого пространства, соседние сегменты, исполнителей, чат) и
// просит модель выбрать лучшее пространство (с детерминированным фолбэком при сбое ИИ).
export async function autoPickPendingWorkspace(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  options: readonly WorkspaceOption[],
): Promise<string | null> {
  const targets = inboxTargets(c, draft);
  const projectsByWorkspaceId = new Map<string, string[]>();
  const projectWorkspaceById = new Map<string, string>();
  try {
    const allProjects = await c.deps.members.listProjectsForUser(draft.creatorUserId);
    for (const p of allProjects) {
      if (p.isInbox || p.status === 'archived' || !p.workspaceId) continue;
      projectWorkspaceById.set(p.id, p.workspaceId);
      const list = projectsByWorkspaceId.get(p.workspaceId) ?? [];
      list.push(p.name);
      projectsByWorkspaceId.set(p.workspaceId, list);
    }
  } catch {
    // Контекст проектов опционален — выбор сработает и по названиям пространств.
  }

  const siblingProjectWorkspaceIds: string[] = [];
  const siblingTitles: string[] = [];
  let tasksText = '';
  if (draft.segments) {
    const inboxLines: string[] = [];
    for (const seg of draft.segments) {
      if (!seg.included) continue;
      if (seg.projectId) {
        const wsId = projectWorkspaceById.get(seg.projectId);
        if (wsId) siblingProjectWorkspaceIds.push(wsId);
        const title = seg.title.trim() || excerpt(seg.body, 60);
        if (title) siblingTitles.push(title);
      } else {
        const block = [seg.title.trim(), seg.body.trim()].filter(Boolean).join(': ');
        if (block) inboxLines.push(block);
      }
    }
    tasksText = inboxLines.join('\n\n') || (draft.taskText ?? '');
  } else {
    tasksText = draft.taskText ?? '';
  }
  const replyBlock = replyContextBlock(draft.replyContext);
  if (replyBlock) {
    tasksText = [tasksText, replyBlock].filter(Boolean).join('\n\n');
  }

  const delegateNames = (
    await Promise.all(
      targets.delegates.map(async (id) => {
        try {
          return (await c.deps.users.getById(id))?.displayName ?? null;
        } catch {
          return null;
        }
      }),
    )
  ).filter((name): name is string => Boolean(name));

  const delegatedPreferredWorkspaceIds = c.deps.resolveDelegatedInboxWorkspace
    ? (
        await Promise.all(
          targets.delegates.map((delegateId) =>
            c.deps
              .resolveDelegatedInboxWorkspace!(delegateId, draft.creatorUserId)
              .catch(() => null),
          ),
        )
      ).filter((id): id is string => Boolean(id))
    : [];

  const linkedWorkspaceIds =
    isGroupChat(draft.tgChatId) && c.deps.workspaces
      ? await c.deps.workspaces.chats.linkedWorkspaceIds(draft.tgChatId).catch(() => [])
      : [];
  const lastChosenWorkspaceId = c.deps.workspaces
    ? ((await c.deps.workspaces.chats
        .getChoice(draft.tgChatId, draft.creatorUserId)
        .catch(() => null))?.workspaceId ?? null)
    : null;

  const picked = await pickDraftWorkspaceWithAi(
    { llm: c.deps.llm },
    {
      billedUserId: draft.creatorUserId,
      options,
      isGroupChat: isGroupChat(draft.tgChatId),
      linkedWorkspaceIds,
      lastChosenWorkspaceId,
      delegatedPreferredWorkspaceIds,
      siblingProjectWorkspaceIds,
      projectsByWorkspaceId,
      delegateNames,
      tasksText,
      siblingTasksText: siblingTitles.length > 0 ? siblingTitles.join('; ') : null,
    },
  );
  return picked?.workspaceId ?? options[0]?.id ?? null;
}

// Кнопки-варианты пространств, по два в ряд.
export function workspaceOptionRows(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  view: WorkspaceView,
): { text: string; callback_data: string }[][] {
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < view.options.length; i += 2) {
    rows.push(
      view.options.slice(i, i + 2).map((workspace) => ({
        text: workspaceButtonText(workspace, workspace.id === view.current?.id),
        callback_data: `ws:${draft.id}:${workspace.id}`,
      })),
    );
  }
  return rows;
}

export function renderWorkspacePicker(c: ComposerCtx, draft: TelegramTaskDraft, view: WorkspaceView): Card {
  const rows = workspaceOptionRows(c, draft, view);
  rows.push([{ text: '⬅️ Назад', callback_data: `ws:${draft.id}:b` }]);
  return {
    text: '🗂 <b>В какое пространство?</b>\nЗадачи без проекта лягут во «Входящие» выбранного пространства.',
    replyMarkup: { inline_keyboard: rows },
  };
}

// Строка «Пространство» карточки + подсказка, если не выбрано. Пусто, когда выбирать нечего.
export function workspaceLinesFor(c: ComposerCtx, view: WorkspaceView, label = 'Пространство'): string[] {
  if (view.mode === 'off') return [];
  if (view.current) return [`🗂 ${label}: <b>${escapeHtml(view.current.name)}</b>`];
  if (view.options.length === 0) return ['🗂 Нет общего пространства автора и исполнителей. Измени исполнителя или выбери проект.'];
  return [`🗂 ${label}: <b>не выбрано</b> — не понял, куда положить. Выбери кнопкой ниже.`];
}

// Ask only when unresolved; a decided workspace can be changed in the created task.
export function workspaceRows(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  view: WorkspaceView,
): { text: string; callback_data: string }[][] {
  return view.mode === 'pending' && view.multiple
    ? workspaceOptionRows(c, draft, view) : [];
}

// Подвал карточки: когда создам сам. Если вариантов несколько — предупреждаем, что подберём сами.
export function autoCreateFooter(c: ComposerCtx, view: WorkspaceView, verb = 'создам'): string {
  if (view.mode === 'pending' && view.multiple) {
    return view.options.length > 0
      ? `⏱ Не выберешь — через 10 минут сам подберу пространство и ${verb}.`
      : '⏸ Пока пространство не выбрано, задачу не создам.';
  }
  return `⏱ Без нажатия ${verb} автоматически через 10 минут.`;
}

// Пространство для «Входящих» владельца группы (сообщение от непривязанного участника). Здесь
// некого спросить: без кнопок, только по группе и прошлому выбору владельца в этом чате, иначе —
// как раньше.
export async function ownerInboxWorkspace(c: ComposerCtx, ownerUserId: string, chatId: number): Promise<string | undefined> {
  const deps = c.deps.workspaces;
  if (!deps) return undefined;
  try {
    const decision = await resolveDraftWorkspace(deps, {
      userId: ownerUserId,
      chatId,
      delegateIds: [],
      now: composerNow(c),
    });
    return decision?.kind === 'resolved' ? decision.workspaceId : undefined;
  } catch (err) {
    console.warn('[tg-composer] owner inbox workspace failed:', err);
    return undefined;
  }
}

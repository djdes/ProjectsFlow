import { type TelegramDraftOffered, type TelegramDraftSegment } from '../TelegramTaskDraftRepository.js';
import { type WaitForAiPromptJob } from '../../ai-prompt/WaitForAiPromptJob.js';
import { matchProjectMention } from './projectMention.js';
import { matchProjectAlias, pickProjectByHints } from './projectHints.js';
import { fuzzyMatch, greedyProjectPrefix } from './fuzzyMatch.js';
import { matchPerson, telegramIdOfMention } from './personMatch.js';
import { parseComposeSegments, type ParsedComposeSegment } from './parseComposeSegments.js';
import { endOfWeekDeadline } from './defaultDeadline.js';
import { fanOutCoAssignees, type CoAssignee } from './coAssignees.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';
import { COMPOSE_MAX_ATTEMPTS, COMPOSE_WAIT_MS, SEGMENT_TERMINAL } from './composerConstants.js';
import { type ComposerCtx, composerNow } from './composerContext.js';
import { isSelfAssigneeQuery, withDefaultAssignee } from './composerDraftHelpers.js';
import { standardGroup } from './composerOrigins.js';
import { projNameOf, spaceNames } from './composerTaskInfo.js';
import { escapeHtml } from './composerText.js';

// Проекты рабочей группы (db/189). null — ограничения нет (личка, группа без списка).
export async function chatProjectScope(c: ComposerCtx, chatId: number): Promise<ReadonlySet<string> | null> {
  if (chatId >= 0 || !c.deps.groupProjects) return null;
  const ids = await c.deps.groupProjects.allowedProjectIds(chatId).catch((err) => {
    console.warn('[tg-composer] group projects lookup failed:', err);
    return [] as readonly string[];
  });
  return ids.length > 0 ? new Set(ids) : null;
}

// Проекты автора, доступные в этом чате: в группе со списком — только её проекты.
export async function chatProjects(c: ComposerCtx, userId: string, chatId: number) {
  const all = await c.deps.members.listProjectsForUser(userId);
  const scope = await chatProjectScope(c, chatId);
  return scope ? all.filter((p) => scope.has(p.id)) : all;
}

export async function groupProjectsText(c: ComposerCtx, scope: ReadonlySet<string>): Promise<string> {
  const names = (
    await Promise.all([...scope].map((id) => c.deps.projects.getById(id).catch(() => null)))
  )
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .map((p) => `«${escapeHtml(p.name)}»`);
  return names.length > 0
    ? `⚠️ В этой группе доступны: ${names.join(', ')}. Назовите один из них — в другой проект задачу отсюда не поставлю.`
    : '⚠️ Этот проект недоступен в группе.';
}

// Варианты проектов для пикера: имя + пространство в подписи кнопки.
export async function listOfferedProjects(
  c: ComposerCtx,
  userId: string,
  projects: readonly { readonly id: string; readonly name: string; readonly workspaceId?: string }[],
): Promise<NonNullable<TelegramDraftOffered['projects']>> {
  const spaces = await spaceNames(c, userId);
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    ...(spaces && p.workspaceId && spaces.has(p.workspaceId)
      ? { space: spaces.get(p.workspaceId) ?? null }
      : {}),
  }));
}

// ========================= AI-перефраз (compose) =========================

// Проект-хинт для AI: из `+Проект` (pinned — пинит все сегменты) или угаданный по тексту
// (@упоминание «в <name>», привычное название в группе) — только запасной для сегментов,
// где модель проект не выбрала. Возвращает projectId (null если не указан/неоднозначен)
// и очищенный текст задачи.
export async function resolveProjectHint(
  c: ComposerCtx,
  userId: string,
  parsed: { projectQuery: string | null; taskText: string },
  // Чат группы: искать только среди её проектов (db/189). null — все проекты автора.
  chatId: number | null = null,
): Promise<{ projectId: string | null; taskText: string; ambiguous?: boolean; pinned: boolean }> {
  const taskText = parsed.taskText.trim();
  const list = async () =>
    (chatId === null
      ? await c.deps.members.listProjectsForUser(userId)
      : await chatProjects(c, userId, chatId)
    ).filter((p) => !p.isInbox);
  if (parsed.projectQuery === null) {
    const all = await list();
    const mentioned = matchProjectMention(taskText, all)?.id ?? null;
    // В рабочей группе — ещё и по привычному названию/основе (db/192); иначе решит ИИ.
    const inGroup =
      chatId !== null && chatId < 0 &&
      (await c.deps.groupProjects?.standardGroupInfo?.(chatId).catch(() => null)) != null;
    const hinted = !mentioned && inGroup ? (pickProjectByHints(taskText, all)?.id ?? null) : null;
    return { projectId: mentioned ?? hinted, taskText, pinned: false };
  }
  const all = await list();
  const segment = [parsed.projectQuery, parsed.taskText].filter((s) => s.length > 0).join(' ');
  const greedy = greedyProjectPrefix(segment, all, (p) => p.name);
  // Одноимённые проекты выбирает автор кнопкой с названием пространства.
  if (greedy && greedy.ties.length > 1) return { projectId: null, taskText, ambiguous: true, pinned: true };
  if (greedy) return { projectId: greedy.item.id, taskText: greedy.remainder.trim(), pinned: true };
  const r = fuzzyMatch(parsed.projectQuery, all, (p) => p.name);
  if (r.unique) return { projectId: r.unique.id, taskText, pinned: true };
  const alias = matchProjectAlias(parsed.projectQuery, all);
  if (alias) return { projectId: alias.id, taskText, pinned: true };
  return { projectId: null, taskText, pinned: true };
}

/**
 * Совместная задача: кого назвали в «@Вася @Петя». Порядок резолва тот же, что у одиночного
 * @ответственного: участники проекта (Telegram @username, затем имя); в рабочей группе с
 * проектом неизвестное имя — ответ со списком, кого можно назначить; угаданный (не явный)
 * проект уступает названному человеку — тогда задачи уходят без проекта.
 * Справочник недоступен — пустой список: сообщение пойдёт обычным потоком.
 */
export async function resolveCoAssignees(
  c: ComposerCtx,
  userId: string,
  chatId: number,
  projectId: string | null,
  projectExplicit: boolean,
  queries: readonly string[],
): Promise<
  | { readonly kind: 'help'; readonly text: string }
  | { readonly kind: 'ok'; readonly assignees: CoAssignee[]; readonly dropProject: boolean }
> {
  try {
    const candidates = await assigneeCandidates(c, userId, projectId);
    const group = projectId ? await standardGroup(c, chatId) : null;
    let everyone: readonly { id: string; displayName: string }[] | null = null;
    const assignees: CoAssignee[] = [];
    let dropProject = false;
    const add = (id: string, displayName: string) => {
      if (!assignees.some((a) => a.userId === id)) assignees.push({ userId: id, displayName });
    };
    for (const query of queries) {
      if (isSelfAssigneeQuery(query)) {
        const self = candidates.find((c) => c.id === userId)
          ?? (await c.deps.users.getById(userId).catch(() => null));
        add(userId, self?.displayName ?? 'Автор');
        continue;
      }
      const match = await matchAssignee(c, query, candidates);
      if (match.unique) {
        add(match.unique.id, match.unique.displayName);
        continue;
      }
      if (projectId && group) {
        return { kind: 'help', text: await assigneeHelpText(c, projectId, query, match.matches, candidates) };
      }
      if (projectId && !projectExplicit) {
        everyone ??= await assigneeCandidates(c, userId, null);
        const wide = await matchAssignee(c, query, everyone);
        if (wide.unique) {
          add(wide.unique.id, wide.unique.displayName);
          dropProject = true;
        }
      }
    }
    return { kind: 'ok', assignees, dropProject };
  } catch (err) {
    console.warn('[tg-composer] co-assignee resolve failed:', err);
    return { kind: 'ok', assignees: [], dropProject: false };
  }
}

// Черновик совместной задачи до ИИ-разбора: копия исходного текста каждому исполнителю.
export function rawCoAssigneeSegments(
  c: ComposerCtx,
  taskText: string,
  projectId: string | null,
  column: VisibleKanbanStatus | null,
  assignees: readonly CoAssignee[],
): TelegramDraftSegment[] {
  const base: TelegramDraftSegment = {
    title: '',
    body: taskText.trim(),
    projectId,
    projectName: null,
    assigneeUserId: null,
    assigneeName: null,
    deadline: endOfWeekDeadline(composerNow(c)),
    included: true,
    targetStatus: column,
    taskType: null,
    existingTaskId: null,
    sourceExcerpt: null,
  };
  return fanOutCoAssignees([base], assignees).segments;
}

// Размножение разобранных задач по исполнителям. Проект, выбранный моделью, может не
// включать кого-то из них — его копию переносим так же, как задачу одиночного
// @ответственного (keepAssigneeProjects), иначе CreateTask её отвергнет.
export async function fanOutForCoAssignees(
  c: ComposerCtx,
  segments: readonly TelegramDraftSegment[],
  assignees: readonly CoAssignee[],
  hintProjectId: string | null,
  creatorUserId: string,
): Promise<{ segments: TelegramDraftSegment[]; origin: number[] }> {
  const fanned = fanOutCoAssignees(segments, assignees);
  if (hintProjectId) return fanned;
  const result = fanned.segments.slice();
  for (const assignee of assignees) {
    if (assignee.userId === creatorUserId) continue;
    const indexes = fanned.segments.flatMap((segment, index) =>
      segment.coAssignees && segment.assigneeUserId === assignee.userId ? [index] : [],
    );
    if (indexes.length === 0) continue;
    const kept = await keepAssigneeProjects(c, indexes.map((i) => fanned.segments[i]!), assignee.userId, creatorUserId);
    indexes.forEach((segmentIndex, k) => {
      result[segmentIndex] = kept[k]!;
    });
  }
  return { segments: result, origin: fanned.origin };
}

// Текст для AI: задача + (если в `@ответственный` назван человек) явная подсказка модели.
export function buildAiText(c: ComposerCtx, taskText: string, assigneeQuery: string | null): string {
  const t = taskText.trim();
  if (assigneeQuery && assigneeQuery.trim().length > 0) {
    return `${t}\n\nОтветственный: ${assigneeQuery.trim()}`;
  }
  return t;
}

export async function resolveUniqueAssignee(
  c: ComposerCtx,
  userId: string,
  projectId: string | null,
  assigneeQuery: string | null,
): Promise<string | null> {
  if (!assigneeQuery?.trim()) return null;
  const candidates = await assigneeCandidates(c, userId, projectId);
  return (await matchAssignee(c, assigneeQuery, candidates)).unique?.id ?? null;
}

/**
 * Проект, который текст не назвал явно (`+Проект`), а угадан по упоминанию («… в TasksFlow»)
 * или взят из задачи, на которую ответили, уступает явному @ответственному. Человек, которого
 * назвали, — более сильное указание: если его нет в угаданном проекте, он ищется среди всех
 * коллег автора, а проект снимается. Иначе задача молча уходила на автора (прод, 28.10.2026:
 * «@tepei_kms … будут в tasksflow.ru» → все задачи Денису в TasksFlow).
 * Возвращает найденного ответственного или null — тогда всё остаётся как было.
 */
export async function assigneeOverImplicitProject(
  c: ComposerCtx,
  userId: string,
  projectId: string | null,
  assigneeQuery: string | null,
): Promise<string | null> {
  if (!projectId || !assigneeQuery?.trim()) return null;
  return resolveUniqueAssignee(c, userId, null, assigneeQuery);
}

// Кого вообще можно назначить: участники проекта, а без проекта — люди, с которыми автор
// делит хотя бы один проект.
export async function assigneeCandidates(
  c: ComposerCtx,
  userId: string,
  projectId: string | null,
): Promise<readonly { id: string; displayName: string; email?: string | null }[]> {
  return projectId
    ? (await c.deps.members.listByProject(projectId)).map((member) => ({
        id: member.userId,
        displayName: member.user.displayName,
        email: member.user.email ?? null,
      }))
    : await c.deps.members.listSharedUsers(userId);
}

/**
 * Единый резолв «кого назвали» → участник. Один порядок для ВСЕХ путей: явное @упоминание
 * в тексте, ручная карточка и AI-сегменты.
 *
 * 1. Telegram @username. В TG людей зовут именно так, а у пользователя может быть привязан
 *    ровно один Telegram — значит username однозначно указывает на аккаунт. Раньше это
 *    работало только в «@Бот @Человек», а при постановке задачи `@hotspotping` не находился
 *    ни по одному пути: резолв шёл лишь по отображаемому имени в ProjectsFlow.
 * 2. Отображаемое имя — фоллбэк для «Вася», «для Олега» и т.п.
 *
 * Найденного по username сверяем со списком кандидатов: метод ищет по всей базе, а назначить
 * можно только участника — иначе CreateTask отвергнет ассайни уже при создании.
 */
export async function matchAssignee(
  c: ComposerCtx,
  query: string,
  candidates: readonly { id: string; displayName: string; email?: string | null }[],
): Promise<{
  unique: { id: string; displayName: string } | null;
  matches: readonly { id: string; displayName: string }[];
}> {
  const clean = query.trim().replace(/[.,:;!?)]+$/u, '');
  if (clean.length === 0) return { unique: null, matches: [] };
  // Упоминание человека без @username (text_mention): Telegram дал его id — сверяем с
  // привязанным аккаунтом, имя не угадываем.
  const tgId = telegramIdOfMention(clean);
  if (tgId !== null) {
    try {
      const linked = await c.deps.users.findUserIdByTelegramUserId(tgId);
      const member = linked ? candidates.find((c) => c.id === linked) : undefined;
      return member ? { unique: member, matches: [member] } : { unique: null, matches: [] };
    } catch (err) {
      console.warn('[tg-composer] telegram id lookup failed:', err);
      return { unique: null, matches: [] };
    }
  }
  try {
    const byUsername = await c.deps.users.findUserIdByTelegramUsername(clean);
    const member = byUsername ? candidates.find((c) => c.id === byUsername) : undefined;
    if (member) return { unique: member, matches: [member] };
  } catch (err) {
    // Резолв по username — уточнение, а не условие: падение справочника не должно ломать
    // приём задачи, дальше отработает совпадение по имени.
    console.warn('[tg-composer] telegram username lookup failed:', err);
  }
  const r = matchPerson(clean, candidates);
  return { unique: r.unique, matches: r.matches };
}

// Опрос compose-job: до COMPOSE_MAX_ATTEMPTS long-poll'ов (≈150с в проде; в тестах мок
// мгновенный). Бросает на не-succeeded / пустом / битом JSON → caller откатится на ручной.
export async function pollCompose(c: ComposerCtx, userId: string, jobId: string): Promise<ParsedComposeSegment[]> {
  let job: Awaited<ReturnType<WaitForAiPromptJob['execute']>> = null;
  for (let i = 0; i < COMPOSE_MAX_ATTEMPTS; i++) {
    job = await c.deps.waitForAiPromptJob.execute({ userId, jobId, maxWaitMs: COMPOSE_WAIT_MS });
    if (job && SEGMENT_TERMINAL.has(job.status)) break;
  }
  if (!job || job.status !== 'succeeded' || !job.improvedText) {
    throw new Error(`compose job not ready: ${job?.status ?? 'timeout'}${job?.error ? ` (${job.error})` : ''}`);
  }
  return parseComposeSegments(job.improvedText);
}

// Парсинг-результат → доменные сегменты черновика. hintProjectId (если задан +Проектом)
// пинит все сегменты в этот проект (ответственного оставляем — провалидируется при создании).
// fallbackProjectId — угаданный по тексту проект: берём только для сегментов, где модель
// проект не выбрала (и не нужно уточнять пространство).
export async function toDraftSegments(
  c: ComposerCtx,
  parsed: ParsedComposeSegment[],
  hintProjectId: string | null,
  creatorUserId: string,
  // «Готово»-режим: колонка каждого сегмента фиксируется в 'done' (см. startFromMessage).
  forceStatus: VisibleKanbanStatus | null = null,
  hintAssigneeUserId: string | null = null,
  // Replies can add a comment; an explicit duplicate can propose a description append.
  // Mere topic similarity must still produce a separate task.
  allowAppend = false,
  // Ответственный по умолчанию, когда модель никого не назвала (не нашла или поставила автора).
  defaultAssigneeUserId: string | null = null,
  // Чат группы: проекты сегментов — только из её списка (db/189).
  chatId: number | null = null,
  fallbackProjectId: string | null = null,
): Promise<TelegramDraftSegment[]> {
  const out: TelegramDraftSegment[] = [];
  const projects = hintProjectId
    ? []
    : (chatId === null
        ? await c.deps.members.listProjectsForUser(creatorUserId)
        : await chatProjects(c, creatorUserId, chatId)
      ).filter((p) => !p.isInbox);
  const fallback = fallbackProjectId ? projects.find((p) => p.id === fallbackProjectId) ?? null : null;
  for (const s of parsed) {
    let project = hintProjectId ? null : matchSegmentProject(c, s, projects);
    // An explicit @assignee is a human instruction for the whole message. AI must
    // not replace it with the author or omit it when choosing a workspace/project.
    const assigneeUserId = hintAssigneeUserId ?? await resolveSegmentAssignee(c, s, null, creatorUserId);
    const name = (project?.name ?? s.projectName)?.trim().toLocaleLowerCase('ru');
    let choices = name ? projects.filter((p) => p.name.trim().toLocaleLowerCase('ru') === name) : [];
    let projectChoices: TelegramDraftSegment['projectChoices'];
    if (!hintProjectId && choices.length > 1) {
      if (assigneeUserId && assigneeUserId !== creatorUserId && c.deps.workspaces) {
        const allowed = await Promise.all(choices.map((p) => c.deps.workspaces!.isMember(p.workspaceId, assigneeUserId)));
        choices = choices.filter((_p, idx) => allowed[idx]);
      }
      // Trust the model's explicit project when it remains accessible to the assignee.
      project = choices.find((candidate) => candidate.id === s.projectId)
        ?? (choices.length === 1 ? choices[0]! : null);
      if (!project) projectChoices = await listOfferedProjects(c, creatorUserId, choices);
    }
    // Угаданный проект — только если модель не назвала проект и пространство не спрашиваем.
    const guessed = !hintProjectId && !project && projectChoices === undefined ? fallback : null;
    const projectId = hintProjectId ?? project?.id ?? guessed?.id ?? null;
    out.push({
      title: s.title,
      body: s.body,
      projectId,
      projectName: hintProjectId ? null : (project?.name ?? guessed?.name ?? s.projectName),
      ...(projectChoices !== undefined ? { projectChoices } : {}),
      assigneeUserId: withDefaultAssignee(
        hintAssigneeUserId ?? (projectId ? await resolveSegmentAssignee(c, s, projectId, creatorUserId) : assigneeUserId),
        defaultAssigneeUserId,
        creatorUserId,
      ),
      assigneeName: hintAssigneeUserId ? null : s.assigneeName,
      // Срока нет — ставим конец недели ЗДЕСЬ, а не при создании: так он попадает в карточку,
      // пользователь его видит и может поменять пресетом до подтверждения. Оставить пустым
      // нельзя — CreateTask тогда проставит «сегодня», и задача из чата сразу просрочена.
      deadline: s.deadline ?? endOfWeekDeadline(composerNow(c)),
      included: true,
      // null = дефолт 'backlog' (ЧЕРНОВИКИ) пока юзер не выбрал колонку; forceStatus='done'
      // приходит из «Готово»-режима и ставит все сегменты сразу в «Готово».
      targetStatus: forceStatus,
      taskType: s.taskType,
      existingTaskId: (allowAppend || s.isDuplicate === true) && projectChoices === undefined ? s.existingTaskId : null,
      isDuplicate: s.isDuplicate === true,
      sourceExcerpt: s.sourceExcerpt,
    });
  }
  if (hintAssigneeUserId && hintAssigneeUserId !== creatorUserId && !hintProjectId) {
    return keepAssigneeProjects(c, out, hintAssigneeUserId, creatorUserId);
  }
  return out;
}

/**
 * Явный @ответственный — указание на всё сообщение, а модель раскладывает его задачи по
 * проектам сама и иногда кладёт одну в проект, где этого человека нет. CreateTask такую
 * задачу отвергает, и она молча пропадала из пачки (прод, 28.10.2026: «Исправить просрочку
 * в накладной Саба» ушла в «Производство» чужого пространства). Такой сегмент переносим
 * в проект, куда легла большая часть остальных задач этого человека, а если такого нет —
 * во «Входящие» (их пространство решается с учётом ответственного).
 */
export async function keepAssigneeProjects(
  c: ComposerCtx,
  segments: TelegramDraftSegment[],
  assigneeUserId: string,
  creatorUserId: string,
): Promise<TelegramDraftSegment[]> {
  const membership = new Map<string, Promise<boolean>>();
  const isMember = (projectId: string): Promise<boolean> => {
    let known = membership.get(projectId);
    if (!known) {
      known = assigneeCandidates(c, creatorUserId, projectId)
        .then((candidates) => candidates.some((c) => c.id === assigneeUserId))
        // Справочник недоступен — не трогаем проект: лучше прежнее поведение, чем потеря.
        .catch(() => true);
      membership.set(projectId, known);
    }
    return known;
  };
  const fits = await Promise.all(
    segments.map((s) => (s.projectId && !s.projectChoices ? isMember(s.projectId) : Promise.resolve(true))),
  );
  const votes = new Map<string, { count: number; name: string | null }>();
  segments.forEach((s, i) => {
    if (!s.projectId || !fits[i]) return;
    const v = votes.get(s.projectId) ?? { count: 0, name: s.projectName };
    votes.set(s.projectId, { count: v.count + 1, name: v.name ?? s.projectName });
  });
  const [fallbackId, fallback] = [...votes.entries()].sort((a, b) => b[1].count - a[1].count)[0] ?? [null, null];
  return segments.map((s, i) =>
    fits[i] ? s : { ...s, projectId: fallbackId, projectName: fallback?.name ?? null, existingTaskId: null },
  );
}

// Модель переписывает id проекта из контекста и иногда портит его: в проде пришло
// «b1d4e7a-…» вместо «b1dd4e7a-…». С таким id CreateTask отвечает «Project not found».
// Поэтому id сверяем с проектами автора, битый восстанавливаем по имени проекта (модель
// отдаёт его рядом), а не вышло — сегмент уходит во «Входящие», как без проекта.
export function matchSegmentProject<P extends { id: string; name: string }>(
  c: ComposerCtx,
  seg: ParsedComposeSegment,
  projects: readonly P[],
): P | null {
  if (!seg.projectId) return null;
  const byId = projects.find((p) => p.id === seg.projectId);
  if (byId) return byId;
  const name = seg.projectName?.trim().toLowerCase();
  const byName = name ? projects.filter((p) => p.name.trim().toLowerCase() === name) : [];
  return byName.length === 1 ? (byName[0] ?? null) : null;
}

// Модель часто называет ответственного, но не возвращает его id. В проде это выглядело так:
// {"assigneeUserId":null,"assigneeName":"hotspotping"} — карточка показывала имя, а в задачу
// уходил `assigneeUserId ?? userId`, то есть автор. Пользователь видел «ответственный
// определён» и получал задачу на себя.
//
// Сопоставляем имя тем же fuzzyMatch по тем же кандидатам, что и ручной путь (см. резолв
// @упоминания выше) — отдельной эвристики заводить не надо. Не совпало однозначно → null,
// и тогда карточка честно покажет автора, а не имя, которое всё равно не применится.
// id от модели берём, только если это автор или участник: битый или чужой id CreateTask
// отвергнет (как и битый id проекта, см. matchSegmentProject), и задача не создастся вовсе.
export async function resolveSegmentAssignee(
  c: ComposerCtx,
  seg: ParsedComposeSegment,
  projectId: string | null,
  creatorUserId: string,
): Promise<string | null> {
  if (seg.assigneeUserId === creatorUserId) return creatorUserId;
  const name = seg.assigneeName?.trim();
  if (!seg.assigneeUserId && !name) return null;
  try {
    const candidates = await assigneeCandidates(c, creatorUserId, projectId);
    if (seg.assigneeUserId && candidates.some((c) => c.id === seg.assigneeUserId)) {
      return seg.assigneeUserId;
    }
    if (!name) return null;
    return (await matchAssignee(c, name, candidates)).unique?.id ?? null;
  } catch (err) {
    // Резолв ответственного — украшение, а не условие создания задачи: список участников
    // недоступен → создаём на автора, как и раньше.
    console.warn('[tg-composer] segment assignee resolve failed:', err);
    return null;
  }
}

// Ответ в группе, когда названного ответственного нельзя назначить в проект.
export async function assigneeHelpText(
  c: ComposerCtx,
  projectId: string,
  query: string,
  matches: readonly { id: string; displayName: string }[],
  candidates: readonly { id: string; displayName: string }[],
): Promise<string> {
  const projName = await projNameOf(c, projectId);
  // Упоминание без @username (text_mention) — показываем не служебный id, а «этот человек».
  if (telegramIdOfMention(query) !== null) query = 'Этот человек';
  const names = (list: readonly { displayName: string }[]) =>
    list.map((c) => escapeHtml(c.displayName)).join(', ');
  if (matches.length > 1) {
    return `❓ «${escapeHtml(query)}» — подходит несколько человек: ${names(matches)}. Уточните, кому поставить задачу.`;
  }
  const shown = candidates.slice(0, 15);
  const more = candidates.length > shown.length ? ` и ещё ${candidates.length - shown.length}` : '';
  return (
    `⚠️ «${escapeHtml(query)}» не участник проекта «${escapeHtml(projName)}» — задачу не поставил.\n` +
    (shown.length > 0
      ? `Назначить можно: ${names(shown)}${more}. Пишите @username в Telegram, имя или «@мне».`
      : 'В проекте пока нет участников, кому можно её назначить.')
  );
}

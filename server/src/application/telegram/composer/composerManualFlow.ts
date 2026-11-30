import { type InlineQueryResultArticle } from '../TelegramClient.js';
import { type TelegramTaskDraft, type TelegramDraftAttachment, type TelegramDraftOffered } from '../TelegramTaskDraftRepository.js';
import { matchProjectMention } from './projectMention.js';
import { matchProjectAlias, pickProjectByHints } from './projectHints.js';
import { parseComposerMessage } from './parseComposerMessage.js';
import { fuzzyMatch, greedyProjectPrefix } from './fuzzyMatch.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';
import { nextCard } from './composerCards.js';
import { AUTO_CREATE_SECONDS, DRAFT_TTL_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { isSelfAssigneeQuery, withDefaultAttachmentTargets } from './composerDraftHelpers.js';
import { respond } from './composerIo.js';
import { assigneeCandidates, assigneeOverImplicitProject, chatProjects, chatProjectScope, listOfferedProjects, matchAssignee } from './composerResolution.js';
import { type ManualFlowExtras, type ReplyDefaults } from './composerTypes.js';
import { decideWorkspace } from './composerWorkspace.js';

// Ручной флоу (без AI): парсит `+проект текст @ответственный`, ведёт многошаговый выбор кнопками.
// waitMsgId — если задан (осталось сообщение «Ожидайте…» от AI-попытки), первую карточку
// рендерим редактированием этого сообщения, иначе шлём новое.
export async function manualFlow(
  c: ComposerCtx,
  userId: string,
  chatId: number,
  rawText: string,
  waitMsgId?: number,
  attachments: readonly TelegramDraftAttachment[] = [],
  existingDraft?: TelegramTaskDraft,
  sourceKey: string | null = null,
  // «Готово»-режим: одиночная задача создаётся сразу в этой колонке (см. startFromMessage).
  forceStatus: VisibleKanbanStatus | null = null,
  extras: ManualFlowExtras = {},
): Promise<void> {
  let parsed = parseComposerMessage(rawText);
  // «@мне» — ответственный сам автор.
  const selfAssigned = parsed.assigneeQuery !== null && isSelfAssigneeQuery(parsed.assigneeQuery);
  if (selfAssigned) parsed = { ...parsed, assigneeQuery: null };
  // Чем заполнить то, что текст не называет: задача, на которую ответили, или (повтор после
  // сбоя ИИ) то, что уже лежит в черновике.
  const defaults: ReplyDefaults | null =
    extras.defaults ??
    (existingDraft
      ? { projectId: existingDraft.projectId, assigneeUserId: existingDraft.assigneeUserId, status: existingDraft.targetStatus }
      : null);

  // Резолв проекта. taskText может быть переопределён жадным матчем многословного имени.
  let projectId: string | null = null; // null = «Входящие» (если решено)
  let offeredProjects: TelegramDraftOffered['projects'] | undefined;
  let taskText = parsed.taskText.trim();
  if (parsed.projectQuery !== null) {
    const all = (await chatProjects(c, userId, chatId)).filter((p) => !p.isInbox);
    // Сегмент «<проект> <текст>» для жадного матча многословных имён.
    const segment = [parsed.projectQuery, parsed.taskText].filter((s) => s.length > 0).join(' ');
    const greedy = greedyProjectPrefix(segment, all, (p) => p.name);
    if (greedy) {
      taskText = greedy.remainder.trim();
      // Одноимённые проекты (обычно — в разных пространствах): какой из них, решает человек.
      if (greedy.ties.length > 1) offeredProjects = await listOfferedProjects(c, userId, greedy.ties);
      else projectId = greedy.item.id;
    } else {
      const r = fuzzyMatch(parsed.projectQuery, all, (p) => p.name);
      // Привычное название проекта (aliases, db/192): «+конфиг» → «Конфигуратор».
      const alias = r.unique ? null : matchProjectAlias(parsed.projectQuery, all);
      if (r.unique || alias) {
        projectId = (r.unique ?? alias)!.id;
      } else {
        const list = r.matches.length > 0 ? r.matches : all;
        offeredProjects = await listOfferedProjects(c, userId, list);
      }
    }
  }

  if (parsed.projectQuery === null && defaults?.projectId) projectId = defaults.projectId;
  if (parsed.projectQuery === null && !projectId) {
    const all = (await chatProjects(c, userId, chatId)).filter(p => !p.isInbox);
    projectId = matchProjectMention(taskText, all)?.id ?? null;
    const inGroup = chatId < 0 && (await c.deps.groupProjects?.standardGroupInfo?.(chatId).catch(() => null)) != null;
    // В группе с одним доступным проектом — он, без вопросов (db/189).
    if (!projectId && all.length === 1 && (await chatProjectScope(c, chatId))) projectId = all[0]!.id;
    // В рабочей группе — по названию, привычному названию или их основе (db/192).
    if (!projectId && inGroup) projectId = pickProjectByHints(taskText, all)?.id ?? null;
  }

  if (taskText.length === 0) {
    await respond(c,
      chatId,
      waitMsgId ?? null,
      '📝 Напиши текст задачи. Например: <code>+Проект Обнови билд @Коллега</code> или просто текст — добавлю во «Входящие».',
    );
    return;
  }

  // Резолв ответственного.
  let assigneeUserId: string | null = null;
  let offeredMembers: TelegramDraftOffered['members'] | undefined;
  if (parsed.assigneeQuery !== null) {
    const candidates = await assigneeCandidates(c, userId, projectId);
    const r = await matchAssignee(c, parsed.assigneeQuery, candidates);
    const yielded = r.unique || parsed.projectQuery !== null
      ? null
      : await assigneeOverImplicitProject(c, userId, projectId, parsed.assigneeQuery);
    if (r.unique) {
      assigneeUserId = r.unique.id;
    } else if (yielded) {
      assigneeUserId = yielded;
      projectId = null;
    } else {
      const list = r.matches.length > 0 ? r.matches : candidates;
      offeredMembers = list.map((u) => ({ id: u.id, displayName: u.displayName }));
    }
  }

  if (parsed.assigneeQuery === null && defaults?.assigneeUserId) assigneeUserId = defaults.assigneeUserId;
  if (forceStatus === 'todo' && parsed.assigneeQuery === null) assigneeUserId = userId;
  if (selfAssigned) assigneeUserId = userId;

  if (offeredProjects && assigneeUserId && assigneeUserId !== userId && c.deps.workspaces) {
    const all = await chatProjects(c, userId, chatId);
    const allowed = await Promise.all(offeredProjects.map(async (choice) => {
      const project = all.find((p) => p.id === choice.id);
      return project && await c.deps.workspaces!.isMember(project.workspaceId, assigneeUserId!);
    }));
    const shared = offeredProjects.filter((_p, idx) => allowed[idx]);
    if (shared.length === 1) {
      projectId = shared[0]!.id;
      offeredProjects = undefined;
    } else if (shared.length > 1) offeredProjects = shared;
  }

  const offered: TelegramDraftOffered | null =
    offeredProjects || offeredMembers
      ? { ...(offeredProjects ? { projects: offeredProjects } : {}), ...(offeredMembers ? { members: offeredMembers } : {}) }
      : null;

  const draftId = existingDraft?.id ?? c.deps.shortIdGen();
  const draft = existingDraft
    ? ((await c.deps.drafts.patch(draftId, {
        taskText,
        projectId,
        assigneeUserId,
        offered,
        // AI may have persisted segments before a later render/transport error. This fallback
        // renders a manual tc:-card, so its stored finalize path must be manual as well.
        segments: null,
        targetStatus: forceStatus ?? defaults?.status ?? null,
        attachments: withDefaultAttachmentTargets(attachments),
      })) ?? existingDraft)
    : await c.deps.drafts.create({
        id: draftId,
        sourceKey,
        creatorUserId: userId,
        tgChatId: chatId,
        taskText,
        projectId,
        assigneeUserId,
        offered,
        targetStatus: forceStatus ?? defaults?.status ?? null,
        attachments: withDefaultAttachmentTargets(attachments),
        replyContext: extras.replyContext ?? null,
        ttlSeconds: DRAFT_TTL_SECONDS,
        autoCreateSeconds: AUTO_CREATE_SECONDS,
      });
  // A concurrent retry may have won the unique source_key insert. Its worker owns rendering;
  // this delivery is already durable and can be acknowledged without sending a duplicate card.
  if (!existingDraft && draft.id !== draftId) return;

  const decided = await decideWorkspace(c, draft);
  const card = await nextCard(c, decided);
  const text = extras.notice ? `${extras.notice}\n\n${card.text}` : card.text;
  const tgMessageId = await respond(c, chatId, waitMsgId ?? null, text, card.replyMarkup);
  if (tgMessageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId });
}

// Phase D — inline-режим: `@ProjectsFlow_Bot текст задачи [@ответственный]` показывает живой
// список проектов. Выбор отправляет канонический `+<Проект> текст @ответственный` в чат, который
// затем проходит через тот же конструктор (startFromMessage) — без дублирования логики.
export async function handleInlineQuery(c: ComposerCtx, inlineQueryId: string, tgUserId: number, query: string): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    // Не привязан → кнопка «открыть бота» ведёт на /start.
    await c.deps.client.answerInlineQuery({
      inlineQueryId,
      results: [],
      cacheTime: 0,
      isPersonal: true,
      switchPmText: 'Привязать аккаунт',
      switchPmParameter: 'link',
    });
    return;
  }

  const parsed = parseComposerMessage(query);
  const taskText = parsed.taskText.trim();
  const assigneeSuffix = parsed.assigneeQuery ? ` @${parsed.assigneeQuery}` : '';
  const results: InlineQueryResultArticle[] = [];

  if (taskText.length === 0) {
    await c.deps.client.answerInlineQuery({
      inlineQueryId,
      results: [
        {
          type: 'article',
          id: 'hint',
          title: 'Напиши текст задачи…',
          description: 'Например: обнови билд @Коллега',
          input_message_content: { message_text: '/help' },
        },
      ],
      cacheTime: 0,
      isPersonal: true,
    });
    return;
  }

  // Вариант «Во Входящие».
  results.push({
    type: 'article',
    id: 'inbox',
    title: '📥 Во «Входящие»',
    description: taskText,
    input_message_content: { message_text: `${taskText}${assigneeSuffix}` },
  });

  // По проекту на вариант (cap 8 — лимит inline-результатов держим скромным).
  const projects = (await c.deps.members.listProjectsForUser(userId)).filter((p) => !p.isInbox);
  for (const p of projects.slice(0, 8)) {
    results.push({
      type: 'article',
      id: `p:${p.id}`,
      title: `📁 ${p.name}`,
      description: taskText,
      input_message_content: { message_text: `+${p.name} ${taskText}${assigneeSuffix}` },
    });
  }

  await c.deps.client.answerInlineQuery({
    inlineQueryId,
    results,
    cacheTime: 0,
    isPersonal: true,
  });
}

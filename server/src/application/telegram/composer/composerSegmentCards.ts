import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { coAssigneeNames, coAssigneesOf } from './coAssignees.js';
import { type KanbanBoardSettings, resolveColumnLabel } from '../../../domain/kanban/KanbanSettings.js';
import { markdownToTelegramHtml } from '../telegramMarkdown.js';
import { navRow, nextCard, pageButtons, renderConfirm } from './composerCards.js';
import { ATTACHMENT_TASK_PAGE_SIZE, DEFAULT_COLUMN, EDIT_BTNS_PER_ROW } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { resolveAppendTarget } from './composerOrigins.js';
import { assigneeLabelOf, columnLabelFor, columnOptions, kanbanSettingsOf, projNameOf, spaceNames, taskUrl } from './composerTaskInfo.js';
import { escapeHtml, excerpt, mdToPlain, projectButtonText } from './composerText.js';
import { type Card } from './composerTypes.js';
import { autoCreateFooter, workspaceLinesFor, workspaceRows, workspaceView } from './composerWorkspace.js';

// Карточка черновика верхнего уровня: AI-сегменты или ручной флоу.
export async function mainCard(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const idx = draft.segments?.findIndex((segment) => segment.included && segment.projectChoices !== undefined) ?? -1;
  if (idx >= 0) {
    const offered = { ...draft.offered, projects: draft.segments![idx]!.projectChoices };
    const updated = await c.deps.drafts.patch(draft.id, { offered });
    return renderAiProjectPicker(c, updated ?? { ...draft, offered }, idx, 0);
  }
  return draft.segments ? renderSegmentsCard(c, draft) : nextCard(c, draft);
}

// Главная карточка после перефраза: 1 сегмент → одиночная, N → сводная.
export async function renderSegmentsCard(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const segs = draft.segments ?? [];
  if (segs.length <= 1) return renderSingleSegment(c, draft);
  return renderMultiSegment(c, draft);
}

export async function renderSingleSegment(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const seg = draft.segments?.[0];
  if (!seg) return renderConfirm(c, draft); // защитный фолбэк
  const view = await workspaceView(c, draft);
  const projName = await projNameOf(c, seg.projectId, await spaceNames(c, draft.creatorUserId));
  const assignee = await assigneeLabelOf(c, seg, draft.creatorUserId);
  const columnName = await columnLabelFor(c, seg.projectId, seg.targetStatus);
  // Сегмент-дополнение (B3): показываем это ДО подтверждения, чтобы юзер успел отменить,
  // если модель ошиблась и это на самом деле отдельная задача.
  const append = await resolveAppendTarget(c, seg);
  const lines = [
    append ? (seg.isDuplicate ? '➕ <b>Похоже на дубль. Дополнить описание задачи с датой и временем?</b>' : '➕ <b>Дополню существующую задачу</b>') : '🆕 <b>Новая задача</b>',
    `📁 Проект: <b>${escapeHtml(projName)}</b>`,
    ...workspaceLinesFor(c, view),
  ];
  if (append) lines.push(`🎯 Задача: <a href="${taskUrl(c, append.projectId, append.taskId)}">${escapeHtml(excerpt(append.excerpt, 60))}</a>`);
  lines.push(`👤 Ответственный: <b>${escapeHtml(assignee)}</b>`);
  lines.push(`📊 Колонка: <b>${escapeHtml(columnName)}</b>`);
  if (seg.deadline) lines.push(`📅 Срок: <b>${escapeHtml(seg.deadline)}</b>`);
  if (seg.title.trim()) lines.push(`📝 <b>${mdToPlain(seg.title.trim())}</b>`);
  lines.push(markdownToTelegramHtml(excerpt(seg.isDuplicate && append
    ? seg.sourceExcerpt?.trim() || draft.taskText || seg.body
    : seg.body)));
  if (draft.attachments.length > 0) {
    lines.push(`📎 Вложения: <b>${draft.attachments.length}</b>`);
  }
  lines.push('', seg.isDuplicate && append
    ? '⏸ Дополнение описания — только после подтверждения.'
    : autoCreateFooter(c, view));
  return {
    text: lines.join('\n'),
    replyMarkup: {
      inline_keyboard: [
        ...(view.mode === 'pending' ? workspaceRows(c, draft, view) : []),
        [
          { text: seg.isDuplicate && append ? '✅ Дополнить описание' : '✅ Создать задачу', callback_data: `ac:${draft.id}` },
          { text: '✖️ Отменить', callback_data: `tx:${draft.id}` },
        ],
        [{ text: '✏️ Изменить', callback_data: `ae:${draft.id}:0` }],
        ...(view.mode === 'decided' ? workspaceRows(c, draft, view) : []),
      ],
    },
  };
}

export async function renderMultiSegment(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const segs = draft.segments ?? [];
  const includedCount = segs.filter((s) => s.included).length;
  const view = await workspaceView(c, draft);
  const spaces = await spaceNames(c, draft.creatorUserId);
  const lines = [`🆕 <b>Распознал задач: ${segs.length}</b>`, ''];
  const coAssignees = coAssigneesOf(segs);
  if (coAssignees.length >= 2) {
    lines.splice(1, 0, `👥 Совместная задача — копия каждому исполнителю: <b>${escapeHtml(coAssigneeNames(coAssignees))}</b>`);
  }
  // Кэш kanban-настроек в пределах ОДНОГО рендера (function-local, без гонок при
  // конкурентной обработке) — дедупит getKanbanSettings для сегментов одного проекта.
  const settingsCache = new Map<string, KanbanBoardSettings | null>();
  const settingsFor = async (pid: string | null): Promise<KanbanBoardSettings | null> => {
    if (!pid) return null;
    if (!settingsCache.has(pid)) settingsCache.set(pid, await kanbanSettingsOf(c, pid));
    return settingsCache.get(pid) ?? null;
  };
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (!seg) continue;
    const projName = await projNameOf(c, seg.projectId, spaces);
    const assignee = await assigneeLabelOf(c, seg, draft.creatorUserId);
    const colStatus = seg.targetStatus ?? DEFAULT_COLUMN;
    const columnName = resolveColumnLabel((await settingsFor(seg.projectId))?.[colStatus], colStatus);
    const meta = [`📁 ${escapeHtml(projName)}`, `📊 ${escapeHtml(columnName)}`];
    meta.push(`👤 ${escapeHtml(assignee)}`);
    meta.push(`📅 ${seg.deadline ? escapeHtml(seg.deadline) : '—'}`);
    const titleText = seg.title.trim() || excerpt(seg.body, 60);
    const strike = seg.included ? '' : ' <i>(исключена)</i>';
    // Сегмент-дополнение (B3) помечаем «➕», чтобы список честно показывал, что задача
    // не появится — текст уйдёт комментарием в уже существующую.
    const append = await resolveAppendTarget(c, seg);
    const marker = seg.included ? (append ? '➕ ' : '') : '🚫 ';
    lines.push(`${i + 1}. ${marker}<b>${mdToPlain(titleText)}</b>${strike}`);
    lines.push(`   ${meta.join(' · ')}`);
    if (append) lines.push(`   🎯 ${seg.isDuplicate ? 'дубль — дополню описание с датой и временем' : 'дополню'}: ${escapeHtml(excerpt(append.excerpt, 50))}`);
  }
  if (draft.attachments.length > 0) {
    lines.push('', ...attachmentAssignmentSummary(c, draft));
  }
  const workspaceLines = workspaceLinesFor(c, view, 'Задачи без проекта — в пространство');
  if (workspaceLines.length > 0) lines.push('', ...workspaceLines);
  const rows: { text: string; callback_data: string }[][] = [
    ...(view.mode === 'pending' ? workspaceRows(c, draft, view) : []),
    [
      { text: `✅ Подтвердить (${includedCount})`, callback_data: `ac:${draft.id}` },
      { text: '✖️ Отменить', callback_data: `tx:${draft.id}` },
    ],
  ];
  let row: { text: string; callback_data: string }[] = [];
  for (let i = 0; i < segs.length; i++) {
    row.push({ text: `✏️ ${i + 1}`, callback_data: `ae:${draft.id}:${i}` });
    if (row.length === EDIT_BTNS_PER_ROW) {
      rows.push(row);
      row = [];
    }
  }
  if (row.length > 0) rows.push(row);
  if (draft.attachments.length > 0 && segs.length > 1) {
    rows.push([
      {
        text: `📎 Распределить файлы (${draft.attachments.length})`,
        callback_data: `fs:${draft.id}:0:p0`,
      },
    ]);
  }
  if (view.mode === 'decided') rows.push(...workspaceRows(c, draft, view));
  lines.push('', segs.some((s) => s.included && s.isDuplicate && s.existingTaskId)
    ? '⏸ Дополнение описания — только после подтверждения.'
    : autoCreateFooter(c, view));
  return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
}

export function attachmentAssignmentSummary(c: ComposerCtx, draft: TelegramTaskDraft): string[] {
  const lines = [`📎 <b>Вложения: ${draft.attachments.length}</b>`];
  const visible = draft.attachments.slice(0, 8);
  for (let index = 0; index < visible.length; index++) {
    const attachment = visible[index];
    if (!attachment) continue;
    const targets = [...new Set(attachment.targetSegmentIndexes)]
      .filter((seg) => seg >= 0 && seg < (draft.segments?.length ?? 0))
      .sort((a, b) => a - b)
      .map((seg) => seg + 1);
    lines.push(
      `${index + 1}. ${escapeHtml(excerpt(attachment.filename, 42))} → ${
        targets.length > 0 ? `задачи ${targets.join(', ')}` : '<i>не прикреплять</i>'
      }`,
    );
  }
  if (draft.attachments.length > visible.length) {
    lines.push(`… и ещё ${draft.attachments.length - visible.length}`);
  }
  return lines;
}

export async function renderAttachmentPicker(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  requestedFile: number,
  requestedPage: number,
): Promise<Card> {
  const attachments = draft.attachments;
  const segments = draft.segments ?? [];
  if (attachments.length === 0 || segments.length <= 1) return renderSegmentsCard(c, draft);

  const file = Math.max(0, Math.min(requestedFile, attachments.length - 1));
  const attachment = attachments[file]!;
  const pages = Math.max(1, Math.ceil(segments.length / ATTACHMENT_TASK_PAGE_SIZE));
  const page = Math.max(0, Math.min(requestedPage, pages - 1));
  const start = page * ATTACHMENT_TASK_PAGE_SIZE;
  const end = Math.min(start + ATTACHMENT_TASK_PAGE_SIZE, segments.length);
  const selected = new Set(attachment.targetSegmentIndexes);
  const lines = [
    `📎 <b>Файл ${file + 1} из ${attachments.length}</b>`,
    escapeHtml(attachment.filename),
    '',
    'К каким задачам прикрепить? Можно выбрать несколько.',
  ];
  const rows: { text: string; callback_data: string }[][] = [];
  for (let seg = start; seg < end; seg++) {
    const item = segments[seg];
    if (!item) continue;
    const title = item.title.trim() || excerpt(item.body, 34);
    const state = selected.has(seg) ? '✅' : '⬜';
    const excluded = item.included ? '' : ' · исключена';
    rows.push([
      {
        text: `${state} ${seg + 1}. ${excerpt(mdToPlain(title), 34)}${excluded}`,
        callback_data: `fx:${draft.id}:${file}:${seg}:p${page}`,
      },
    ]);
  }
  if (pages > 1) {
    const nav: { text: string; callback_data: string }[] = [];
    if (page > 0) nav.push({ text: '◀ задачи', callback_data: `fs:${draft.id}:${file}:p${page - 1}` });
    nav.push({ text: `${page + 1}/${pages}`, callback_data: `fs:${draft.id}:${file}:p${page}` });
    if (page < pages - 1) {
      nav.push({ text: 'задачи ▶', callback_data: `fs:${draft.id}:${file}:p${page + 1}` });
    }
    rows.push(nav);
  }
  rows.push([
    { text: '🔗 Ко всем', callback_data: `fg:${draft.id}:${file}:a:p${page}` },
    { text: '🧹 Очистить', callback_data: `fg:${draft.id}:${file}:n:p${page}` },
  ]);
  const filesNav: { text: string; callback_data: string }[] = [];
  if (file > 0) filesNav.push({ text: '◀ файл', callback_data: `fs:${draft.id}:${file - 1}:p0` });
  filesNav.push({ text: `📎 ${file + 1}/${attachments.length}`, callback_data: `fs:${draft.id}:${file}:p${page}` });
  if (file < attachments.length - 1) {
    filesNav.push({ text: 'файл ▶', callback_data: `fs:${draft.id}:${file + 1}:p0` });
  }
  rows.push(filesNav);
  rows.push([{ text: '✅ Готово', callback_data: `fd:${draft.id}` }]);
  return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
}

// Под-карточка правки одного сегмента (проект / ответственный / срок / включение).
export async function renderSegmentEdit(c: ComposerCtx, draft: TelegramTaskDraft, idx: number): Promise<Card> {
  const segs = draft.segments ?? [];
  const seg = segs[idx];
  if (!seg) return renderSegmentsCard(c, draft);
  const multi = segs.length > 1;
  const projName = await projNameOf(c, seg.projectId, await spaceNames(c, draft.creatorUserId));
  const assignee = await assigneeLabelOf(c, seg, draft.creatorUserId);
  const columnName = await columnLabelFor(c, seg.projectId, seg.targetStatus);
  // Пространство важно только задаче без проекта: у проекта оно своё.
  const workspaceLines = seg.projectId ? [] : workspaceLinesFor(c, await workspaceView(c, draft));
  const lines = [
    `✏️ <b>Задача ${idx + 1}</b>`,
    `📁 Проект: <b>${escapeHtml(projName)}</b>`,
    ...workspaceLines,
    `📊 Колонка: <b>${escapeHtml(columnName)}</b>`,
    `👤 Ответственный: <b>${escapeHtml(assignee)}</b>`,
    `📅 Срок: <b>${seg.deadline ? escapeHtml(seg.deadline) : '—'}</b>`,
    '',
    `📝 ${markdownToTelegramHtml(excerpt(seg.body))}`,
  ];
  if (!seg.included) lines.push('\n🚫 <i>Исключена из создания</i>');
  const rows: { text: string; callback_data: string }[][] = [
    [
      { text: '📁 Проект', callback_data: `ap:${draft.id}:${idx}:?` },
      { text: '👤 Ответственный', callback_data: `ad:${draft.id}:${idx}:?` },
    ],
    [
      { text: '📊 Колонка', callback_data: `as:${draft.id}:${idx}:?` },
      // Формулировку AI угадывает не всегда, а поправить её было нечем: приходилось отменять
      // карточку и надиктовывать заново.
      { text: '📝 Текст', callback_data: `aw:${draft.id}:${idx}` },
    ],
    [
      { text: '📅 Сегодня', callback_data: `al:${draft.id}:${idx}:today` },
      { text: 'Завтра', callback_data: `al:${draft.id}:${idx}:tom` },
      { text: 'Без срока', callback_data: `al:${draft.id}:${idx}:none` },
    ],
  ];
  if (multi) {
    rows.push([
      {
        text: seg.included ? '🗑 Исключить' : '↩️ Вернуть',
        callback_data: `at:${draft.id}:${idx}`,
      },
    ]);
  }
  rows.push([{ text: '⬅️ Назад', callback_data: `ab:${draft.id}` }]);
  return { text: lines.join('\n'), replyMarkup: { inline_keyboard: rows } };
}

export function renderAiProjectPicker(c: ComposerCtx, draft: TelegramTaskDraft, idx: number, page: number): Card {
  const all = draft.offered?.projects ?? [];
  const rows = pageButtons(c, all.length, page, (absIdx) => ({
    text: all[absIdx] ? projectButtonText(all[absIdx]) : '?',
    callback_data: `ap:${draft.id}:${idx}:${absIdx}`,
  }));
  rows.push(...navRow(c, all.length, page, (p) => `ap:${draft.id}:${idx}:p${p}`));
  rows.push([
    { text: '📥 Во «Входящие»', callback_data: `ap:${draft.id}:${idx}:i` },
    { text: '⬅️ Назад', callback_data: `ae:${draft.id}:${idx}` },
  ]);
  const ambiguous = draft.segments?.[idx]?.projectChoices !== undefined;
  return { text: ambiguous
    ? `📁 <b>Выбери проект для задачи ${idx + 1}</b>\nОдноимённые проекты есть в разных пространствах. Пространство подписано на кнопке.\n\n${escapeHtml(excerpt(draft.segments![idx]!.title, 180))}\n\n⏸ До выбора задачу не создам.`
    : `📁 Проект для задачи ${idx + 1}?`, replyMarkup: { inline_keyboard: rows } };
}

export function renderAiMemberPicker(c: ComposerCtx, draft: TelegramTaskDraft, idx: number, page: number): Card {
  const all = draft.offered?.members ?? [];
  const rows = pageButtons(c, all.length, page, (absIdx) => ({
    text: all[absIdx]?.displayName.slice(0, 40) ?? '?',
    callback_data: `ad:${draft.id}:${idx}:${absIdx}`,
  }));
  rows.push(...navRow(c, all.length, page, (p) => `ad:${draft.id}:${idx}:p${p}`));
  rows.push([
    { text: '👤 Назначить меня', callback_data: `ad:${draft.id}:${idx}:n` },
    { text: '⬅️ Назад', callback_data: `ae:${draft.id}:${idx}` },
  ]);
  return { text: `👤 Кто ответственный за задачу ${idx + 1}?`, replyMarkup: { inline_keyboard: rows } };
}

// Пикер колонки для AI-сегмента: список колонок по НАЗВАНИЯМ проекта этого сегмента.
export async function renderAiStatusPicker(c: ComposerCtx, draft: TelegramTaskDraft, idx: number): Promise<Card> {
  const seg = draft.segments?.[idx];
  const settings = await kanbanSettingsOf(c, seg?.projectId ?? null);
  const rows = columnOptions(c, settings).map((o) => [
    { text: o.label.slice(0, 40), callback_data: `as:${draft.id}:${idx}:${o.code}` },
  ]);
  rows.push([{ text: '⬅️ Назад', callback_data: `ae:${draft.id}:${idx}` }]);
  return { text: `📊 В какую колонку задачу ${idx + 1}?`, replyMarkup: { inline_keyboard: rows } };
}

// Пикер колонки для ручного флоу: список колонок по названиям проекта черновика.
export async function renderManStatusPicker(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const settings = await kanbanSettingsOf(c, draft.projectId);
  const rows = columnOptions(c, settings).map((o) => [
    { text: o.label.slice(0, 40), callback_data: `ts:${draft.id}:${o.code}` },
  ]);
  rows.push([{ text: '⬅️ Назад', callback_data: `ts:${draft.id}:x` }]);
  return { text: '📊 В какую колонку?', replyMarkup: { inline_keyboard: rows } };
}

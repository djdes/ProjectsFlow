import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { markdownToTelegramHtml } from '../telegramMarkdown.js';
import { PAGE_SIZE } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { columnLabelFor, projNameOf, spaceNames } from './composerTaskInfo.js';
import { escapeHtml, excerpt, projectButtonText } from './composerText.js';
import { type Card } from './composerTypes.js';
import { autoCreateFooter, workspaceLinesFor, workspaceRows, workspaceView } from './composerWorkspace.js';

// --- Рендеринг карточек ---
export async function nextCard(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  if (draft.offered?.projects?.length) return renderProjectPicker(c, draft, 0);
  if (draft.offered?.members?.length) return renderMemberPicker(c, draft, 0);
  return renderConfirm(c, draft);
}

export function renderProjectPicker(c: ComposerCtx, draft: TelegramTaskDraft, page: number): Card {
  const all = draft.offered?.projects ?? [];
  const rows = pageButtons(c, all.length, page, (absIdx) => ({
    text: all[absIdx] ? projectButtonText(all[absIdx]) : '?',
    callback_data: `tp:${draft.id}:${absIdx}`,
  }));
  rows.push(...navRow(c, all.length, page, (p) => `tp:${draft.id}:p${p}`));
  rows.push([
    { text: '📥 Во «Входящие»', callback_data: `tp:${draft.id}:i` },
    { text: '✖️ Отмена', callback_data: `tx:${draft.id}` },
  ]);
  const hint = all.length === 0 ? '\nНе нашёл проект по запросу — выбери из списка.' : '';
  return {
    text: `🆕 <b>Новая задача</b>\n📝 ${markdownToTelegramHtml(excerpt(draft.taskText ?? ''))}\n\n📁 В какой проект?${hint}\n\n⏱ Без ответа создам автоматически через 10 минут.`,
    replyMarkup: { inline_keyboard: rows },
  };
}

export function renderMemberPicker(c: ComposerCtx, draft: TelegramTaskDraft, page: number): Card {
  const all = draft.offered?.members ?? [];
  const rows = pageButtons(c, all.length, page, (absIdx) => ({
    text: all[absIdx]?.displayName.slice(0, 40) ?? '?',
    callback_data: `td:${draft.id}:${absIdx}`,
  }));
  rows.push(...navRow(c, all.length, page, (p) => `td:${draft.id}:p${p}`));
  rows.push([
    { text: '👤 Оставить за мной', callback_data: `td:${draft.id}:n` },
    { text: '✖️ Отмена', callback_data: `tx:${draft.id}` },
  ]);
  return {
    text: `🆕 <b>Новая задача</b>\n📝 ${markdownToTelegramHtml(excerpt(draft.taskText ?? ''))}\n\n👤 Кто ответственный?\n\n⏱ Без ответа создам автоматически через 10 минут.`,
    replyMarkup: { inline_keyboard: rows },
  };
}

export async function renderConfirm(c: ComposerCtx, draft: TelegramTaskDraft): Promise<Card> {
  const view = await workspaceView(c, draft);
  const projName = await projNameOf(c,
    draft.projectId,
    await spaceNames(c, draft.creatorUserId),
  );
  const assigneeName = draft.assigneeUserId
    ? ((await c.deps.users.getById(draft.assigneeUserId))?.displayName ?? null)
    : null;
  const columnName = await columnLabelFor(c, draft.projectId, draft.targetStatus);
  const lines = [
    '🆕 <b>Новая задача</b>',
    `📁 Проект: <b>${escapeHtml(projName)}</b>`,
    ...workspaceLinesFor(c, view),
    `📊 Колонка: <b>${escapeHtml(columnName)}</b>`,
  ];
  lines.push(`👤 Ответственный: <b>${escapeHtml(assigneeName ?? 'Вы')}</b>`);
  lines.push(`📝 ${markdownToTelegramHtml(excerpt(draft.taskText ?? ''))}`);
  if (draft.attachments.length > 0) {
    lines.push(`📎 Вложения: <b>${draft.attachments.length}</b>`);
  }
  lines.push('', autoCreateFooter(c, view));
  const createLabel = '✅ Создать';
  return {
    text: lines.join('\n'),
    replyMarkup: {
      inline_keyboard: [
        // Пока пространство не выбрано — варианты сверху: это первое, что нужно сделать.
        ...(view.mode === 'pending' ? workspaceRows(c, draft, view) : []),
        [
          { text: createLabel, callback_data: `tc:${draft.id}` },
          { text: '✖️ Отмена', callback_data: `tx:${draft.id}` },
        ],
        [
          { text: '📁 Сменить проект', callback_data: `tp:${draft.id}:?` },
          { text: '📊 Колонка', callback_data: `ts:${draft.id}:?` },
        ],
        ...(view.mode === 'decided' ? workspaceRows(c, draft, view) : []),
      ],
    },
  };
}

// Кнопки-варианты текущей страницы (по 2 в ряд).
export function pageButtons(
  c: ComposerCtx,
  total: number,
  page: number,
  make: (absIdx: number) => { text: string; callback_data: string },
): { text: string; callback_data: string }[][] {
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = start; i < end; i += 2) {
    const row = [make(i)];
    if (i + 1 < end) row.push(make(i + 1));
    rows.push(row);
  }
  return rows;
}

// Навигация ◀ ▶ если вариантов больше одной страницы.
export function navRow(
  c: ComposerCtx,
  total: number,
  page: number,
  makePage: (page: number) => string,
): { text: string; callback_data: string }[][] {
  const pages = Math.ceil(total / PAGE_SIZE);
  if (pages <= 1) return [];
  const row: { text: string; callback_data: string }[] = [];
  if (page > 0) row.push({ text: '◀', callback_data: makePage(page - 1) });
  row.push({ text: `${page + 1}/${pages}`, callback_data: makePage(page) });
  if (page < pages - 1) row.push({ text: '▶', callback_data: makePage(page + 1) });
  return [row];
}

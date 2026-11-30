import { type InlineKeyboardMarkup } from '../TelegramClient.js';
import { escapeHtml } from './composerText.js';

// Смешанная группа (db/193): кнопка выбора проекта задачи воркеру — wp:<draftId>:<projectId>.
export const MIXED_PROJECT_CALLBACK_PREFIX = 'wp:';

// Подтвердить/отменить задачу воркеру смешанной группы — wc:<draftId>:<y|n>.
export const MIXED_CONFIRM_CALLBACK_PREFIX = 'wc:';

// Исполнитель-человек для задачи из смешанной группы, когда у проекта нет воркера — wm:<draftId>:<userId>.
export const MIXED_ASSIGNEE_CALLBACK_PREFIX = 'wm:';

export function mixedWorkerConfirmText(projectName: string): string {
  return `🤖 Исполнитель не указан — задачу выполнит воркер в проекте <b>${escapeHtml(projectName)}</b>. ` +
    'Проект не тот — нажмите «Другой проект».\n' +
    'Подтвердить или отменить может только автор задачи. Отвечать на вопросы бота и комментировать задачу — тоже только автор.';
}

export function mixedConfirmKeyboard(draftId: string): InlineKeyboardMarkup {
  return { inline_keyboard: [[
    { text: '✅ Подтвердить', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draftId}:y` },
    { text: '✖️ Отменить', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draftId}:n` },
  ], [
    { text: '🔀 Другой проект', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draftId}:p` },
  ]] };
}

export function mixedProjectRows(draftId: string, projects: readonly { readonly id: string; readonly name: string }[]) {
  return projects.slice(0, 20).map((p) => [{
    text: p.name.slice(0, 60),
    callback_data: `${MIXED_PROJECT_CALLBACK_PREFIX}${draftId}:${p.id}`,
  }]);
}

export function mixedWorkerAcceptedText(projectName: string): string {
  return `✅ Подтверждено автором. 🤖 Передал воркеру: <b>${escapeHtml(projectName)}</b>. Сообщу результат здесь.`;
}

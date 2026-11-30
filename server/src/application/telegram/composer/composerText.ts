import { type TelegramReplyContext } from '../TelegramTaskDraftRepository.js';
import { WorkerDisabledError } from '../../../domain/workspace/errors.js';
import { type WorkspaceOption } from './resolveDraftWorkspace.js';
import { markdownToTelegramHtml } from '../telegramMarkdown.js';
import { InsufficientProjectRoleError, ProjectNotFoundError } from '../../../domain/project/errors.js';
import { AssigneeNotProjectMemberError, AssigneeNotSharedMemberError, TaskDescriptionEmptyError } from '../../../domain/task/errors.js';
import { EXCERPT_LIMIT } from './composerConstants.js';

export function escapeHtml(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
}

export function excerpt(text: string, limit = EXCERPT_LIMIT): string {
  const s = text.trim().replace(/\s+/g, ' ');
  return s.length <= limit ? s : s.slice(0, limit - 1).trimEnd() + '…';
}

// Кнопка пространства: иконка (или 🗂) и имя; текущее отмечено галочкой.
export function workspaceButtonText(workspace: WorkspaceOption, current: boolean): string {
  const icon = workspace.icon?.trim() || '🗂';
  return `${current ? '✓ ' : ''}${icon} ${excerpt(workspace.name, 30)}`;
}

// Подпись проекта в кнопке пикера: имя и, если пространств несколько, пространство — иначе
// одноимённые проекты разных пространств неотличимы. Укладываемся в ~40 символов.
export function projectButtonText(project: { readonly name: string; readonly space?: string | null }): string {
  if (!project.space) return project.name.slice(0, 40);
  return `${excerpt(project.name, 24)} · ${excerpt(project.space, 14)}`;
}

// Отказ CreateTask, который повтор не исправит, — причина для карточки. null — сбой временный
// (БД, сеть), черновик стоит повторить. Без этого различия черновик с битым id проекта трое
// суток раз в минуту падал на «Project not found».
export function permanentFailureReason(err: unknown): string | null {
  if (err instanceof WorkerDisabledError) return 'воркер выключен в настройках пространства';
  if (err instanceof ProjectNotFoundError) return 'проект не найден или нет доступа';
  if (err instanceof InsufficientProjectRoleError) return 'нет прав создавать задачи в проекте';
  if (err instanceof AssigneeNotProjectMemberError || err instanceof AssigneeNotSharedMemberError) {
    return 'ответственный не участник проекта';
  }
  if (err instanceof TaskDescriptionEmptyError) return 'пустой текст задачи';
  return null;
}

// Подпись markdown-ссылки: без переносов, без сырых маркеров и без [ ] — квадратная
// скобка в заголовке задачи разорвала бы ссылку при рендере комментария.
export function mdLinkLabel(label: string): string {
  const plain = mdToPlain(label).replace(/[[\]]/g, '');
  return excerpt(plain, 80) || 'задача';
}

// Markdown → чистый текст без сырых маркеров (**, `, _, ~): прогоняем через TG-конвертер и
// снимаем теги. Для вставки ВНУТРЬ <b>/<i> (заголовки), где вложенные теги сломали бы парсер.
export function mdToPlain(s: string): string {
  return markdownToTelegramHtml(s).replace(/<\/?[^>]+>/g, '');
}

// Почему ИИ не разобрал сообщение — одной строкой для карточки. Лимит подписки называем прямо:
// иначе черновик «без проекта и ответственного» выглядит как поломка бота.
export function aiFailureNotice(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/лимит подписки|usage limit/i.test(message)) {
    return '⚠️ ИИ-разбор сейчас недоступен: закончился лимит подписки ChatGPT. Собрал задачу без ИИ — проект и ответственного выберите кнопками.';
  }
  return '⚠️ ИИ не разобрал сообщение — собрал задачу как есть. Проект и ответственного выберите кнопками.';
}

// Сообщение, ответом на которое поставили задачу: отправитель и текст цитатой (markdown).
// Длинный алерт режем — в комментарии нужен контекст, а не весь лог.
export function replyContextBlock(reply: TelegramReplyContext | null | undefined): string {
  const text = reply?.text.trim() ?? '';
  if (!text) return '';
  const clipped = text.length > 3000 ? `${text.slice(0, 3000).trimEnd()}…` : text;
  const quote = clipped.split('\n').map((line) => `> ${line}`).join('\n');
  return `**В ответ на сообщение${reply?.from ? ` от ${reply.from}` : ''}:**\n\n${quote}`;
}

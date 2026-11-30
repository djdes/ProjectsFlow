// Сколько задач сводки предлагать кнопками, когда reply не указал задачу цитатой.
export const REPLY_COMMENT_PICKER_LIMIT = 8;

// Signed task attachment URLs stay valid long enough for Telegram to fetch and cache media.
export const TG_ATTACHMENT_URL_TTL_SECONDS = 14 * 24 * 60 * 60;

// Callback выбора пространства для черновика группы: wd:<chatId>:<workspaceId>.
export const DRAFT_WORKSPACE_CALLBACK_PREFIX = 'wd:';

export const BOT_IN_GROUP_STATUSES = new Set(['member', 'administrator', 'creator', 'restricted']);

export const BOT_GONE_STATUSES = new Set(['left', 'kicked']);

// Максимум кнопок проектов/задач в /tasks (без пагинации в v1 — остальное в вебе).
export const BROWSE_LIMIT = 12;

export type ProjectStatus = 'active' | 'paused' | 'archived';

export type FinanceVisibility = 'owner' | 'members';

// Где живёт База знаний проекта: нет / GitHub-репо / локально (в БД, без git).
export type KbKind = 'none' | 'github' | 'local';

export type PublicAppearance = {
  readonly accentColor: string;
  readonly showCover: boolean;
  readonly showIcon: boolean;
  readonly showDescription: boolean;
  readonly showTaskMeta: boolean;
};

export const DEFAULT_PUBLIC_APPEARANCE: PublicAppearance = {
  accentColor: '#2383e2',
  showCover: true,
  showIcon: true,
  showDescription: true,
  showTaskMeta: true,
};

export type Project = {
  readonly id: string;
  // Пространство, которому принадлежит проект. Нужен, чтобы читать настройки уровня
  // пространства (например приёмку задач руководителем, db/150).
  readonly workspaceId: string;
  readonly ownerId: string;
  readonly name: string;
  // Эмодзи-иконка (Notion-style). NULL = дефолтная папка в UI. См. db/071.
  readonly icon: string | null;
  readonly status: ProjectStatus;
  readonly gitRepoUrl: string | null;
  readonly kbRepoFullName: string | null;
  // Тип Базы знаний: none / github / local. Заменяет «kbRepoFullName !== null» как индикатор.
  readonly kbKind: KbKind;
  // Кто видит финансы проекта: 'owner' (по умолчанию) или 'members' (все участники).
  readonly financeVisibility: FinanceVisibility;
  // Ralph-диспетчер: какой member отвечает за автономное выполнение задач этого
  // проекта (через MCP /loop). NULL = ручной режим. Auto-NULL при revoke последнего
  // активного agent-токена этого юзера.
  readonly dispatcherUserId: string | null;
  // Мультизадачный воркер: true ⇒ диспетчер может выполнять до N задач этого проекта
  // параллельно (а не строго одну за раз). false (по умолчанию) = старое поведение.
  // Менять может любой участник проекта (viewer+). См. db/070.
  readonly multiTaskWorker: boolean;
  // True для phantom-проекта «Входящие». На юзера ровно один такой; создаётся лениво
  // через GetOrCreateInbox. Из обычных списков (sidebar, HomePage) клиент должен
  // отфильтровать inbox-проекты — у них отдельная вкладка.
  readonly isInbox: boolean;
  // Notion-style шапка (db/091): описание под названием + обложка. coverUrl —
  // `gradient:<id>` (градиент из палитры) ИЛИ URL картинки. coverPosition — % по вертикали.
  readonly description: string | null;
  readonly coverUrl: string | null;
  readonly coverPosition: number;
  // Выбор проекта из сообщения рабочей Telegram-группы (db/192): привычные названия
  // («конфиг», «планер») и короткое описание для ИИ-выбора. Необязательны в тестовых фабриках.
  readonly aliases?: readonly string[];
  readonly shortDescription?: string | null;
  // db/193: задачи воркеру из рабочих групп — полный прогон по умолчанию (иначе 'quick').
  readonly groupFullRunDefault?: boolean;
  // Публичная ссылка доски (db/096, Publish to web). publicSlug — случайный неугадываемый
  // slug (URL: /p/<slug>); NULL = проект не публиковали. isPublic — опубликовано ли сейчас
  // (гейтит анонимный доступ). publicIndexing — тоггл индексации поисковиками (default off).
  // published_at в domain НЕ читается (только БД-аналитика), поэтому поля здесь нет.
  readonly publicSlug: string | null;
  readonly isPublic: boolean;
  readonly publicIndexing: boolean;
  readonly publicAppearance: PublicAppearance;
  // GitHub-репо приложения проекта (self-serve воркер-раннер, db/097). "owner/repo" куда
  // воркер пишет код; NULL = ещё не создан (GitHub не привязан / не инициализировали).
  readonly appRepoFullName: string | null;
  // Постоянный слаг сайта-результата (db/100): адрес <site_slug>.projectsflow.ru. До деплоя
  // воркером отдаётся заглушка, после — статика. NULL у inbox-проекта (сайта нет).
  readonly siteSlug: string | null;
  readonly createdAt: Date;
  // Метка последнего обновления строки проекта (projects.updated_at). Опциональна для
  // обратной совместимости со старыми тестовыми фабриками.
  readonly updatedAt?: Date;
};

// Имя проекта для людей (уведомления, письма, Telegram): личные «Входящие» в пространствах
// хранятся под служебным именем `inbox:<id>`, которое человеку ничего не говорит.
export function projectDisplayName(project: Pick<Project, 'name' | 'isInbox'>): string {
  return project.isInbox ? 'Входящие' : project.name;
}

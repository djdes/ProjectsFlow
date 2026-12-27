import type { VisibleTaskLike } from './TaskVisibility.js';
import type { ProjectMembership, ProjectRole } from '../../domain/project/ProjectMembership.js';
import type { Project } from '../../domain/project/Project.js';
import type { User } from '../../domain/user/User.js';
import type { NotificationPrefs } from '../../domain/notifications/NotificationPrefs.js';

export type ProjectMemberWithUser = ProjectMembership & {
  readonly user: User;
  // Пер-участниковые настройки email-оповещений (NULL = дефолты). Нужны рассылке.
  readonly notificationPrefs: NotificationPrefs | null;
};

export type ProjectWithRole = Project & {
  readonly role: ProjectRole;
  // Read-model для sidebar: число участников (>1 ⇒ совместный проект) и общее число задач.
  readonly memberCount: number;
  readonly taskCount: number;
  // Персональный favorite-флаг (см. db/040). UI рисует секцию «Избранное» сверху сайдбара.
  readonly isFavorite: boolean;
  // Порядок внутри секции «Избранное» (имеет смысл только при isFavorite=true).
  readonly favoriteSortOrder: number;
  // Общий проект (db/182): его пространства, основное первым. Пусто — проект не общий.
  readonly sharedWorkspaces?: ReadonlyArray<{ readonly id: string; readonly name: string; readonly icon: string | null }>;
  // Гость общего проекта (db/182): доступ через подключённое пространство — только задачи.
  readonly guest?: boolean;
};

export type AddMemberInput = {
  readonly projectId: string;
  readonly userId: string;
  readonly role: ProjectRole;
};

export type AccessibleProjectSummary = {
  readonly id: string;
  readonly workspaceId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly isInbox: boolean;
  readonly role: ProjectRole;
};

export interface ProjectMemberRepository {
  /** Explicit workspace restriction, including when platform admin bypass is configured. */
  isProjectHidden?(projectId: string, userId: string): Promise<boolean>;
  // Видимость задач общих проектов (db/182): задачи, которые человек видит (в пространстве
  // текущего запроса или, без него, по объединению правил). Необязательно — без реализации
  // все задачи видны, как раньше.
  filterVisibleTasks?<T extends VisibleTaskLike>(userId: string, tasks: readonly T[]): Promise<T[]>;
  // Кому из списка показывать события и уведомления по задаче общего проекта.
  filterTaskAudience?(task: VisibleTaskLike, userIds: readonly string[]): Promise<string[]>;
  // Видит ли человек задачу вообще (прямая ссылка: объединение правил всех его пространств).
  canSeeTask?(userId: string, task: VisibleTaskLike): Promise<boolean>;
  // Главный метод доступа: «может ли userId смотреть/менять projectId, и с какой ролью».
  // Возвращает null если юзер не member — use-case обычно мапит в ProjectNotFoundError (404).
  findForProject(projectId: string, userId: string): Promise<ProjectMembership | null>;

  // Список members проекта c user-данными (имя, аватар, email). Нужен для UI «Команда».
  listByProject(projectId: string): Promise<ProjectMemberWithUser[]>;

  // Проекты в которых юзер состоит, с его ролью. БЕЗ скоупинга по пространству —
  // используется telegram/admin/notifications где нужны все проекты юзера.
  listProjectsForUser(userId: string): Promise<ProjectWithRole[]>;

  // Как listProjectsForUser, но только проекты заданного пространства. Используется
  // в ListProjects (сайдбар / GET /api/projects) для изоляции по активному пространству.
  listProjectsForUserInWorkspace(userId: string, workspaceId: string): Promise<ProjectWithRole[]>;

  // Lightweight access lookups without correlated member/task/favorite subqueries or sharingOf().
  listAccessibleProjectIds?(userId: string): Promise<string[]>;
  listAccessibleProjectIdsInWorkspace?(userId: string, workspaceId: string): Promise<string[]>;
  listAccessibleProjectsSummaryInWorkspace?(
    userId: string,
    workspaceId: string,
  ): Promise<AccessibleProjectSummary[]>;

  // Есть ли у userId общий (не-inbox) проект с ownerUserId. Считается через общие пространства.
  isMemberOfAnyProjectOwnedBy(userId: string, ownerUserId: string): Promise<boolean>;

  add(input: AddMemberInput): Promise<ProjectMembership>;

  // Персональная пересортировка проектов в сайдбаре userId. orderedIds задаёт желаемый
  // порядок; sort_order проставляется по индексу. id, по которым у юзера нет membership,
  // игнорируются (UPDATE по (projectId,userId) просто не затронет строк).
  reorderForUser(userId: string, orderedIds: readonly string[]): Promise<void>;

  // Ручной выбор пользователя «в избранное / убрать из избранного» для (projectId,userId).
  // Избранное вычисляется по назначенным задачам; выбор хранится поправкой поверх него
  // (db/172) и побеждает вычисленное значение в listProjectsForUser.
  setFavorite(projectId: string, userId: string, favorite: boolean): Promise<void>;

  // Пересортировка favorites юзера. Симметрично reorderForUser, но пишет
  // favorite_sort_order и только для строк, где is_favorite=true (остальные не затрагиваются).
  reorderFavoritesForUser(userId: string, orderedIds: readonly string[]): Promise<void>;

  // Пер-участниковые настройки email-оповещений (NULL = дефолты).
  getNotificationPrefs(projectId: string, userId: string): Promise<NotificationPrefs | null>;
  setNotificationPrefs(
    projectId: string,
    userId: string,
    prefs: NotificationPrefs,
  ): Promise<void>;

  // Дедуплицированный список user'ов, с которыми caller состоит в общих проектах.
  // Без caller'а самого. Используется для выбора ответственного во входящих.
  listSharedUsers(userId: string): Promise<SharedUser[]>;

  // Как listSharedUsers, но круг ограничен со-участниками одного конкретного пространства.
  // Нужен для изоляции «Входящих» по активному team-пространству (см. ListSharedMembers /
  // ListPersonalTasksOfColleagues).
  listSharedUsersInWorkspace(userId: string, workspaceId: string): Promise<SharedUser[]>;

  // Руководители (role='lead') пространства, которому принадлежит проект. Аудитория
  // командных уведомлений: они приходят руководителю в ЛИЧНЫЙ чат с ботом, поэтому
  // достаточно user-id. Пустой массив, если проекта нет или руководителей не назначили.
  listLeadUserIdsForProject(projectId: string): Promise<string[]>;

  // Руководители пространства проекта: lead И owner. Отличается от
  // listLeadUserIdsForProject, который возвращает только lead'ов: для уведомлений
  // владелец — тоже руководитель, и в пространстве без назначенных лидов иначе не
  // осталось бы ни одного адресата.
  // originWorkspaceId — пространство, где создали задачу (db/182): его руководители тоже
  // принимают задачу общего проекта.
  listApproverUserIdsForProject(projectId: string, originWorkspaceId?: string | null): Promise<string[]>;

  // Руководители пространства — для ежедневной личной сводки (адресаты рассылки).
  listLeadUserIds(workspaceId: string): Promise<string[]>;
}

export type SharedUser = {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly avatarUrl: string | null;
};

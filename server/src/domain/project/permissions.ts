// Единая permissions-матрица для multi-tenant проектов. Use-case'ы вместо разрозненных
// if'ов вызывают can(role, action). См. spec секцию 3.
//
// ВАЖНО: viewer тоже может оставлять комментарии (create_comment + own update/delete) —
// это «read-mostly» роль, но не «strictly read-only». Если понадобится «совсем тихий зритель»
// — введём отдельную роль 'guest' позже, не ломая текущее семантику.

import type { ProjectRole } from './ProjectMembership.js';

export type ProjectAction =
  | 'read_project'
  // Данные проекта целиком (финансы, база знаний, код и коммиты, сайт и бэкенд приложения,
  // настройки, аналитика, ИИ-чаты проекта). Для участников — как read_project; гость общего
  // проекта (db/182) их не читает: он видит задачи, а не проект.
  | 'read_project_data'
  | 'update_project'
  // Настройки проекта уровня владельца/руководителя (например, публичные формы обращений).
  | 'modify_project'
  | 'delete_project'
  | 'create_task'
  | 'update_task'
  | 'delete_task'
  | 'move_task'
  | 'create_comment'
  | 'update_own_comment'
  | 'delete_own_comment'
  | 'delete_any_comment'
  | 'link_commit'
  | 'assign_task'
  | 'manage_kb'
  // Чтение секретов/credential'ов проекта в plaintext (S2). Отдельно от read_project:
  // read-mostly viewer НЕ должен вытягивать пароли/API-ключи. Запись секретов —
  // manage_kb (editor); чтение теперь тоже editor+ (симметрия).
  | 'read_secret'
  | 'manage_attachments'
  | 'invite_member'
  | 'remove_member'
  | 'transfer_ownership'
  | 'delegate_task_to_agent'
  | 'cancel_agent_job'
  | 'manage_finance'
  | 'set_project_dispatcher'
  | 'set_multi_task_worker'
  | 'set_git_token_delegation'
  // Настройки публикации/деплоя автоматизации (git-автор, игнор CLAUDE.md, UltraCode-гейт,
  // метод/команда деплоя). Owner-only: deployCommand = произвольный shell на хосте диспетчера,
  // gitAuthorMode='owner' раскрывает email владельца в публичных коммитах. См. db/061.
  | 'set_publish_settings'
  // Публичная ссылка доски (Publish to web, db/096): опубликовать/снять/сменить indexing.
  // Owner-only — публикация раскрывает содержимое доски анонимам (как set_publish_settings).
  | 'manage_public_link'
  // Создание/привязка GitHub-репо приложения проекта (self-serve воркер-раннер, db/097).
  // Owner-only: репо создаётся под аккаунтом владельца его OAuth-токеном.
  | 'manage_app_repo'
  // file-sync: пуш/ack снепшотов и управление workspace со стороны клиента-владельца.
  | 'manage_file_sync'
  // Мониторинг серверов: просмотр метрик/логов/алертов (все участники) и управление
  // серверами (editor+). См. spec server-monitoring-design.md.
  | 'view_monitoring'
  | 'manage_monitoring'
  // Лимиты бюджета воркера и маршрутизация моделей проекта (db/202). Owner/lead.
  | 'manage_worker_budget';

const REQUIRED_ROLE: Record<ProjectAction, ProjectRole> = {
  read_project: 'viewer',
  read_project_data: 'viewer',
  update_project: 'editor',
  modify_project: 'owner',
  delete_project: 'owner',
  create_task: 'editor',
  update_task: 'editor',
  delete_task: 'editor',
  move_task: 'editor',
  create_comment: 'viewer',
  update_own_comment: 'viewer',
  delete_own_comment: 'viewer',
  delete_any_comment: 'editor',
  link_commit: 'editor',
  // Сменить единственного ответственного или забрать задачу себе может любой участник.
  // Это отдельно от delegate_task_to_agent (роутинг на Ralph) и move_task.
  assign_task: 'viewer',
  manage_kb: 'editor',
  read_secret: 'editor',
  manage_attachments: 'editor',
  // Приглашать новых участников может editor (и owner): помогает командам с горизонтальной
  // структурой расти, не дёргая владельца. Owner-only остаётся для remove_member и
  // transfer_ownership (структурные изменения команды).
  invite_member: 'editor',
  remove_member: 'owner',
  transfer_ownership: 'owner',
  delegate_task_to_agent: 'editor',
  cancel_agent_job: 'editor',
  // Финансы (зарплаты/расходы/доходы) меняет только владелец.
  manage_finance: 'owner',
  // Сменить Ralph-диспетчера — только владелец (S1). Диспетчер получает делегированный
  // GitHub-токен владельца (см. GetDelegatedGitToken), поэтому «кто диспетчер» решает
  // именно owner, а не любой участник. Раньше было 'viewer' → viewer мог назначить себя
  // и вытянуть чужой PAT. Admin-bypass через синтетическую owner-роль сохраняется.
  set_project_dispatcher: 'owner',
  // Включить/выключить «Мультизадачный воркер» (параллельное выполнение задач проекта).
  // Настройка автоматизации — editor+ (viewer как read-mostly её не меняет). Admin-bypass — в любом проекте.
  set_multi_task_worker: 'editor',
  // Включить/выключить делегацию GitHub-токена. Owner-only (доступ к личному OAuth).
  // Admin может через admin-bypass — НО granter остаётся = project.ownerId
  // (admin делегирует НЕ свой токен; см. SetGitTokenDelegation use-case).
  set_git_token_delegation: 'owner',
  // Публикация/деплой автоматизации — только владелец (RCE-поверхность deployCommand +
  // раскрытие email владельца). Editor может сохранять критерии/лимиты, но не эти поля.
  set_publish_settings: 'owner',
  // Публичная ссылка доски — только владелец (раскрытие содержимого анонимам). Admin-bypass
  // работает через синтетическую owner-роль (см. requireProjectAccess).
  manage_public_link: 'owner',
  // App-репо создаётся под аккаунтом владельца — только владелец.
  manage_app_repo: 'owner',
  // file-sync: клиент-владелец пушит снепшоты / делает ack (editor+). Байтовые операции
  // СО СТОРОНЫ ДИСПЕТЧЕРА гейтятся отдельно через requireDispatcherAccess (не ролью).
  manage_file_sync: 'editor',
  // Мониторинг: смотреть метрики/логи/алерты может любой участник проекта (read-mostly).
  // Управление серверами (добавить/изменить/удалить, on-demand сбор, agent-ingest) — editor+.
  view_monitoring: 'viewer',
  manage_monitoring: 'editor',
  // Лимиты бюджета воркера и маршрутизация моделей — владелец и руководитель (lead).
  manage_worker_budget: 'owner',
};

// 'lead' (руководитель) стоит на одном уровне с владельцем: по решению заказчика у него
// РОВНО права владельца. Разделение проходит не здесь, а в requireWorkspaceOwner —
// состав команды и роли участников меняет только владелец пространства.
const ROLE_LEVEL: Record<ProjectRole, number> = { viewer: 0, editor: 1, lead: 2, owner: 2 };

export function can(actorRole: ProjectRole, action: ProjectAction): boolean {
  return ROLE_LEVEL[actorRole] >= ROLE_LEVEL[REQUIRED_ROLE[action]];
}

// «Владельческие права» для мест, которые исторически сравнивали роль литералом
// (`role === 'owner'`). Руководитель обязан проходить эти проверки — иначе роль выдаёт
// owner-действия через can(), но спотыкается о случайные литералы (финансы, чат,
// join-requests). Там, где нужен ИМЕННО владелец пространства, литерал остаётся.
export function hasOwnerRights(role: ProjectRole): boolean {
  return role === 'owner' || role === 'lead';
}

// Гость общего проекта (db/182) — участник подключённого пространства, а не основного.
// Он ведёт задачи (создаёт, обсуждает, двигает, передаёт воркеру), но проект целиком
// остаётся за основным пространством: настройки, секреты, база знаний, публикация,
// диспетчер, мониторинг, состав участников. Роль гостя не выше editor (capGuestRole).
const GUEST_ACTIONS: ReadonlySet<ProjectAction> = new Set<ProjectAction>([
  'read_project',
  'create_task',
  'update_task',
  'delete_task',
  'move_task',
  'create_comment',
  'update_own_comment',
  'delete_own_comment',
  'delete_any_comment',
  'link_commit',
  'assign_task',
  'manage_attachments',
  'delegate_task_to_agent',
  'cancel_agent_job',
]);

export function capGuestRole(role: ProjectRole): ProjectRole {
  return role === 'viewer' ? 'viewer' : 'editor';
}

// Проверка действия по членству: роль + ограничения гостя общего проекта.
export function canMember(
  membership: { readonly role: ProjectRole; readonly guest?: boolean },
  action: ProjectAction,
): boolean {
  if (membership.guest && !GUEST_ACTIONS.has(action)) return false;
  return can(membership.role, action);
}

export function requiredRoleFor(action: ProjectAction): ProjectRole {
  return REQUIRED_ROLE[action];
}

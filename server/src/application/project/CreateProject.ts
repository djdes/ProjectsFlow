import type { Project } from '../../domain/project/Project.js';
import { ProjectNameEmptyError } from '../../domain/project/errors.js';
import { generatePublicSlug } from '../../domain/project/publicSlug.js';
import type { ProjectMemberRepository } from './ProjectMemberRepository.js';
import type { ProjectRepository } from './ProjectRepository.js';
import type { ActivityRecorder } from '../activity/ActivityRecorder.js';

export type CreateProjectCommand = {
  readonly ownerId: string;
  readonly name: string;
};

type Deps = {
  readonly repo: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly idGen: () => string;
  // Активное пространство владельца — новый проект создаётся в нём. Бросает если нет пространства.
  readonly resolveWorkspaceId: (ownerId: string) => Promise<string>;
  // Лента действий (best-effort). Опционально.
  readonly activityRecorder?: ActivityRecorder;
  // Опциональная политика «авто-дефолт Ralph-диспетчера на новый проект».
  // Возвращает userId дежурного admin'а (с активным токеном) либо null —
  // тогда проект остаётся без диспетчера (ручной режим). Дежурного получают только проекты
  // доверенных создателей (см. platformDispatcherTrust). Best-effort: если резолвер бросит
  // ошибку — НЕ роняем создание проекта, просто пропускаем.
  readonly resolveDefaultDispatcher?: (creatorUserId: string) => Promise<string | null>;
  // Гарантировать строку настроек автоматизации новому проекту (дефолты ВКЛ, db/101) — чтобы
  // планировщики (commit-sync/EOD/daily-plan) видели его. Best-effort, опционально.
  readonly ensureAutomationRow?: (projectId: string) => Promise<void>;
};

export class CreateProject {
  constructor(private readonly deps: Deps) {}

  async execute(cmd: CreateProjectCommand): Promise<Project> {
    const name = cmd.name.trim();
    if (name.length === 0) throw new ProjectNameEmptyError();
    // АТОМАРНО: project + owner-membership в одной TX (см. createWithOwnerMembership).
    // Раньше create() и members.add() шли последовательно — если member.add падал,
    // проект оставался orphan'ом без доступа никому, включая создателя.
    const workspaceId = await this.deps.resolveWorkspaceId(cmd.ownerId);
    // Слаг сайта-результата (db/100): постоянный адрес <site_slug>.projectsflow.ru. Генерим
    // уникальный (проверка + retry; коллизия ~недостижима, но не роняем create лишний раз).
    const siteSlug = await this.pickFreshSiteSlug();
    const project = await this.deps.repo.createWithOwnerMembership({
      id: this.deps.idGen(),
      ownerId: cmd.ownerId,
      name,
      workspaceId,
      siteSlug,
    });

    // Лента действий (best-effort). workspaceId уже известен — без лишнего lookup.
    void this.deps.activityRecorder?.record({
      projectId: project.id,
      actorUserId: cmd.ownerId,
      kind: 'project_created',
      payload: { projectName: name },
      workspaceId,
    });

    // Дефолт-строка автоматизации (db/101: автоматизации ВКЛ). Best-effort — не роняем create.
    if (this.deps.ensureAutomationRow) {
      try {
        await this.deps.ensureAutomationRow(project.id);
      } catch (e) {
        console.warn('[CreateProject] ensureAutomationRow failed:', e);
      }
    }

    // Auto-default Ralph-диспетчера на дежурного admin'а (с активным agent-токеном).
    // Best-effort: ошибка резолвера или update'а НЕ роняет создание проекта — проект уже
    // существует, юзер ждёт 201. Inbox сюда не попадает: он создаётся отдельно через
    // GetOrCreateInbox.repo.create() в обход этого use-case'а.
    if (this.deps.resolveDefaultDispatcher) {
      try {
        const dispatcherUserId = await this.deps.resolveDefaultDispatcher(cmd.ownerId);
        if (dispatcherUserId) {
          const updated = await this.deps.repo.update(project.id, { dispatcherUserId });
          if (updated) return updated;
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[CreateProject] failed to set default dispatcher:', e);
      }
    }

    return project;
  }

  // Уникальный слаг сайта (retry на коллизию UNIQUE, как pickFreshSlug деплоя). 5 попыток —
  // с запасом (>50 бит энтропии на slug); дальше берём последний (UNIQUE всё равно защитит).
  private async pickFreshSiteSlug(): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const slug = generatePublicSlug();
      if (!(await this.deps.repo.findBySiteSlug(slug))) return slug;
    }
    return generatePublicSlug();
  }
}

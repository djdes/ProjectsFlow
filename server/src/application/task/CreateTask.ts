import {
  AssigneeNotProjectMemberError,
  AssigneeNotSharedMemberError,
  TaskDescriptionEmptyError,
} from '../../domain/task/errors.js';
import type { RalphMode, RunMode, Task, TaskPriority, TaskStatus, TaskType } from '../../domain/task/Task.js';
import type { TaskRecurrence } from '../../domain/task/TaskRecurrence.js';
import { taskExcerpt } from '../../domain/task/taskExcerpt.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { TaskApprovalService } from './TaskApprovalService.js';
import type { WorkerPolicy } from '../workspace/WorkerPolicy.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { TaskRepository } from './TaskRepository.js';
import type { ActivityRecorder } from '../activity/ActivityRecorder.js';
import type { Project } from '../../domain/project/Project.js';
import { moscowDateOnly } from '../../domain/time/moscowDate.js';

type Deps = {
  readonly projects: ProjectRepository;
  // Приёмка задач руководителем (db/150): создание сразу в 'done' тоже проходит гейт.
  readonly approval: TaskApprovalService;
  readonly members: ProjectMemberRepository;
  // Воркер пространства (db/152). Опционален: старые сборки/тесты работают как раньше.
  readonly workerPolicy?: WorkerPolicy;
  readonly tasks: TaskRepository;
  readonly idGen: () => string;
  // Base URL для ссылки на задачу в уведомлении.
  // Лента действий (best-effort). Опционально — старые caller'ы/тесты не ломаются.
  readonly activityRecorder?: ActivityRecorder;
  // Источник времени для дефолтного срока «сегодня». Опционален, чтобы не переписывать
  // 4 места сборки в index.ts; тесты инжектят фиксированные часы вместо глобального Date.
  readonly now?: () => Date;
  // Пространство создания задачи общего проекта (db/182). null — основное пространство.
  readonly resolveOrigin?: (input: {
    readonly projectId: string;
    readonly homeWorkspaceId: string;
    readonly userId: string;
    readonly requested: string | null | undefined;
  }) => Promise<string | null>;
};

export type CreateTaskCommand = {
  readonly projectId: string;
  readonly ownerUserId: string;
  readonly description: string;
  // Иконка задачи: эмодзи / lucide:Name[:color] / data-URL. null/undefined = без иконки. См. db/093.
  readonly icon?: string | null;
  // Обложка задачи: CSS-градиент/пресет или data-URL. null/undefined = без обложки. См. db/094.
  readonly cover?: string | null;
  // Вертикальное положение фокуса обложки (0..100). undefined = дефолт 50. См. db/094.
  readonly coverPosition?: number;
  // По умолчанию новая карточка добавляется в TODO наверх столбца.
  readonly status: TaskStatus;
  // Позиция: поставить сразу ПОСЛЕ этой задачи (для цепочки inline-создания). undefined = наверх колонки.
  readonly afterTaskId?: string | null;
  // Режим работы Ralph по задаче. Если не указан — БД проставит DEFAULT 'normal'.
  readonly ralphMode?: RalphMode;
  readonly runMode?: RunMode;
  // Единственный ответственный. Если не указан — actor (для attributeToOwner automation
  // это владелец проекта, чтобы системный админ не становился ответственным).
  readonly assigneeUserId?: string | null;
  // Срок выполнения. ISO 'YYYY-MM-DD'. null/undefined — без deadline.
  readonly deadline?: string | null;
  // Дата начала (диапазон startDate → deadline). null/undefined — событие одного дня.
  readonly startDate?: string | null;
  // Подзадача: id родителя (валидируется: родитель существует и в том же проекте).
  readonly parentTaskId?: string | null;
  // Релиз / спринт (db/204). null/undefined = без релиза.
  readonly milestoneId?: string | null;
  // Приоритет 1..4. null/undefined — без приоритета.
  readonly priority?: TaskPriority | null;
  // Тип задачи ('feature' | 'bug'). null/undefined — не определён.
  readonly taskType?: TaskType | null;
  // true — атрибутировать создателя (created_by) НЕ на actor'а (ownerUserId), а на владельца
  // проекта. Для автоматизации (агент создаёт задачу от имени диспетчера-админа): расход
  // воркера по такой задаче должен списываться на владельца проекта, а не на безлимитного
  // админа — иначе автоматизация = бесплатный расход подписки.
  readonly attributeToOwner?: boolean;
  // Opt-in: allow creating the task directly in ANOTHER user's inbox project. Needed for
  // delegation flows (Telegram composer) where the AI resolved an assignee but no project —
  // such a task must land in the assignee's inbox, not in the author's one. Narrowly gated
  // in resolveTargetProject(): inbox-only, assignee must be the inbox owner, and the actor
  // must already share a project with him. Everything else falls back to the normal
  // membership gate, so this never widens access to regular projects.
  readonly allowInboxDelegation?: boolean;
  // Opt-out от дефолтного срока «сегодня»: true — сохранить ПУСТОЙ срок как пустой.
  // Нужен копированию/импорту (ClonePublicBoard), где задача-источник осознанно без срока:
  // штамповать ей сегодняшнюю дату — исказить копируемую доску. Обычное создание
  // (UI, Telegram, MCP, автоматизация) флаг не ставит и получает «сегодня».
  readonly preserveEmptyDeadline?: boolean;
  // Пространство, в котором создают задачу общего проекта (db/182). undefined — решает
  // resolveOrigin (пространство запроса или единственное пространство автора в проекте).
  readonly originWorkspaceId?: string | null;
  // Правило повтора (db/185). null/undefined — задача не повторяется.
  readonly recurrence?: TaskRecurrence | null;
};

const POSITION_STEP = 1024;

export class CreateTask {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateTaskCommand): Promise<Task> {
    const description = input.description.trim();
    if (description.length === 0) throw new TaskDescriptionEmptyError();

    const project = await this.resolveTargetProject(input);
    // Создатель для метеринга: обычно actor; для автоматизации — владелец проекта.
    const createdBy = input.attributeToOwner ? project.ownerId : input.ownerUserId;
    const assigneeUserId = input.assigneeUserId ?? createdBy;
    await this.validateAssignee(project, assigneeUserId);

    // Правило «я ответственный ⇒ задача в моих личных» действует и при СОЗДАНИИ, не только
    // при смене ответственного (см. ChangeTaskAssignee). Создали личную задачу на коллегу —
    // она сразу ложится в ЕГО входящие. Иначе она оставалась бы в личных у автора: коллега
    // видел бы её в своих назначенных, а на собственной доске «Входящие» — нет, и человек,
    // который делегировал, тоже не находил бы её там, куда смотрит.
    // Нет inbox'а у коллеги (ни разу не открывал) — оставляем на месте: назначение важнее,
    // а создавать чужой проект здесь мы не вправе (тот же компромисс, что и при смене).
    let targetProject = project;
    if (project.isInbox && assigneeUserId !== project.ownerId) {
      const assigneeInbox = await this.deps.projects.findInboxByOwner(assigneeUserId, project.workspaceId);
      if (assigneeInbox) targetProject = assigneeInbox;
    }
    const targetProjectId = targetProject.id;

    // Приёмка (db/150): задачу можно создать сразу закрытой — так работает «Готово …» в
    // Telegram-композере (логирование уже сделанной работы). Это тоже закрытие работы, и
    // если приёмка включена, а создатель не руководитель — карточка встаёт на утверждение.
    // Общий проект (db/182): где создают задачу — от этого её видимость и правило приёмки.
    const originWorkspaceId =
      targetProject.isInbox || !this.deps.resolveOrigin
        ? null
        : await this.deps.resolveOrigin({
            projectId: targetProject.id,
            homeWorkspaceId: targetProject.workspaceId,
            userId: input.ownerUserId,
            requested: input.originWorkspaceId,
          });
    const approvedStatus = await this.deps.approval.resolveTargetStatus(
      targetProject,
      input.ownerUserId,
      input.status,
      originWorkspaceId,
    );
    // Воркер выключен в пространстве (db/152) — колонки «Воркер» нет, класть в неё нечего.
    // Здесь именно КОЭРСИМ в черновики, а не отвечаем ошибкой: 'todo' — это ДЕФОЛТ создания
    // задачи (см. POST /tasks), а не осознанный выбор автора. Ошибка на дефолт сломала бы
    // быстрое добавление, Telegram-композер и MCP там, где человек про воркера и не думал.
    const status =
      approvedStatus === 'todo' &&
      this.deps.workerPolicy &&
      !(await this.deps.workerPolicy.isEnabledForProject(targetProjectId))
        ? 'backlog'
        : approvedStatus;

    // Кладём в самый верх колонки: position = min - STEP. Это даёт «свежее наверху»
    // в обоих UI-режимах (kanban и list — оба сортируют по position по возрастанию).
    // Исключение: если задан afterTaskId — ставим сразу ПОСЛЕ якорной задачи (в той же
    // колонке проекта+статуса), чтобы сохранить порядок при цепочке inline-создания.
    let position: number;
    const anchor = input.afterTaskId ? await this.deps.tasks.getById(input.afterTaskId) : null;
    if (
      anchor &&
      anchor.projectId === targetProjectId &&
      anchor.status === status
    ) {
      position = anchor.position + 1;
    } else {
      const bounds = await this.deps.tasks.getPositionBounds(targetProjectId, status);
      position = bounds ? bounds.min - POSITION_STEP : POSITION_STEP;
    }

    // Подзадача: родитель должен существовать и быть в том же проекте (db/107).
    let parentTaskId: string | null = null;
    if (input.parentTaskId) {
      const parent = await this.deps.tasks.getById(input.parentTaskId);
      // Общий проект (db/182): подзадачу к скрытой правилами задаче не привязываем.
      const parentVisible =
        parent && this.deps.members.canSeeTask ? await this.deps.members.canSeeTask(input.ownerUserId, parent) : true;
      if (parent && parent.projectId === targetProjectId && parentVisible) parentTaskId = parent.id;
    }

    const task = await this.deps.tasks.create({
      id: this.deps.idGen(),
      projectId: targetProjectId,
      createdBy,
      actorUserId: input.ownerUserId,
      assigneeUserId,
      description,
      icon: input.icon ?? null,
      cover: input.cover ?? null,
      coverPosition: input.coverPosition ?? 50,
      status,
      position,
      ralphMode: input.ralphMode,
      runMode: input.runMode,
      deadline: this.resolveDeadline(input),
      startDate: input.startDate ?? null,
      parentTaskId,
      milestoneId: input.milestoneId ?? null,
      priority: input.priority ?? null,
      taskType: input.taskType ?? null,
      originWorkspaceId,
      recurrence: input.recurrence ?? null,
    });

    // Лента действий (best-effort, не блокирует создание).
    void this.deps.activityRecorder?.record({
      projectId: targetProjectId,
      actorUserId: input.ownerUserId,
      kind: 'task_created',
      payload: { taskId: task.id, taskExcerpt: taskExcerpt(description) },
    });
    return task;
  }

  // Новая задача без срока получает срок «сегодня» — единая точка для всех источников
  // создания (UI, Telegram-композер, MCP/агент, автоматизация), поэтому правило работает
  // «где угодно» без правок вызывающих мест.
  //
  // Почему пустое значение = «сегодня», а не «намеренно без срока»: на создании нечего
  // «снимать» — семантика «null = очистить срок» живёт только в PATCH/UpdateTask (см.
  // updateTaskSchema), который не тронут. К тому же create-роуты схлопывают отсутствующее
  // поле в null (`body.deadline ?? null`), а клиент шлёт null, когда дату просто не выбрали,
  // — различить «не указали» и «осознанно без срока» по null/undefined тут невозможно.
  // Поэтому осознанное «без срока» выражается явным флагом preserveEmptyDeadline.
  private resolveDeadline(input: CreateTaskCommand): string | null {
    if (input.deadline) return input.deadline;
    if (input.preserveEmptyDeadline) return null;
    return moscowDateOnly((this.deps.now ?? (() => new Date()))());
  }

  // Normal path: the usual membership gate. Delegation path (opt-in, see
  // `allowInboxDelegation`): the actor is NOT a member of the target project, and that is
  // fine ONLY when all of the following hold:
  //   1. the project is an inbox (never a regular project);
  //   2. the task is assigned to the inbox owner himself — the actor cannot drop work on a
  //      third party through someone else's inbox;
  //   3. the actor already shares at least one project with that inbox owner — the same
  //      relation `validateAssignee` requires for inbox assignees.
  // If any condition fails we fall through to requireProjectAccess, which throws the usual
  // ProjectNotFoundError/InsufficientProjectRoleError. This grants write-once, not read:
  // every later read/update of the task still goes through the normal access check.
  private async resolveTargetProject(input: CreateTaskCommand): Promise<Project> {
    if (input.allowInboxDelegation && input.assigneeUserId) {
      const candidate = await this.deps.projects.getById(input.projectId);
      if (
        candidate &&
        candidate.isInbox &&
        candidate.ownerId !== input.ownerUserId &&
        input.assigneeUserId === candidate.ownerId
      ) {
        const shared = await this.deps.members.listSharedUsersInWorkspace(input.ownerUserId, candidate.workspaceId);
        if (shared.some((u) => u.id === candidate.ownerId)) return candidate;
      }
    }
    const { project } = await requireProjectAccess(
      this.deps,
      input.projectId,
      input.ownerUserId,
      'create_task',
    );
    return project;
  }

  private async validateAssignee(project: Project, assigneeUserId: string): Promise<void> {
    if (project.isInbox) {
      if (assigneeUserId === project.ownerId) return;
      const shared = await this.deps.members.listSharedUsersInWorkspace(project.ownerId, project.workspaceId);
      if (!shared.some((u) => u.id === assigneeUserId)) {
        throw new AssigneeNotSharedMemberError();
      }
      return;
    }
    // Создавать задачу по-прежнему может editor+, но ответственным может стать любой
    // участник проекта, включая viewer.
    const membership = await this.deps.members.findForProject(project.id, assigneeUserId);
    if (!membership) throw new AssigneeNotProjectMemberError();
  }

}

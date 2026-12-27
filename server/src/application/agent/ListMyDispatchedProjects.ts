import type { Project } from '../../domain/project/Project.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { AiPromptJobRepository } from '../ai-prompt/AiPromptJobRepository.js';
import type { AutomationRepository } from '../automation/AutomationRepository.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly tasks: TaskRepository;
  readonly aiPromptJobs: AiPromptJobRepository;
  readonly automation: AutomationRepository;
};

export type DispatchedProject = {
  readonly project: Project;
  // Открытые задачи (todo + in_progress) — сколько работы у Ralph'а на этом проекте.
  readonly openTaskCount: number;
  // Queued AI-prompt-job'ы по этому проекту (новый тип short-lived job'ов от сайта).
  // См. spec 2026-05-28-ai-prompt-improvement-design.md.
  readonly pendingAiPromptJobCount: number;
  // Включена ли автоматизация (project_automation.enabled). Диспетчер по этому флагу
  // решает, опрашивать ли полный конфиг GET'ом /automation. См. план virtual-exploring-pascal.md.
  readonly automationEnabled: boolean;
};

// Главный тул для Ralph'а: какие проекты сейчас назначены ему как диспетчеру.
// Возвращает Project + счётчики работы (без самих задач — за ними агент идёт
// отдельно через pf_list_tasks / pf_list_pending_agent_jobs). Это позволяет
// агенту быстро пропустить «пустые» проекты в /loop без N лишних роунд-трипов.
export class ListMyDispatchedProjects {
  constructor(private readonly deps: Deps) {}

  async execute(currentUserId: string): Promise<DispatchedProject[]> {
    const projects = await this.deps.projects.listDispatchedByUser(currentUserId);
    if (projects.length === 0) return [];

    const projectIds = projects.map((p) => p.id);

    // Считаем AI-prompt-job'ы, автоматизацию и открытые задачи батчами (параллельно, без N+1).
    // Inbox-job'ы (projectId=null) не показываются в per-project счётчиках — Ralph поллит их
    // через pf_list_pending_ai_prompt_jobs.
    const [aiCountRows, automationEnabledList, openTaskCounts] = await Promise.all([
      this.deps.aiPromptJobs.countPendingByProjectForDispatcher(currentUserId),
      this.deps.automation.listEnabledProjectIds(),
      typeof this.deps.tasks.countOpenByProjectIds === 'function'
        ? this.deps.tasks.countOpenByProjectIds(projectIds)
        : this.countOpenByProjectIdsFallback(projectIds),
    ]);

    const aiCountByProject = new Map<string, number>();
    for (const row of aiCountRows) {
      if (row.projectId !== null) aiCountByProject.set(row.projectId, row.count);
    }
    const automationEnabledIds = new Set(automationEnabledList);

    return projects.map((project) => ({
      project,
      openTaskCount: openTaskCounts.get(project.id) ?? 0,
      pendingAiPromptJobCount: aiCountByProject.get(project.id) ?? 0,
      automationEnabled: automationEnabledIds.has(project.id),
    }));
  }

  // Fallback для тестовых fake-репозиториев, не реализующих countOpenByProjectIds.
  private async countOpenByProjectIdsFallback(
    projectIds: readonly string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    for (const projectId of projectIds) {
      const allTasks = await this.deps.tasks.listByProject(projectId);
      // «Открытые» = задачи, которые ждут работы или активно делаются:
      // todo / in_progress / awaiting_clarification. Backlog (триаж), done
      // (закрыта) и manual (отдельная ветка для человека) — исключены.
      const openTaskCount = allTasks.filter(
        (t) =>
          t.status === 'todo' ||
          t.status === 'in_progress' ||
          t.status === 'awaiting_clarification',
      ).length;
      counts.set(projectId, openTaskCount);
    }
    return counts;
  }
}

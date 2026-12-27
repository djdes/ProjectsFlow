import type { ProjectDependencies, TaskDependencies } from '@/domain/task/TaskDependency';

export interface TaskDependencyRepository {
  getForProject(projectId: string): Promise<ProjectDependencies>;
  getForTask(projectId: string, taskId: string): Promise<TaskDependencies>;
  add(projectId: string, taskId: string, dependsOnTaskId: string): Promise<TaskDependencies>;
  remove(projectId: string, taskId: string, dependsOnTaskId: string): Promise<TaskDependencies>;
  setAutoStart(
    projectId: string,
    taskId: string,
    enabled: boolean,
  ): Promise<{ readonly autoStartOnUnblock: boolean }>;
}

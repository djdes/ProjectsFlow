import {
  IdeaPlanEmptyNodesError,
  validateIdeaPlanGraph,
  type IdeaPlanNode,
} from '../../domain/ai-planner/IdeaPlan.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import { requireProjectAccess, type ProjectAccessDeps } from '../project/projectAccess.js';
import type { CreateTask } from '../task/CreateTask.js';

export type ApplyIdeaPlanInput = {
  readonly projectId: string;
  readonly userId: string;
  readonly summary?: string;
  readonly nodes: readonly IdeaPlanNode[];
  readonly autoStartRoots: boolean;
  readonly assigneeUserId?: string | null;
};

export type AppliedIdeaPlanTask = {
  readonly tempId: string;
  readonly taskId: string;
  readonly shortId: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly wave: number;
  readonly dependsOnTaskIds: readonly string[];
};

export type ApplyIdeaPlanResult = {
  readonly created: readonly AppliedIdeaPlanTask[];
  readonly idMap: Readonly<Record<string, string>>;
  readonly totalCreated: number;
  readonly startedRootsCount: number;
};

export type TaskDependencyRecorder = (input: {
  readonly projectId: string;
  readonly taskId: string;
  readonly dependsOnTaskIds: readonly string[];
}) => Promise<void>;

type Deps = ProjectAccessDeps & {
  readonly createTask: Pick<CreateTask, 'execute'>;
  readonly notifyTaskChanged?: (projectId: string, extraUserIds?: readonly string[]) => void;
  // Optional hook if a dedicated task_dependencies table is enabled in the deployment.
  readonly recordDependencies?: TaskDependencyRecorder;
};

export class ApplyIdeaPlan {
  constructor(private readonly deps: Deps) {}

  async execute(input: ApplyIdeaPlanInput): Promise<ApplyIdeaPlanResult> {
    if (input.nodes.length === 0) {
      throw new IdeaPlanEmptyNodesError();
    }

    await requireProjectAccess(this.deps, input.projectId, input.userId, 'create_task');

    const validated = validateIdeaPlanGraph(input.nodes);
    const createdByTempId = new Map<string, { readonly task: Task; readonly shortId: string; readonly title: string }>();
    const created: AppliedIdeaPlanTask[] = [];
    const idMap: Record<string, string> = {};
    let startedRootsCount = 0;

    for (const node of validated.ordered) {
      const tempId = node.tempId.trim();
      const wave = validated.waveByTempId[tempId] ?? 0;
      const upstream = node.dependsOnTempIds
        .map((depId) => createdByTempId.get(depId.trim()))
        .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
      const dependsOnTaskIds = upstream.map((entry) => entry.task.id);

      const isRoot = dependsOnTaskIds.length === 0;
      const requestedStatus: TaskStatus = isRoot && input.autoStartRoots ? 'todo' : 'backlog';

      const description = formatPlannedTaskDescription({
        node,
        wave,
        planSummary: input.summary,
        upstream,
      });

      const task = await this.deps.createTask.execute({
        projectId: input.projectId,
        ownerUserId: input.userId,
        description,
        status: requestedStatus,
        priority: node.priority,
        taskType: node.taskType,
        runMode: node.runMode,
        assigneeUserId: input.assigneeUserId ?? undefined,
      });

      const shortId = shortTaskId(task.id);
      createdByTempId.set(tempId, { task, shortId, title: node.title.trim() });
      idMap[tempId] = task.id;
      if (isRoot && task.status === 'todo') {
        startedRootsCount += 1;
      }

      if (dependsOnTaskIds.length > 0 && this.deps.recordDependencies) {
        try {
          await this.deps.recordDependencies({
            projectId: input.projectId,
            taskId: task.id,
            dependsOnTaskIds,
          });
        } catch {
          // Best-effort: dependency cross-references are already persisted in the task description.
        }
      }

      created.push({
        tempId,
        taskId: task.id,
        shortId,
        title: node.title.trim(),
        status: task.status,
        wave,
        dependsOnTaskIds,
      });
    }

    this.deps.notifyTaskChanged?.(input.projectId);

    return {
      created,
      idMap,
      totalCreated: created.length,
      startedRootsCount,
    };
  }
}

function shortTaskId(taskId: string): string {
  return taskId.replace(/-/g, '').slice(0, 8).toLowerCase();
}

function formatPlannedTaskDescription(args: {
  readonly node: IdeaPlanNode;
  readonly wave: number;
  readonly planSummary?: string;
  readonly upstream: ReadonlyArray<{ readonly task: Task; readonly shortId: string; readonly title: string }>;
}): string {
  const sections: string[] = [];
  const title = args.node.title.trim();
  const body = args.node.description.trim();
  sections.push(body ? `**${title}**\n\n${body}` : `**${title}**`);

  if (args.node.acceptanceCriteria.length > 0) {
    const criteriaLines = args.node.acceptanceCriteria
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => `- [ ] ${item}`);
    if (criteriaLines.length > 0) {
      sections.push(`### Критерии приёмки\n${criteriaLines.join('\n')}`);
    }
  }

  const metaLines: string[] = [];
  if (args.upstream.length > 0) {
    const refs = args.upstream
      .map((dep) => `\`[${dep.shortId}]\` ${dep.title} (\`${dep.task.id}\`)`)
      .join(', ');
    metaLines.push(`- Зависит от: ${refs}`);
  } else {
    metaLines.push(`- Волна ${args.wave + 1}: стартовая задача (без блокеров)`);
  }
  if (args.upstream.length > 0) {
    metaLines.push(`- Волна выполнения: ${args.wave + 1}`);
  }
  metaLines.push(
    `- Оценка: ~${Math.round(args.node.estimatedMinutes)} мин · ~$${args.node.estimatedCostUsd.toFixed(2)}`,
  );
  if (args.planSummary?.trim()) {
    metaLines.push(`- Контекст плана: ${args.planSummary.trim()}`);
  }

  sections.push(`### Зависимости и метаданные плана\n${metaLines.join('\n')}`);
  return sections.join('\n\n');
}

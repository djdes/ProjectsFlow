export type IdeaPlanTaskType = 'feature' | 'bug';
export type IdeaPlanPriority = 1 | 2 | 3 | 4;
export type IdeaPlanRunMode = 'quick' | 'full';

export type IdeaPlanNode = {
  readonly tempId: string;
  readonly title: string;
  readonly description: string;
  readonly acceptanceCriteria: readonly string[];
  readonly taskType: IdeaPlanTaskType;
  readonly priority: IdeaPlanPriority;
  readonly runMode: IdeaPlanRunMode;
  readonly dependsOnTempIds: readonly string[];
  readonly estimatedMinutes: number;
  readonly estimatedCostUsd: number;
};

export type IdeaPlanResult = {
  readonly summary: string;
  readonly nodes: readonly IdeaPlanNode[];
  readonly totalEstimatedCostUsd: number;
  readonly totalEstimatedMinutes: number;
  readonly repoContextUsed: boolean;
};

export type ValidatedIdeaPlanGraph = {
  /** Nodes ordered topologically (roots first, then dependents). */
  readonly ordered: readonly IdeaPlanNode[];
  /** Zero-based execution wave for each tempId (0 = root tasks without blockers). */
  readonly waveByTempId: Readonly<Record<string, number>>;
  /** Nodes grouped by execution wave (wave 0, wave 1, ...). */
  readonly waves: ReadonlyArray<readonly IdeaPlanNode[]>;
};

export type IdeaPlanGraphErrorCode =
  | 'empty_temp_id'
  | 'duplicate_temp_id'
  | 'self_dependency'
  | 'unknown_dependency'
  | 'cycle_detected';

export class IdeaPlanGraphError extends Error {
  constructor(
    public readonly code: IdeaPlanGraphErrorCode,
    message: string,
    public readonly nodeIds: readonly string[] = [],
  ) {
    super(message);
    this.name = 'IdeaPlanGraphError';
  }
}

export class IdeaPlanEmptyIdeaError extends Error {
  constructor(message = 'Опишите идею или продиктуйте её голосом') {
    super(message);
    this.name = 'IdeaPlanEmptyIdeaError';
  }
}

export class IdeaPlanEmptyNodesError extends Error {
  constructor(message = 'Выберите хотя бы одну задачу для создания') {
    super(message);
    this.name = 'IdeaPlanEmptyNodesError';
  }
}

export class IdeaPlanInvalidOutputError extends Error {
  constructor(message = 'AI вернул некорректный план задач — попробуйте ещё раз') {
    super(message);
    this.name = 'IdeaPlanInvalidOutputError';
  }
}

export function computeIdeaPlanTotals(nodes: readonly IdeaPlanNode[]): {
  readonly totalEstimatedMinutes: number;
  readonly totalEstimatedCostUsd: number;
} {
  let minutes = 0;
  let costCents = 0;
  for (const node of nodes) {
    if (Number.isFinite(node.estimatedMinutes) && node.estimatedMinutes > 0) {
      minutes += node.estimatedMinutes;
    }
    if (Number.isFinite(node.estimatedCostUsd) && node.estimatedCostUsd > 0) {
      costCents += Math.round(node.estimatedCostUsd * 100);
    }
  }
  return {
    totalEstimatedMinutes: Math.round(minutes),
    totalEstimatedCostUsd: Math.round(costCents) / 100,
  };
}

/**
 * Pure DAG validation & Kahn topological sort with wave/level assignment.
 * Rejects empty/duplicate tempIds, self-dependencies, unknown dependency refs, and cycles.
 */
export function validateIdeaPlanGraph(nodes: readonly IdeaPlanNode[]): ValidatedIdeaPlanGraph {
  const byId = new Map<string, IdeaPlanNode>();
  const indexById = new Map<string, number>();

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    const id = node.tempId.trim();
    if (!id) {
      throw new IdeaPlanGraphError('empty_temp_id', 'Каждый узел плана должен иметь непустой tempId');
    }
    if (byId.has(id)) {
      throw new IdeaPlanGraphError(
        'duplicate_temp_id',
        `Дублируется идентификатор задачи «${id}»`,
        [id],
      );
    }
    byId.set(id, node);
    indexById.set(id, i);
  }

  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const id of byId.keys()) {
    inDegree.set(id, 0);
    dependents.set(id, []);
  }

  for (const node of nodes) {
    const id = node.tempId.trim();
    const seenDeps = new Set<string>();
    for (const rawDep of node.dependsOnTempIds) {
      const depId = rawDep.trim();
      if (!depId) continue;
      if (depId === id) {
        throw new IdeaPlanGraphError(
          'self_dependency',
          `Задача «${id}» не может зависеть сама от себя`,
          [id],
        );
      }
      if (!byId.has(depId)) {
        throw new IdeaPlanGraphError(
          'unknown_dependency',
          `Задача «${id}» ссылается на несуществующую зависимость «${depId}»`,
          [id, depId],
        );
      }
      if (seenDeps.has(depId)) continue;
      seenDeps.add(depId);
      inDegree.set(id, (inDegree.get(id) ?? 0) + 1);
      dependents.get(depId)!.push(id);
    }
  }

  let currentWave: string[] = [];
  for (const node of nodes) {
    const id = node.tempId.trim();
    if ((inDegree.get(id) ?? 0) === 0) {
      currentWave.push(id);
    }
  }

  const ordered: IdeaPlanNode[] = [];
  const waves: IdeaPlanNode[][] = [];
  const waveByTempId: Record<string, number> = {};
  let waveIndex = 0;

  while (currentWave.length > 0) {
    // Preserve original relative order within each wave for deterministic output.
    currentWave.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));
    const waveNodes: IdeaPlanNode[] = [];
    const nextWaveSet = new Set<string>();

    for (const id of currentWave) {
      const node = byId.get(id)!;
      waveByTempId[id] = waveIndex;
      ordered.push(node);
      waveNodes.push(node);

      for (const childId of dependents.get(id) ?? []) {
        const nextDegree = (inDegree.get(childId) ?? 0) - 1;
        inDegree.set(childId, nextDegree);
        if (nextDegree === 0) {
          nextWaveSet.add(childId);
        }
      }
    }

    waves.push(waveNodes);
    currentWave = [...nextWaveSet];
    waveIndex += 1;
  }

  if (ordered.length !== nodes.length) {
    const cycleNodeIds = [...inDegree.entries()]
      .filter(([, degree]) => degree > 0)
      .map(([id]) => id);
    throw new IdeaPlanGraphError(
      'cycle_detected',
      `Обнаружен цикл зависимостей между задачами: ${cycleNodeIds.join(', ')}`,
      cycleNodeIds,
    );
  }

  return { ordered, waveByTempId, waves };
}

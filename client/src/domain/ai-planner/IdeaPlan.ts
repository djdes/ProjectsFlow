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

export type AppliedIdeaPlanTask = {
  readonly tempId: string;
  readonly taskId: string;
  readonly shortId: string;
  readonly title: string;
  readonly status: string;
  readonly wave: number;
  readonly dependsOnTaskIds: readonly string[];
};

export type ApplyIdeaPlanResult = {
  readonly created: readonly AppliedIdeaPlanTask[];
  readonly idMap: Readonly<Record<string, string>>;
  readonly totalCreated: number;
  readonly startedRootsCount: number;
};

export type IdeaPlanWave<T extends Pick<IdeaPlanNode, 'tempId' | 'dependsOnTempIds'> = IdeaPlanNode> = {
  readonly waveIndex: number;
  readonly nodes: readonly T[];
};

export function computeIdeaPlanTotals(
  nodes: ReadonlyArray<Pick<IdeaPlanNode, 'estimatedMinutes' | 'estimatedCostUsd'>>,
): { readonly totalEstimatedMinutes: number; readonly totalEstimatedCostUsd: number } {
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
 * Groups DAG nodes into execution waves (0 = roots, 1 = depends on wave 0, etc.).
 * Tolerates partial selections by ignoring dependencies whose tempId is not present in `nodes`.
 */
export function groupIdeaPlanIntoWaves<
  T extends Pick<IdeaPlanNode, 'tempId' | 'dependsOnTempIds'>,
>(nodes: readonly T[]): ReadonlyArray<IdeaPlanWave<T>> {
  if (nodes.length === 0) return [];
  const present = new Set(nodes.map((n) => n.tempId));
  const waveById = new Map<string, number>();
  const visiting = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.tempId, n]));

  const resolveWave = (id: string): number => {
    const cached = waveById.get(id);
    if (cached !== undefined) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const node = byId.get(id);
    let maxParent = -1;
    if (node) {
      for (const dep of node.dependsOnTempIds) {
        if (!present.has(dep) || dep === id) continue;
        const parentWave = resolveWave(dep);
        if (parentWave > maxParent) maxParent = parentWave;
      }
    }
    visiting.delete(id);
    const wave = maxParent + 1;
    waveById.set(id, wave);
    return wave;
  };

  const buckets = new Map<number, T[]>();
  for (const node of nodes) {
    const wave = resolveWave(node.tempId);
    const list = buckets.get(wave);
    if (list) list.push(node);
    else buckets.set(wave, [node]);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([waveIndex, waveNodes]) => ({ waveIndex, nodes: waveNodes }));
}

/**
 * Filters nodes to included IDs and prunes dependency edges referencing excluded nodes,
 * guaranteeing a valid acyclic subgraph for batch creation.
 */
export function pruneIdeaPlanSelection(
  nodes: readonly IdeaPlanNode[],
  includedIds: ReadonlySet<string>,
): IdeaPlanNode[] {
  return nodes
    .filter((node) => includedIds.has(node.tempId))
    .map((node) => ({
      ...node,
      dependsOnTempIds: node.dependsOnTempIds.filter((dep) => includedIds.has(dep)),
    }));
}

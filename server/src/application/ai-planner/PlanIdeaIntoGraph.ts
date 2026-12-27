import {
  IdeaPlanEmptyIdeaError,
  IdeaPlanInvalidOutputError,
  computeIdeaPlanTotals,
  validateIdeaPlanGraph,
  type IdeaPlanNode,
  type IdeaPlanPriority,
  type IdeaPlanResult,
  type IdeaPlanRunMode,
  type IdeaPlanTaskType,
} from '../../domain/ai-planner/IdeaPlan.js';
import type { Project } from '../../domain/project/Project.js';
import type { ManageProjectRepositoryCode, ProjectRepoTreeEntry } from '../github/ManageProjectRepositoryCode.js';
import type { GetKbDocument } from '../kb/GetKbDocument.js';
import type { ListKbDocuments } from '../kb/ListKbDocuments.js';
import { prepareKbContext } from '../ai-prompt/prepareKbContext.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import type { LlmJsonSchema } from '../llm/LlmTransport.js';
import { requireProjectAccess, type ProjectAccessDeps } from '../project/projectAccess.js';

const PLANNER_TIMEOUT_MS = 75_000;
const MAX_TREE_ENTRIES = 120;
const MAX_MANIFEST_FILES = 5;
const MAX_MANIFEST_CHARS = 2_400;
const MAX_TOTAL_REPO_CHARS = 12_000;
const MIN_TASKS = 3;
const MAX_TASKS = 12;
const DEFAULT_MAX_TASKS = 8;

const IGNORED_PATH_PREFIXES = [
  'node_modules/',
  'dist/',
  'build/',
  '.git/',
  '.next/',
  '.nuxt/',
  'coverage/',
  'vendor/',
  'target/',
  '__pycache__/',
  '.venv/',
];

const KEY_MANIFEST_CANDIDATES = [
  'CLAUDE.md',
  'AGENTS.md',
  'README.md',
  'package.json',
  'client/package.json',
  'server/package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'composer.json',
  'docker-compose.yml',
  'tsconfig.json',
];

export const IDEA_PLAN_JSON_SCHEMA: LlmJsonSchema = {
  name: 'idea_dag_plan',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'nodes'],
    properties: {
      summary: { type: 'string' },
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'tempId',
            'title',
            'description',
            'acceptanceCriteria',
            'taskType',
            'priority',
            'runMode',
            'dependsOnTempIds',
            'estimatedMinutes',
            'estimatedCostUsd',
          ],
          properties: {
            tempId: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            acceptanceCriteria: {
              type: 'array',
              items: { type: 'string' },
            },
            taskType: { type: 'string', enum: ['feature', 'bug'] },
            priority: { type: 'integer', enum: [1, 2, 3, 4] },
            runMode: { type: 'string', enum: ['quick', 'full'] },
            dependsOnTempIds: {
              type: 'array',
              items: { type: 'string' },
            },
            estimatedMinutes: { type: 'number' },
            estimatedCostUsd: { type: 'number' },
          },
        },
      },
    },
  },
};

const SYSTEM_INSTRUCTIONS = [
  'Ты — ведущий технический архитектор и планировщик в платформе ProjectsFlow.',
  'Твоя задача — декомпозировать идею пользователя в ацикличный граф (DAG) из 3–12 конкретных, исполнимых инженерных задач на русском языке.',
  '',
  'Правила декомпозиции:',
  '1. Опирайся на реальную структуру репозитория и базу знаний проекта, если они переданы: ссылайся на существующие директории, слои и соглашения.',
  '2. Каждая задача должна быть самодостаточной для разработчика или AI-воркера: краткий понятный title, конкретный description и 2–5 проверяемых acceptanceCriteria.',
  '3. Используй стабильные tempId вида "t1", "t2", ... и указывай только реальные зависимости в dependsOnTempIds.',
  '4. Граф обязан быть строго ацикличным (DAG). Выделяй параллельные ветки там, где задачи не блокируют друг друга (волна 1 = стартовые задачи без зависимостей).',
  '5. Приоритет: 1 = срочно/критический путь, 2 = высокий, 3 = средний, 4 = низкий.',
  '6. runMode: "quick" для локальных/простых изменений, "full" для архитектурных, кросс-слойных или рискованных задач.',
  '7. Реалистичные оценки: estimatedMinutes (15..240 мин на задачу) и estimatedCostUsd (оценка стоимости AI-воркера в USD: примерно 0.25–1.50 для quick и 1.20–4.50 для full).',
  '8. Верни строго JSON по заданной схеме без markdown-обёрток и лишних комментариев.',
].join('\n');

export type PlanIdeaInput = {
  readonly projectId: string;
  readonly userId: string;
  readonly ideaText: string;
  readonly contextNotes?: string | null;
  readonly voiceTranscript?: string | null;
  readonly maxTasks?: number;
};

type RepoCodeReader = Pick<ManageProjectRepositoryCode, 'getTree' | 'getFile'>;

type Deps = ProjectAccessDeps & {
  readonly llm: GenerateLlmText;
  readonly repositoryCode?: RepoCodeReader | null;
  readonly listKbDocuments?: ListKbDocuments | null;
  readonly getKbDocument?: GetKbDocument | null;
};

export class PlanIdeaIntoGraph {
  constructor(private readonly deps: Deps) {}

  async execute(input: PlanIdeaInput): Promise<IdeaPlanResult> {
    const ideaText = input.ideaText.trim();
    const voiceTranscript = input.voiceTranscript?.trim() ?? '';
    const contextNotes = input.contextNotes?.trim() ?? '';
    if (!ideaText && !voiceTranscript) {
      throw new IdeaPlanEmptyIdeaError();
    }

    // Editor+ access required to plan and create tasks in the project.
    const { project } = await requireProjectAccess(
      this.deps,
      input.projectId,
      input.userId,
      'create_task',
    );

    const maxTasks = clampInt(input.maxTasks ?? DEFAULT_MAX_TASKS, MIN_TASKS, MAX_TASKS);

    const [repoContext, kbContext] = await Promise.all([
      this.gatherRepoContext(project, input.userId),
      this.gatherKbContext(project, input.userId),
    ]);

    const promptInput = buildPlannerPrompt({
      project,
      ideaText,
      voiceTranscript,
      contextNotes,
      maxTasks,
      repoSection: repoContext.fullText,
      kbSection: kbContext,
    });

    const fallbackInput = buildPlannerPrompt({
      project,
      ideaText,
      voiceTranscript,
      contextNotes,
      maxTasks,
      repoSection: repoContext.compactText,
      kbSection: kbContext ? kbContext.slice(0, 1_500) : null,
    });

    const llmResult = await this.deps.llm.generate({
      billedUserId: input.userId,
      tier: 'default',
      instructions: SYSTEM_INSTRUCTIONS,
      input: promptInput,
      fallbackInput,
      reasoningEffort: 'medium',
      timeoutMs: PLANNER_TIMEOUT_MS,
      jsonSchema: IDEA_PLAN_JSON_SCHEMA,
    });

    const parsed = parseIdeaPlanJson(llmResult.text);
    const validated = validateIdeaPlanGraph(parsed.nodes);
    const totals = computeIdeaPlanTotals(validated.ordered);

    return {
      summary: parsed.summary,
      nodes: validated.ordered,
      totalEstimatedMinutes: totals.totalEstimatedMinutes,
      totalEstimatedCostUsd: totals.totalEstimatedCostUsd,
      repoContextUsed: repoContext.used,
    };
  }

  private async gatherRepoContext(
    project: Project,
    userId: string,
  ): Promise<{ readonly used: boolean; readonly fullText: string | null; readonly compactText: string | null }> {
    if (!this.deps.repositoryCode || !project.gitRepoUrl) {
      return { used: false, fullText: null, compactText: null };
    }

    let tree;
    try {
      tree = await this.deps.repositoryCode.getTree(project.id, userId);
    } catch {
      return { used: false, fullText: null, compactText: null };
    }

    const filtered = tree.entries.filter((entry) => !isIgnoredPath(entry.path));
    if (filtered.length === 0) {
      return { used: false, fullText: null, compactText: null };
    }

    const compactEntries = selectCompactTreeEntries(filtered, MAX_TREE_ENTRIES);
    const treeBlock = [
      `Репозиторий: ${tree.fullName}${tree.truncated ? ' (дерево частично усечено)' : ''}`,
      'Дерево файлов (верхние уровни):',
      ...compactEntries.map((entry) => `- ${entry.type === 'dir' ? `${entry.path}/` : entry.path}`),
    ].join('\n');

    const manifestPaths = pickManifestPaths(filtered, MAX_MANIFEST_FILES);
    const fileResults = await Promise.allSettled(
      manifestPaths.map((path) => this.deps.repositoryCode!.getFile(project.id, userId, path)),
    );

    const fileBlocks: string[] = [];
    let usedChars = treeBlock.length;
    for (const res of fileResults) {
      if (res.status !== 'fulfilled') continue;
      const file = res.value;
      const body = file.content.trim();
      if (!body) continue;
      const clipped =
        body.length > MAX_MANIFEST_CHARS ? `${body.slice(0, MAX_MANIFEST_CHARS)}\n…(truncated)` : body;
      const section = `### ${file.path}\n\`\`\`\n${clipped}\n\`\`\``;
      if (usedChars + section.length > MAX_TOTAL_REPO_CHARS) break;
      fileBlocks.push(section);
      usedChars += section.length;
    }

    const fullText = fileBlocks.length > 0 ? `${treeBlock}\n\nКлючевые файлы:\n${fileBlocks.join('\n\n')}` : treeBlock;
    return { used: true, fullText, compactText: treeBlock };
  }

  private async gatherKbContext(project: Project, userId: string): Promise<string | null> {
    if (!this.deps.listKbDocuments || !this.deps.getKbDocument || project.kbKind === 'none') {
      return null;
    }
    try {
      return await prepareKbContext(
        project,
        userId,
        {
          listKbDocuments: this.deps.listKbDocuments,
          getKbDocument: this.deps.getKbDocument,
        },
        { maxDocs: 4, maxPerDoc: 1_200, maxTotal: 4_500 },
      );
    } catch {
      return null;
    }
  }
}

function buildPlannerPrompt(args: {
  readonly project: Project;
  readonly ideaText: string;
  readonly voiceTranscript: string;
  readonly contextNotes: string;
  readonly maxTasks: number;
  readonly repoSection: string | null;
  readonly kbSection: string | null;
}): string {
  const parts: string[] = [];
  parts.push(`Проект: ${args.project.name}`);
  if (args.project.description?.trim()) {
    parts.push(`Описание проекта: ${args.project.description.trim()}`);
  }
  parts.push(`Целевое количество задач в графе: от ${MIN_TASKS} до ${args.maxTasks} (максимум ${MAX_TASKS}).`);

  if (args.repoSection) {
    parts.push(`\n## Контекст репозитория\n${args.repoSection}`);
  }
  if (args.kbSection) {
    parts.push(`\n## База знаний проекта\n${args.kbSection}`);
  }

  parts.push('\n## Идея пользователя');
  if (args.ideaText) {
    parts.push(args.ideaText);
  }
  if (args.voiceTranscript) {
    parts.push(`\n### Расшифровка голосового ввода\n${args.voiceTranscript}`);
  }
  if (args.contextNotes) {
    parts.push(`\n### Дополнительные заметки и ограничения\n${args.contextNotes}`);
  }

  return parts.join('\n');
}

function isIgnoredPath(path: string): boolean {
  const normalized = path.replace(/^\/+/, '');
  return IGNORED_PATH_PREFIXES.some(
    (prefix) => normalized.startsWith(prefix) || normalized.includes(`/${prefix}`),
  );
}

function selectCompactTreeEntries(
  entries: readonly ProjectRepoTreeEntry[],
  limit: number,
): ProjectRepoTreeEntry[] {
  // Prefer shallower paths first (top-level + 2nd level) so the model sees overall architecture.
  const ranked = [...entries].sort((a, b) => {
    const depthA = a.path.split('/').length;
    const depthB = b.path.split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });
  return ranked.slice(0, limit);
}

function pickManifestPaths(entries: readonly ProjectRepoTreeEntry[], limit: number): string[] {
  const available = new Map<string, string>();
  for (const entry of entries) {
    if (entry.type !== 'file' || entry.restricted) continue;
    available.set(entry.path.toLowerCase(), entry.path);
  }
  const picked: string[] = [];
  for (const candidate of KEY_MANIFEST_CANDIDATES) {
    const found = available.get(candidate.toLowerCase());
    if (found) {
      picked.push(found);
      if (picked.length >= limit) break;
    }
  }
  return picked;
}

export function parseIdeaPlanJson(rawText: string): {
  readonly summary: string;
  readonly nodes: readonly IdeaPlanNode[];
} {
  const cleaned = stripJsonFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new IdeaPlanInvalidOutputError('AI вернул невалидный JSON плана');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new IdeaPlanInvalidOutputError();
  }
  const record = parsed as Record<string, unknown>;
  const rawNodes = record['nodes'];
  if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
    throw new IdeaPlanInvalidOutputError('AI не предложил ни одной задачи');
  }

  const summary =
    typeof record['summary'] === 'string' && record['summary'].trim().length > 0
      ? record['summary'].trim().slice(0, 2_000)
      : 'План реализации идеи';

  const nodes: IdeaPlanNode[] = rawNodes.slice(0, MAX_TASKS).map((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new IdeaPlanInvalidOutputError(`Некорректный узел #${idx + 1} в ответе AI`);
    }
    const item = raw as Record<string, unknown>;
    const tempId =
      typeof item['tempId'] === 'string' && item['tempId'].trim().length > 0
        ? item['tempId'].trim().slice(0, 64)
        : `t${idx + 1}`;
    const title =
      typeof item['title'] === 'string' && item['title'].trim().length > 0
        ? item['title'].trim().slice(0, 240)
        : '';
    if (!title) {
      throw new IdeaPlanInvalidOutputError(`У задачи «${tempId}» пустой заголовок`);
    }
    const description =
      typeof item['description'] === 'string' ? item['description'].trim().slice(0, 8_000) : '';
    const acceptanceCriteria = Array.isArray(item['acceptanceCriteria'])
      ? item['acceptanceCriteria']
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .map((c) => c.trim().slice(0, 500))
          .slice(0, 10)
      : [];
    const taskType: IdeaPlanTaskType = item['taskType'] === 'bug' ? 'bug' : 'feature';
    const rawPriority = Number(item['priority']);
    const priority: IdeaPlanPriority =
      rawPriority === 1 || rawPriority === 2 || rawPriority === 3 || rawPriority === 4
        ? rawPriority
        : 3;
    const runMode: IdeaPlanRunMode = item['runMode'] === 'full' ? 'full' : 'quick';
    const dependsOnTempIds = Array.isArray(item['dependsOnTempIds'])
      ? [...new Set(item['dependsOnTempIds'].filter((d): d is string => typeof d === 'string').map((d) => d.trim()).filter(Boolean))]
      : [];
    const rawMinutes = Number(item['estimatedMinutes']);
    const estimatedMinutes = Number.isFinite(rawMinutes) ? clampNumber(Math.round(rawMinutes), 5, 1_440) : 30;
    const rawCost = Number(item['estimatedCostUsd']);
    const estimatedCostUsd = Number.isFinite(rawCost)
      ? Math.round(clampNumber(rawCost, 0.01, 100) * 100) / 100
      : runMode === 'full'
        ? 1.8
        : 0.6;

    return {
      tempId,
      title,
      description,
      acceptanceCriteria,
      taskType,
      priority,
      runMode,
      dependsOnTempIds,
      estimatedMinutes,
      estimatedCostUsd,
    };
  });

  return { summary, nodes };
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1]!.trim() : trimmed;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

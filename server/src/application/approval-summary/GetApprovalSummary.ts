import { createHash } from 'node:crypto';
import {
  EMPTY_APPROVAL_SUMMARY,
  parseApprovalLlmResponse,
  type ApprovalPrInfo,
  type ApprovalScreenshotPair,
  type ApprovalSummaryResult,
} from '../../domain/approval-summary/ApprovalSummary.js';
import type { LiveSession } from '../../domain/live/LiveSession.js';
import type { Project } from '../../domain/project/Project.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskCommit } from '../../domain/task/TaskCommit.js';
import type { GithubApiClient } from '../github/GithubApiClient.js';
import type { GithubTokenRepository } from '../github/GithubTokenRepository.js';
import { parseGithubOwnerRepo } from '../github/ListProjectCommits.js';
import { resolveEffectiveGithubToken } from '../github/resolveEffectiveGithubToken.js';
import type { LiveRepository } from '../live/LiveRepository.js';
import { isSubscriptionUnavailable } from '../llm/FallbackLlmTextGenerator.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import { RUN_PROMPT_INSTRUCTIONS, fillPromptTemplate } from '../llm/promptTemplate.js';
import type { GitTokenDelegationRepository } from '../project/GitTokenDelegationRepository.js';
import { requireTaskReadAccess, type TaskAccessDeps } from '../task/taskAuthorization.js';
import type { TaskAttachmentRepository } from '../task/TaskAttachmentRepository.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { TaskCommitRepository } from '../task/TaskCommitRepository.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { ApprovalSummaryRepository } from './ApprovalSummaryRepository.js';
import { collectApprovalEvidence } from './collectApprovalEvidence.js';
import {
  APPROVAL_SUMMARY_JSON_SCHEMA,
  APPROVAL_SUMMARY_PROMPT_VERSION,
  APPROVAL_SUMMARY_TEMPLATE,
} from './prompts/approvalSummaryPrompt.js';

// Сколько последних событий запуска читать: итоговые сообщения, проверки и diff_summary
// пишутся в конце, а длинная лента вызовов инструментов в начале сводке не нужна.
const SESSION_TAIL_EVENTS = 400;
// Клиент ждёт GET до 45 с; короткий ответ быстрой модели укладывается с запасом.
const LLM_TIMEOUT_MS = 30_000;

type Deps = TaskAccessDeps & {
  readonly live: Pick<LiveRepository, 'listSessions' | 'listEvents'>;
  readonly taskCommits: Pick<TaskCommitRepository, 'listByTask'>;
  readonly comments: Pick<TaskCommentRepository, 'listByTask'>;
  readonly attachments?: Pick<TaskAttachmentRepository, 'listAllByTask'>;
  readonly summaries: ApprovalSummaryRepository;
  // Подписка ChatGPT платформы (LlmTextGenerator), без запасной модели: недоступна
  // подписка — сводки нет, карточка просто без неё (но скриншоты и PR всё равно отдаём).
  readonly llm: GenerateLlmText | null;
  // Опциональное обогащение PR из GitHub API (state, mergeable, branch).
  readonly githubApi?: Pick<GithubApiClient, 'getPullRequest' | 'listPullRequestsForCommit'>;
  readonly tokens?: GithubTokenRepository;
  readonly delegations?: GitTokenDelegationRepository;
  readonly users?: UserRepository;
  readonly now?: () => Date;
  readonly log?: (message: string) => void;
};

export function resolveProjectGithubRepo(
  project: Pick<Project, 'gitRepoUrl' | 'appRepoFullName'> | null | undefined,
): { readonly owner: string; readonly repo: string } | null {
  if (!project) return null;
  if (project.gitRepoUrl) {
    const parsed = parseGithubOwnerRepo(project.gitRepoUrl);
    if (parsed) return parsed;
  }
  if (project.appRepoFullName) {
    const parts = project.appRepoFullName.split('/').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 2) return { owner: parts[0]!, repo: parts[1]! };
  }
  return null;
}

// ИИ-сводка «что сделано», чек-лист требований по диффу, скриншоты «до/после» и связанный PR
// для экрана приёмки («На утверждении», db/186 + db/201). Доступ — как к самой задаче.
export class GetApprovalSummary {
  // Один запрос к модели на задачу и вход: соседние карточки, повторный рендер и окно
  // «Принять все» спрашивают одно и то же одновременно.
  private readonly inFlight = new Map<string, Promise<ApprovalSummaryResult>>();

  constructor(private readonly deps: Deps) {}

  async execute(projectId: string, userId: string, taskId: string): Promise<ApprovalSummaryResult> {
    await requireTaskReadAccess(this.deps, projectId, taskId, userId);
    const [task, project] = await Promise.all([
      this.deps.tasks.getById(taskId),
      this.deps.projects.getById(projectId),
    ]);
    if (!task || task.projectId !== projectId || task.status !== 'pending_approval') {
      return EMPTY_APPROVAL_SUMMARY;
    }

    const repo = resolveProjectGithubRepo(project);
    const { evidence, commits } = await this.collect(task, repo);
    const pr = await this.enrichPrInfo(projectId, userId, repo, evidence.pr, commits);
    const screenshots = evidence.screenshots;

    if (!evidence.hasEvidence) {
      if (screenshots.length === 0 && !pr) return EMPTY_APPROVAL_SUMMARY;
      return {
        summary: null,
        generatedAt: null,
        checklist: [],
        screenshots,
        pr,
      };
    }

    const input = fillPromptTemplate(APPROVAL_SUMMARY_TEMPLATE, {
      TASK: evidence.taskText,
      EVIDENCE: evidence.evidence,
    });
    const inputHash = createHash('sha256').update(`${APPROVAL_SUMMARY_PROMPT_VERSION}\n${input}`).digest('hex');

    // Проверка и запись в inFlight — без await между ними, поэтому второй запрос с тем же
    // входом гарантированно получит уже начатое обещание. Кэш читается внутри него: так
    // запрос, пришедший сразу после завершения первого, найдёт сводку в БД.
    const key = `${taskId}:${inputHash}`;
    const running = this.inFlight.get(key);
    if (running) return running;
    const pending = this.resolve(taskId, userId, input, inputHash, screenshots, pr).finally(() =>
      this.inFlight.delete(key),
    );
    this.inFlight.set(key, pending);
    return pending;
  }

  private async collect(
    task: Task,
    repo: { readonly owner: string; readonly repo: string } | null,
  ) {
    const sessions = await this.deps.live.listSessions(task.id);
    const session = latestSession(sessions);
    const [events, commits, comments, attachments] = await Promise.all([
      session
        ? this.deps.live.listEvents(session.id, Math.max(0, session.lastSeq - SESSION_TAIL_EVENTS), SESSION_TAIL_EVENTS)
        : Promise.resolve([]),
      this.deps.taskCommits.listByTask(task.id),
      this.deps.comments.listByTask(task.id),
      this.deps.attachments ? this.deps.attachments.listAllByTask(task.id) : Promise.resolve([]),
    ]);
    return {
      commits,
      evidence: collectApprovalEvidence({ task, session, events, commits, comments, attachments, repo }),
    };
  }

  private async enrichPrInfo(
    projectId: string,
    userId: string,
    repo: { readonly owner: string; readonly repo: string } | null,
    extractedPr: ApprovalPrInfo | null,
    commits: readonly TaskCommit[],
  ): Promise<ApprovalPrInfo | null> {
    if (!repo || !this.deps.githubApi || !this.deps.tokens || !this.deps.delegations || !this.deps.users) {
      return extractedPr;
    }

    let token: string | null = null;
    try {
      const eff = await resolveEffectiveGithubToken(
        {
          tokens: this.deps.tokens,
          projects: this.deps.projects,
          delegations: this.deps.delegations,
          users: this.deps.users,
        },
        userId,
        projectId,
      );
      token = eff?.accessToken ?? null;
    } catch {
      return extractedPr;
    }
    if (!token) return extractedPr;

    try {
      if (extractedPr && this.deps.githubApi.getPullRequest) {
        const live = await this.deps.githubApi.getPullRequest(token, {
          owner: repo.owner,
          repo: repo.repo,
          pullNumber: extractedPr.number,
        });
        if (live) {
          return {
            number: live.number,
            url: live.htmlUrl || extractedPr.url,
            branch: live.headRef || extractedPr.branch,
            state: live.state,
            mergeable: live.mergeable,
          };
        }
        return extractedPr;
      }

      if (!extractedPr && commits.length > 0 && this.deps.githubApi.listPullRequestsForCommit) {
        const latestCommit = [...commits].sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime())[0];
        if (latestCommit) {
          const pulls = await this.deps.githubApi.listPullRequestsForCommit(token, {
            owner: repo.owner,
            repo: repo.repo,
            sha: latestCommit.sha,
          });
          const picked = pulls.find((p) => p.state === 'open') ?? pulls[0] ?? null;
          if (picked) {
            // Запрашиваем детали PR для актуального поля mergeable (список его часто не отдаёт).
            const detailed =
              picked.state === 'open' && picked.mergeable === null && this.deps.githubApi.getPullRequest
                ? await this.deps.githubApi
                    .getPullRequest(token, { owner: repo.owner, repo: repo.repo, pullNumber: picked.number })
                    .catch(() => picked)
                : picked;
            const pr = detailed ?? picked;
            return {
              number: pr.number,
              url: pr.htmlUrl,
              branch: pr.headRef || null,
              state: pr.state,
              mergeable: pr.mergeable,
            };
          }
        }
      }
    } catch (error) {
      this.deps.log?.(
        `[approval-summary] не удалось уточнить статус PR в GitHub: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return extractedPr;
  }

  private async resolve(
    taskId: string,
    userId: string,
    input: string,
    inputHash: string,
    screenshots: readonly ApprovalScreenshotPair[],
    pr: ApprovalPrInfo | null,
  ): Promise<ApprovalSummaryResult> {
    const cached = await this.deps.summaries.find(taskId);
    if (cached && cached.inputHash === inputHash) {
      return {
        summary: cached.summary,
        generatedAt: cached.generatedAt,
        checklist: cached.checklist,
        screenshots: screenshots.length > 0 ? screenshots : cached.screenshots,
        pr: pr ?? cached.pr,
      };
    }

    const fallbackWithoutLlm: ApprovalSummaryResult = {
      summary: null,
      generatedAt: null,
      checklist: [],
      screenshots,
      pr,
    };

    if (!this.deps.llm) return fallbackWithoutLlm;

    let text: string;
    try {
      const result = await this.deps.llm.generate({
        billedUserId: userId,
        tier: 'fast',
        instructions: RUN_PROMPT_INSTRUCTIONS,
        input,
        reasoningEffort: 'low',
        timeoutMs: LLM_TIMEOUT_MS,
        jsonSchema: APPROVAL_SUMMARY_JSON_SCHEMA,
      });
      text = result.text;
    } catch (error) {
      // Подписка не подключена, в лимите или ждёт повторного входа — штатная ситуация, не
      // ошибка запроса. Прочие сбои модели тоже не роняют «Входящие»: сводки просто нет.
      if (!isSubscriptionUnavailable(error)) {
        this.deps.log?.(
          `[approval-summary] сводка для задачи ${taskId} не собрана: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return fallbackWithoutLlm;
    }

    const { summary, checklist } = parseApprovalLlmResponse(text);
    if (!summary) return fallbackWithoutLlm;
    const generatedAt = this.deps.now ? this.deps.now() : new Date();
    try {
      await this.deps.summaries.save({
        taskId,
        inputHash,
        summary,
        checklist,
        screenshots,
        pr,
        generatedAt,
      });
    } catch (error) {
      // Не записали в кэш — сводку всё равно отдаём, в следующий раз соберём заново.
      this.deps.log?.(
        `[approval-summary] не удалось сохранить сводку задачи ${taskId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return { summary, generatedAt, checklist, screenshots, pr };
  }
}

// Последний запуск, в котором что-то записано: пустой отменённый перезапуск не должен
// заслонять запуск, который и сделал работу.
function latestSession(sessions: readonly LiveSession[]): LiveSession | null {
  const sorted = [...sessions].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  return sorted.find((s) => s.eventCount > 0) ?? null;
}

import type { ApprovalPrInfo } from '../../domain/approval-summary/ApprovalSummary.js';
import {
  ApprovalPrAlreadyClosedError,
  ApprovalPrMergeConflictError,
  ApprovalPrNotFoundError,
} from '../../domain/approval-summary/errors.js';
import {
  GithubApiError,
  GithubNotConnectedError,
  GithubRepoUrlInvalidError,
} from '../../domain/github/errors.js';
import {
  NotTaskApproverError,
  TaskNotFoundError,
  TaskNotPendingApprovalError,
} from '../../domain/task/errors.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { GithubApiClient } from '../github/GithubApiClient.js';
import type { GithubTokenRepository } from '../github/GithubTokenRepository.js';
import { logDelegatedUsage, resolveEffectiveGithubToken } from '../github/resolveEffectiveGithubToken.js';
import type { LiveRepository } from '../live/LiveRepository.js';
import type { GitTokenDelegationRepository } from '../project/GitTokenDelegationRepository.js';
import type { CreateTaskComment } from '../task/CreateTaskComment.js';
import type { MoveTask } from '../task/MoveTask.js';
import type { ApprovalGuard } from '../task/TaskApprovalService.js';
import { checkTaskModifyAccess, type TaskAccessDeps } from '../task/taskAuthorization.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { TaskCommitRepository } from '../task/TaskCommitRepository.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { ApprovalSummaryRepository } from './ApprovalSummaryRepository.js';
import { extractApprovalPr } from './collectApprovalEvidence.js';
import { resolveProjectGithubRepo } from './GetApprovalSummary.js';

export type MergePrMethod = 'squash' | 'merge' | 'rebase';

export type AcceptAndMergeTaskPrCommand = {
  readonly projectId: string;
  readonly taskId: string;
  readonly actorUserId: string;
  readonly prNumber?: number;
  readonly mergeMethod?: MergePrMethod;
};

export type AcceptAndMergeTaskPrResult = {
  readonly task: Task;
  readonly comment: TaskComment;
  readonly pr: ApprovalPrInfo;
  readonly mergeSha: string | null;
};

type Deps = TaskAccessDeps & {
  readonly approval: ApprovalGuard;
  readonly summaries: Pick<ApprovalSummaryRepository, 'find'>;
  readonly comments: Pick<TaskCommentRepository, 'listByTask'>;
  readonly taskCommits: Pick<TaskCommitRepository, 'listByTask'>;
  readonly live?: Pick<LiveRepository, 'listSessions' | 'listEvents'>;
  readonly tokens: GithubTokenRepository;
  readonly delegations: GitTokenDelegationRepository;
  readonly users: UserRepository;
  readonly githubApi: Pick<GithubApiClient, 'getPullRequest' | 'listPullRequestsForCommit' | 'mergePullRequest'>;
  readonly moveTask: Pick<MoveTask, 'execute'>;
  readonly createComment: Pick<CreateTaskComment, 'execute'>;
};

// Приёмка в 1 клик («Принять и смержить PR», db/201):
// 1. Проверяет права руководителя (TaskApprovalService.canApprove) и статус pending_approval.
// 2. Находит привязанный GitHub PR и мержит его через эффективный GitHub-токен проекта.
// 3. При конфликтах / красных проверках оставляет задачу в pending_approval с понятной ошибкой.
// 4. При успешном слиянии переводит задачу в done через MoveTask и оставляет комментарий.
export class AcceptAndMergeTaskPr {
  constructor(private readonly deps: Deps) {}

  async execute(input: AcceptAndMergeTaskPrCommand): Promise<AcceptAndMergeTaskPrResult> {
    const task = await this.deps.tasks.getById(input.taskId);
    if (!task || task.projectId !== input.projectId) throw new TaskNotFoundError(input.taskId);

    const project = await this.deps.projects.getById(input.projectId);
    if (!project) throw new TaskNotFoundError(input.taskId);

    await checkTaskModifyAccess(this.deps, project, task, input.actorUserId, 'move_task');

    if (!(await this.deps.approval.canApprove(project, input.actorUserId, task.originWorkspaceId ?? null))) {
      throw new NotTaskApproverError();
    }
    if (task.status !== 'pending_approval') {
      throw new TaskNotPendingApprovalError();
    }

    const repo = resolveProjectGithubRepo(project);
    if (!repo) throw new GithubRepoUrlInvalidError('');

    const eff = await resolveEffectiveGithubToken(
      {
        tokens: this.deps.tokens,
        projects: this.deps.projects,
        delegations: this.deps.delegations,
        users: this.deps.users,
      },
      input.actorUserId,
      input.projectId,
    );
    if (!eff) throw new GithubNotConnectedError();

    const pullNumber = await this.resolvePullNumber(task, repo, eff.accessToken, input.prNumber);
    if (!pullNumber) throw new ApprovalPrNotFoundError();

    if (!this.deps.githubApi.getPullRequest || !this.deps.githubApi.mergePullRequest) {
      throw new GithubApiError(501, 'Слияние Pull Request не поддерживается текущей конфигурацией GitHub-клиента');
    }

    const pr = await this.deps.githubApi.getPullRequest(eff.accessToken, {
      owner: repo.owner,
      repo: repo.repo,
      pullNumber,
    });
    if (!pr) throw new ApprovalPrNotFoundError(pullNumber);
    if (pr.state === 'closed') throw new ApprovalPrAlreadyClosedError(pullNumber);

    let mergeSha: string | null = null;
    if (pr.state === 'open') {
      if (pr.mergeable === false || pr.mergeableState === 'dirty') {
        throw new ApprovalPrMergeConflictError(
          pr.number,
          'есть конфликты слияния с базовой веткой — разрешите их и повторите попытку',
        );
      }
      if (pr.mergeableState === 'blocked' || pr.mergeableState === 'unstable') {
        throw new ApprovalPrMergeConflictError(
          pr.number,
          'обязательные проверки PR не пройдены или слияние заблокировано правилами ветки',
        );
      }

      try {
        const mergeResult = await this.deps.githubApi.mergePullRequest(eff.accessToken, {
          owner: repo.owner,
          repo: repo.repo,
          pullNumber: pr.number,
          mergeMethod: input.mergeMethod ?? 'squash',
          ...(pr.headSha ? { sha: pr.headSha } : {}),
        });
        if (!mergeResult.merged) {
          throw new ApprovalPrMergeConflictError(
            pr.number,
            mergeResult.message || 'GitHub отклонил слияние',
          );
        }
        mergeSha = mergeResult.sha;
      } catch (error) {
        if (error instanceof ApprovalPrMergeConflictError) throw error;
        if (error instanceof GithubApiError && [405, 409, 422].includes(error.status)) {
          throw new ApprovalPrMergeConflictError(pr.number, describeGithubMergeFailure(error.status, error.message));
        }
        throw error;
      }
    }

    void logDelegatedUsage(this.deps.delegations, input.projectId, input.actorUserId, eff, 'merge_pr').catch(() => {});

    const moved = await this.deps.moveTask.execute({
      projectId: input.projectId,
      ownerUserId: input.actorUserId,
      taskId: input.taskId,
      targetStatus: 'done',
      beforeTaskId: null,
      afterTaskId: null,
      requirePendingApproval: true,
    });

    const shaNote = mergeSha ? ` (${mergeSha.slice(0, 7)})` : '';
    const comment = await this.deps.createComment.execute({
      projectId: input.projectId,
      ownerUserId: input.actorUserId,
      taskId: input.taskId,
      body: `Принято и смержено: [PR #${pr.number}](${pr.htmlUrl})${shaNote}`,
    });

    return {
      task: moved,
      comment,
      pr: {
        number: pr.number,
        url: pr.htmlUrl,
        branch: pr.headRef || null,
        state: 'merged',
        mergeable: null,
      },
      mergeSha,
    };
  }

  private async resolvePullNumber(
    task: Task,
    repo: { readonly owner: string; readonly repo: string },
    accessToken: string,
    explicitPrNumber?: number,
  ): Promise<number | null> {
    if (explicitPrNumber && Number.isSafeInteger(explicitPrNumber) && explicitPrNumber > 0) {
      return explicitPrNumber;
    }

    const cached = await this.deps.summaries.find(task.id).catch(() => null);
    if (cached?.pr?.number) return cached.pr.number;

    const [comments, commits] = await Promise.all([
      this.deps.comments.listByTask(task.id),
      this.deps.taskCommits.listByTask(task.id),
    ]);

    let events: Awaited<ReturnType<NonNullable<Deps['live']>['listEvents']>> = [];
    if (this.deps.live) {
      const sessions = await this.deps.live.listSessions(task.id);
      const latest = [...sessions]
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
        .find((s) => s.eventCount > 0);
      if (latest) {
        events = await this.deps.live.listEvents(latest.id, Math.max(0, latest.lastSeq - 200), 200);
      }
    }

    const fromEvidence = extractApprovalPr({
      taskDescription: task.description ?? '',
      comments,
      events,
      commits,
      repo,
    });
    if (fromEvidence?.number) return fromEvidence.number;

    if (commits.length > 0 && this.deps.githubApi.listPullRequestsForCommit) {
      const latestCommit = [...commits].sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime())[0];
      if (latestCommit) {
        const pulls = await this.deps.githubApi.listPullRequestsForCommit(accessToken, {
          owner: repo.owner,
          repo: repo.repo,
          sha: latestCommit.sha,
        });
        const picked = pulls.find((p) => p.state === 'open') ?? pulls[0] ?? null;
        if (picked) return picked.number;
      }
    }

    return null;
  }
}

function describeGithubMergeFailure(status: number, message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('conflict') || lower.includes('not mergeable') || status === 405) {
    return 'есть конфликты слияния или не пройдены обязательные проверки PR';
  }
  if (lower.includes('head branch was modified') || status === 409) {
    return 'ветка PR изменилась — обновите задачу и повторите слияние';
  }
  if (lower.includes('required status check')) {
    return 'не пройдены обязательные CI-проверки PR';
  }
  return message || 'PR сейчас нельзя смержить';
}

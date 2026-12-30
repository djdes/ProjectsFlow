import type { GithubCommit, GithubRepoSummary } from '../../domain/github/GithubConnection.js';

export type CreateRepoInput = {
  readonly name: string;
  readonly description?: string;
  readonly privateRepo: boolean;
  readonly autoInit: boolean;
};

export type CreateRepoResult = {
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly defaultBranch: string;
};

export type ImportRepoFile = {
  readonly path: string;
  readonly contentBase64: string;
};

export type RepoImportTarget = {
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly defaultBranch: string;
  readonly empty: boolean;
  readonly canPush: boolean;
};

export type RepoFileContent = {
  readonly path: string;
  readonly sha: string;
  readonly content: string;      // декодированный из base64
  readonly size: number;
};

export type RepoFileSummary = {
  readonly path: string;
  readonly sha: string;
  readonly type: 'file' | 'dir';
  readonly size: number;
};

export type RepoTreeResult = {
  readonly entries: readonly RepoFileSummary[];
  readonly truncated: boolean;
};

export type PutFileInput = {
  readonly accessToken: string;
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly content: string;       // plain, мы encode'нем
  readonly message: string;
  readonly sha?: string;          // для update
};

export type DeviceCodeResponse = {
  readonly deviceCode: string;
  readonly userCode: string;
  readonly verificationUri: string;
  readonly expiresIn: number; // секунд от now
  readonly interval: number; // секунд между poll'ами
};

export type DevicePollResult =
  | { readonly kind: 'pending' }
  | { readonly kind: 'slow_down'; readonly newInterval: number }
  | { readonly kind: 'expired' }
  | { readonly kind: 'denied' }
  | { readonly kind: 'success'; readonly accessToken: string; readonly scopes: readonly string[] };

export type GithubUserInfo = {
  readonly login: string;
  readonly id: string;
};

export type ListCommitsInput = {
  readonly signal?: AbortSignal;
  readonly owner: string;
  readonly repo: string;
  readonly limit: number;
};

export type GetCommitInput = {
  readonly owner: string;
  readonly repo: string;
  readonly sha: string;
};

export type GetPullRequestInput = {
  readonly owner: string;
  readonly repo: string;
  readonly pullNumber: number;
};

export type ListCommitPullRequestsInput = {
  readonly owner: string;
  readonly repo: string;
  readonly sha: string;
};

export type MergePullRequestInput = {
  readonly owner: string;
  readonly repo: string;
  readonly pullNumber: number;
  readonly mergeMethod?: 'squash' | 'merge' | 'rebase';
  readonly commitTitle?: string;
  readonly sha?: string;
};

export type GithubPullRequest = {
  readonly number: number;
  readonly htmlUrl: string;
  readonly state: 'open' | 'closed' | 'merged';
  readonly mergeable: boolean | null;
  readonly mergeableState: string | null;
  readonly headRef: string;
  readonly headSha: string;
  readonly title: string;
};

export type MergePullRequestResult = {
  readonly merged: boolean;
  readonly sha: string | null;
  readonly message: string;
};

export interface GithubApiClient {
  // OAuth Device Flow
  requestDeviceCode(): Promise<DeviceCodeResponse>;
  pollAccessToken(deviceCode: string): Promise<DevicePollResult>;

  // Authenticated calls
  getAuthenticatedUser(accessToken: string): Promise<GithubUserInfo>;
  listRecentCommits(accessToken: string, input: ListCommitsInput): Promise<GithubCommit[]>;
  getCommit(accessToken: string, input: GetCommitInput): Promise<GithubCommit>;
  // Все репозитории authenticated user (owner/member/collaborator), sort by pushed desc.
  listUserRepos(accessToken: string): Promise<GithubRepoSummary[]>;

  // Pull Requests (enhanced approval screen / 1-click accept & merge)
  getPullRequest?(accessToken: string, input: GetPullRequestInput): Promise<GithubPullRequest | null>;
  listPullRequestsForCommit?(accessToken: string, input: ListCommitPullRequestsInput): Promise<GithubPullRequest[]>;
  mergePullRequest?(accessToken: string, input: MergePullRequestInput): Promise<MergePullRequestResult>;

  // Repo CRUD (for KB)
  createRepo(accessToken: string, input: CreateRepoInput): Promise<CreateRepoResult>;
  // Точная server-side проверка цели перед импортом. `empty` определяется по commits API,
  // а не по приблизительному `size` из списка репозиториев.
  getRepoImportTarget(accessToken: string, fullName: string): Promise<RepoImportTarget | null>;
  // Создаёт один корневой commit со всеми файлами импорта. В отличие от Contents API,
  // это не превращает каждый файл ZIP в отдельный commit и корректно сохраняет binary.
  importRepoFiles(
    accessToken: string,
    fullName: string,
    defaultBranch: string,
    files: readonly ImportRepoFile[],
    message: string,
    options?: { readonly requireEmpty?: boolean },
  ): Promise<void>;
  deleteRepo(accessToken: string, fullName: string): Promise<void>;
  repoExists(accessToken: string, fullName: string): Promise<boolean>;
  getRepoFile(accessToken: string, fullName: string, path: string): Promise<RepoFileContent | null>;
  listRepoTree(accessToken: string, fullName: string, path?: string): Promise<RepoFileSummary[]>;
  listRepoTreeRecursive(
    accessToken: string, fullName: string, pinned?: { readonly ref: string; readonly signal: AbortSignal },
  ): Promise<RepoTreeResult>;
  putRepoFile(input: PutFileInput): Promise<{ sha: string }>;
  deleteRepoFile(accessToken: string, fullName: string, path: string, sha: string, message: string): Promise<void>;
}

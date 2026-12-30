import type { GithubCommit, GithubRepoSummary } from '../../domain/github/GithubConnection.js';
import { GithubApiError, GithubIntegrationDisabledError } from '../../domain/github/errors.js';
import type {
  CreateRepoInput,
  CreateRepoResult,
  DeviceCodeResponse,
  DevicePollResult,
  GetCommitInput,
  GetPullRequestInput,
  GithubApiClient,
  GithubPullRequest,
  GithubUserInfo,
  ImportRepoFile,
  ListCommitPullRequestsInput,
  ListCommitsInput,
  MergePullRequestInput,
  MergePullRequestResult,
  PutFileInput,
  RepoFileContent,
  RepoFileSummary,
  RepoTreeResult,
  RepoImportTarget,
} from '../../application/github/GithubApiClient.js';

// `repo` scope покрывает чтение/запись private + public репо — нужен для создания
// private KB-репо. Включает в себя public_repo, отдельно его указывать не надо.
// `workflow` нужен, чтобы класть/править файлы под `.github/workflows/` (build-workflow
// app-репо, self-serve воркер-раннер) — обычный `repo` в workflow-файлы GitHub не пускает.
const SCOPES = 'read:user repo workflow';

type DeviceCodeRawResponse = {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
};

type AccessTokenRawResponse =
  | { access_token: string; scope: string; token_type: string }
  | { error: string; error_description?: string; interval?: number };

type UserRawResponse = {
  login: string;
  id: number;
};

type CommitRawResponse = {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
  author: { avatar_url: string; login: string } | null;
  stats?: { additions: number; deletions: number; total: number };
  files?: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }>;
};

export class FetchGithubApiClient implements GithubApiClient {
  constructor(private readonly clientId: string | null) {}

  private ensureConfigured(): string {
    if (!this.clientId) throw new GithubIntegrationDisabledError();
    return this.clientId;
  }

  async requestDeviceCode(): Promise<DeviceCodeResponse> {
    const clientId = this.ensureConfigured();
    const res = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: clientId, scope: SCOPES }),
    });
    if (!res.ok) {
      throw new GithubApiError(res.status, `device/code failed: ${await res.text()}`);
    }
    const data = (await res.json()) as DeviceCodeRawResponse;
    return {
      deviceCode: data.device_code,
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      expiresIn: data.expires_in,
      interval: data.interval,
    };
  }

  async pollAccessToken(deviceCode: string): Promise<DevicePollResult> {
    const clientId = this.ensureConfigured();
    const res = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    if (!res.ok) {
      throw new GithubApiError(res.status, `poll failed: ${await res.text()}`);
    }
    const data = (await res.json()) as AccessTokenRawResponse;

    if ('access_token' in data) {
      const scopes = data.scope.split(',').map((s) => s.trim()).filter(Boolean);
      return { kind: 'success', accessToken: data.access_token, scopes };
    }

    switch (data.error) {
      case 'authorization_pending':
        return { kind: 'pending' };
      case 'slow_down':
        return { kind: 'slow_down', newInterval: data.interval ?? 10 };
      case 'expired_token':
        return { kind: 'expired' };
      case 'access_denied':
        return { kind: 'denied' };
      default:
        throw new GithubApiError(res.status, `unknown error: ${data.error}`);
    }
  }

  async getAuthenticatedUser(accessToken: string): Promise<GithubUserInfo> {
    const res = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok) throw new GithubApiError(res.status, `/user failed: ${await res.text()}`);
    const data = (await res.json()) as UserRawResponse;
    return { login: data.login, id: String(data.id) };
  }

  async listRecentCommits(accessToken: string, input: ListCommitsInput): Promise<GithubCommit[]> {
    const url = new URL(`https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/commits`);
    url.searchParams.set('per_page', String(input.limit));
    const res = await fetch(url.toString(), {
      ...(input.signal ? { signal: input.signal } : {}),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    // GitHub отдаёт 409 "Git Repository is empty" для свежесозданных репо без коммитов.
    // Это валидное состояние, не ошибка — возвращаем пустой массив.
    if (res.status === 409) return [];
    if (!res.ok) throw new GithubApiError(res.status, `commits failed: ${await res.text()}`);
    const data = (await res.json()) as CommitRawResponse[];
    return data.map(
      (c): GithubCommit => ({
        sha: c.sha,
        message: c.commit.message,
        authorName: c.commit.author.name,
        authorLogin: c.author?.login ?? null,
        authorAvatarUrl: c.author?.avatar_url ?? null,
        committedAt: new Date(c.commit.author.date),
        htmlUrl: c.html_url,
      }),
    );
  }

  async getCommit(accessToken: string, input: GetCommitInput): Promise<GithubCommit> {
    const url = `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/commits/${encodeURIComponent(input.sha)}`;
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
    };
    const res = await fetch(`${url}?per_page=100`, {
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
      headers,
    });
    if (!res.ok) throw new GithubApiError(res.status, `get commit failed: ${await res.text()}`);
    const c = (await res.json()) as CommitRawResponse;
    const files = c.files ? [...c.files] : undefined;
    let next = /rel="next"/.test(res.headers.get('link') ?? '');
    for (let page = 2; next; page++) {
      if (page > 30) throw new GithubApiError(502, 'get commit file pagination limit');
      // Construct the next URL ourselves; never forward credentials to a Link URL.
      const response = await fetch(`${url}?per_page=100&page=${page}`, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new GithubApiError(response.status, 'get commit file page failed');
      const data = await response.json() as CommitRawResponse;
      if (data.sha !== c.sha || !data.files || !files) throw new GithubApiError(502, 'get commit file page mismatch');
      files.push(...data.files);
      next = /rel="next"/.test(response.headers.get('link') ?? '');
    }
    return {
      sha: c.sha,
      message: c.commit.message,
      authorName: c.commit.author.name,
      authorLogin: c.author?.login ?? null,
      authorAvatarUrl: c.author?.avatar_url ?? null,
      committedAt: new Date(c.commit.author.date),
      htmlUrl: c.html_url,
      additions: c.stats?.additions ?? null,
      deletions: c.stats?.deletions ?? null,
      changedFiles: files?.length ?? null,
      files: files?.map((file) => ({
        path: file.filename,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        patch: file.patch ?? null,
      })),
    };
  }

  async listUserRepos(accessToken: string): Promise<GithubRepoSummary[]> {
    // Сортируем по pushed desc — недавно активные сверху.
    // per_page=100 — потолок без пагинации. Если у юзера >100 репо — добавим page-loop позже.
    const url = 'https://api.github.com/user/repos?per_page=100&sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member';
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok) throw new GithubApiError(res.status, `repos failed: ${await res.text()}`);
    const data = (await res.json()) as Array<{
      id: number;
      full_name: string;
      html_url: string;
      description: string | null;
      private: boolean;
      pushed_at: string | null;
    }>;
    return data.map(
      (r): GithubRepoSummary => ({
        id: String(r.id),
        fullName: r.full_name,
        htmlUrl: r.html_url,
        description: r.description,
        private: r.private,
        pushedAt: r.pushed_at ? new Date(r.pushed_at) : null,
      }),
    );
  }

  async createRepo(accessToken: string, input: CreateRepoInput): Promise<CreateRepoResult> {
    const res = await fetch('https://api.github.com/user/repos', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: input.name,
        description: input.description,
        private: input.privateRepo,
        auto_init: input.autoInit,
      }),
    });
    if (!res.ok) throw new GithubApiError(res.status, `createRepo failed: ${await res.text()}`);
    const data = (await res.json()) as {
      full_name: string;
      html_url: string;
      default_branch: string;
    };
    return {
      fullName: data.full_name,
      htmlUrl: data.html_url,
      defaultBranch: data.default_branch || 'main',
    };
  }

  async getRepoImportTarget(accessToken: string, fullName: string): Promise<RepoImportTarget | null> {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
    };
    const repoRes = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
    if (repoRes.status === 404) return null;
    if (!repoRes.ok) {
      throw new GithubApiError(repoRes.status, `get import repository failed: ${await repoRes.text()}`);
    }
    const repo = (await repoRes.json()) as {
      full_name: string;
      html_url: string;
      default_branch: string;
      permissions?: { push?: boolean };
    };

    const commitsRes = await fetch(
      `https://api.github.com/repos/${fullName}/commits?per_page=1`,
      { headers },
    );
    let empty = false;
    if (commitsRes.status === 409) {
      // GitHub отвечает 409 "Git Repository is empty" для репо без первого commit.
      empty = true;
    } else if (commitsRes.ok) {
      const commits = (await commitsRes.json()) as unknown[];
      empty = commits.length === 0;
    } else {
      throw new GithubApiError(
        commitsRes.status,
        `check import repository commits failed: ${await commitsRes.text()}`,
      );
    }

    return {
      fullName: repo.full_name,
      htmlUrl: repo.html_url,
      defaultBranch: repo.default_branch || 'main',
      empty,
      canPush: repo.permissions?.push === true,
    };
  }

  async importRepoFiles(
    accessToken: string,
    fullName: string,
    defaultBranch: string,
    files: readonly ImportRepoFile[],
    message: string,
    options: { readonly requireEmpty?: boolean } = {},
  ): Promise<void> {
    const request = async <T>(
      path: string,
      body: unknown,
      method: 'POST' | 'PATCH' | 'PUT' = 'POST',
    ): Promise<T> => {
      const res = await fetch(`https://api.github.com/repos/${fullName}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw new GithubApiError(res.status, `GitHub import ${path} failed: ${await res.text()}`);
      }
      return (await res.json()) as T;
    };

    // У существующей цели обязательно ещё раз проверяем отсутствие HEAD. Это закрывает
    // гонку: если после выбора репозитория в нём появился commit, ZIP ничего не перезапишет.
    let headSha: string | null = null;
    const branch = defaultBranch || 'main';
    if (options.requireEmpty) {
      const res = await fetch(
        `https://api.github.com/repos/${fullName}/git/ref/heads/${encodeURIComponent(branch)}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github+json',
          },
        },
      );
      if (res.ok) {
        throw new GithubApiError(409, 'Repository is no longer empty');
      }
      if (res.status !== 404 && res.status !== 409) {
        throw new GithubApiError(res.status, `GitHub import ref failed: ${await res.text()}`);
      }

      // Raw Git API не принимает blobs в полностью пустом repo. Создаём технический
      // root commit через Contents API, затем убеждаемся, что он действительно root:
      // если у него есть parent, кто-то успел записать данные и импорт отменяется.
      const initialized = await request<{ commit: { sha: string } }>(
        '/contents/.projectsflow-import-init',
        {
          message: 'chore: initialize ProjectsFlow import',
          content: Buffer.from('ProjectsFlow import', 'utf8').toString('base64'),
        },
        'PUT',
      );
      const commitRes = await fetch(
        `https://api.github.com/repos/${fullName}/git/commits/${initialized.commit.sha}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github+json',
          },
        },
      );
      if (!commitRes.ok) {
        throw new GithubApiError(commitRes.status, `GitHub import root check failed: ${await commitRes.text()}`);
      }
      const initializedCommit = (await commitRes.json()) as { parents: Array<{ sha: string }> };
      if (initializedCommit.parents.length !== 0) {
        throw new GithubApiError(409, 'Repository changed while import was starting');
      }
      headSha = initialized.commit.sha;
    } else {
      // Новый auto-init repo может появиться в Git API с короткой задержкой.
      for (let attempt = 0; attempt < 5 && !headSha; attempt += 1) {
        const res = await fetch(
          `https://api.github.com/repos/${fullName}/git/ref/heads/${encodeURIComponent(branch)}`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              Accept: 'application/vnd.github+json',
            },
          },
        );
        if (res.ok) {
          const ref = (await res.json()) as { object: { sha: string } };
          headSha = ref.object.sha;
          break;
        }
        if ((res.status !== 404 && res.status !== 409) || attempt === 4) {
          throw new GithubApiError(res.status, `GitHub import ref failed: ${await res.text()}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      }
      if (!headSha) throw new GithubApiError(409, 'GitHub import ref is unavailable');
    }

    // Ограниченная параллельность: заметно быстрее последовательной загрузки, но не
    // устраивает burst из сотен запросов к GitHub API.
    const blobs = new Array<{ path: string; sha: string }>(files.length);
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < files.length) {
        const index = cursor++;
        const file = files[index]!;
        const blob = await request<{ sha: string }>('/git/blobs', {
          content: file.contentBase64,
          encoding: 'base64',
        });
        blobs[index] = { path: file.path, sha: blob.sha };
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, files.length) }, () => worker()));

    const tree = await request<{ sha: string }>('/git/trees', {
      tree: blobs.map((blob) => ({ path: blob.path, mode: '100644', type: 'blob', sha: blob.sha })),
    });
    const commit = await request<{ sha: string }>('/git/commits', {
      message,
      tree: tree.sha,
      parents: [headSha],
    });
    await request(`/git/refs/heads/${encodeURIComponent(branch)}`, {
      sha: commit.sha,
      force: false,
    }, 'PATCH');
  }

  async deleteRepo(accessToken: string, fullName: string): Promise<void> {
    const res = await fetch(`https://api.github.com/repos/${fullName}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (!res.ok && res.status !== 404) {
      throw new GithubApiError(res.status, `deleteRepo failed: ${await res.text()}`);
    }
  }

  async repoExists(accessToken: string, fullName: string): Promise<boolean> {
    const res = await fetch(`https://api.github.com/repos/${fullName}`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
    });
    return res.status === 200;
  }

  async getRepoFile(accessToken: string, fullName: string, path: string): Promise<RepoFileContent | null> {
    const res = await fetch(`https://api.github.com/repos/${fullName}/contents/${encodeURI(path)}`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new GithubApiError(res.status, `getRepoFile failed: ${await res.text()}`);
    const data = (await res.json()) as { path: string; sha: string; size: number; content: string; encoding: string };
    if (data.encoding !== 'base64') throw new GithubApiError(500, `unexpected encoding ${data.encoding}`);
    return {
      path: data.path,
      sha: data.sha,
      size: data.size,
      content: Buffer.from(data.content, 'base64').toString('utf8'),
    };
  }

  async listRepoTree(accessToken: string, fullName: string, path = ''): Promise<RepoFileSummary[]> {
    const url = path
      ? `https://api.github.com/repos/${fullName}/contents/${encodeURI(path)}`
      : `https://api.github.com/repos/${fullName}/contents`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
    });
    if (res.status === 404) return [];
    if (!res.ok) throw new GithubApiError(res.status, `listRepoTree failed: ${await res.text()}`);
    const data = (await res.json()) as Array<{ path: string; sha: string; type: string; size: number }>;
    return data.filter((d) => d.type === 'dir' || d.type === 'file').map((d) => ({
      path: d.path,
      sha: d.sha,
      type: d.type === 'dir' ? 'dir' : 'file',
      size: d.size,
    }));
  }

  async listRepoTreeRecursive(
    accessToken: string, fullName: string, pinned?: { readonly ref: string; readonly signal: AbortSignal },
  ): Promise<RepoTreeResult> {
    const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' };
    let branch = pinned?.ref;
    if (!branch) {
      const repoRes = await fetch(`https://api.github.com/repos/${fullName}`, { headers });
      if (!repoRes.ok) throw new GithubApiError(repoRes.status, `get repository failed: ${await repoRes.text()}`);
      const repo = (await repoRes.json()) as { default_branch?: string };
      branch = repo.default_branch || 'main';
    }
    const treeRes = await fetch(`https://api.github.com/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
      headers, ...(pinned ? { signal: pinned.signal } : {}),
    });
    if (treeRes.status === 409 && !pinned) return { entries: [], truncated: false };
    if (!treeRes.ok) throw new GithubApiError(treeRes.status, `list repository tree failed: ${await treeRes.text()}`);
    const data = (await treeRes.json()) as {
      truncated?: boolean;
      tree?: Array<{ path: string; sha: string; type: string; size?: number }>;
    };
    if (pinned && !Array.isArray(data.tree)) throw new GithubApiError(502, 'missing tree');
    return {
      entries: (data.tree ?? [])
        .filter((entry) => entry.type === 'blob' || entry.type === 'tree')
        .map((entry) => ({
          path: entry.path,
          sha: entry.sha,
          type: entry.type === 'tree' ? 'dir' : 'file',
          size: entry.size ?? 0,
        })),
      truncated: data.truncated === true,
    };
  }

  async putRepoFile(input: PutFileInput): Promise<{ sha: string }> {
    const body: Record<string, unknown> = {
      message: input.message,
      content: Buffer.from(input.content, 'utf8').toString('base64'),
    };
    if (input.sha) body.sha = input.sha;
    const url = `https://api.github.com/repos/${input.owner}/${input.repo}/contents/${encodeURI(input.path)}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (res.status === 409) throw new GithubApiError(409, 'sha conflict');
    if (!res.ok) throw new GithubApiError(res.status, `putRepoFile failed: ${await res.text()}`);
    const data = (await res.json()) as { content: { sha: string } };
    return { sha: data.content.sha };
  }

  async deleteRepoFile(accessToken: string, fullName: string, path: string, sha: string, message: string): Promise<void> {
    const res = await fetch(`https://api.github.com/repos/${fullName}/contents/${encodeURI(path)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message, sha }),
    });
    if (!res.ok) throw new GithubApiError(res.status, `deleteRepoFile failed: ${await res.text()}`);
  }

  async getPullRequest(accessToken: string, input: GetPullRequestInput): Promise<GithubPullRequest | null> {
    const url = `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pullNumber}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new GithubApiError(res.status, await parseGithubErrorMessage(res, 'get pull request failed'));
    const data = (await res.json()) as PullRequestRawResponse;
    return mapPullRequest(data);
  }

  async listPullRequestsForCommit(
    accessToken: string,
    input: ListCommitPullRequestsInput,
  ): Promise<GithubPullRequest[]> {
    const url = `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/commits/${encodeURIComponent(input.sha)}/pulls`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
      },
    });
    if (res.status === 404 || res.status === 422) return [];
    if (!res.ok) throw new GithubApiError(res.status, await parseGithubErrorMessage(res, 'list commit pulls failed'));
    const data = (await res.json()) as PullRequestRawResponse[];
    return Array.isArray(data) ? data.map(mapPullRequest) : [];
  }

  async mergePullRequest(
    accessToken: string,
    input: MergePullRequestInput,
  ): Promise<MergePullRequestResult> {
    const url = `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.pullNumber}/merge`;
    const body: Record<string, unknown> = {
      merge_method: input.mergeMethod ?? 'squash',
    };
    if (input.commitTitle) body.commit_title = input.commitTitle;
    if (input.sha) body.sha = input.sha;
    const res = await fetch(url, {
      method: 'PUT',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new GithubApiError(res.status, await parseGithubErrorMessage(res, 'merge pull request failed'));
    }
    const data = (await res.json()) as { merged?: boolean; sha?: string; message?: string };
    return {
      merged: data.merged === true,
      sha: typeof data.sha === 'string' ? data.sha : null,
      message: typeof data.message === 'string' ? data.message : '',
    };
  }
}

type PullRequestRawResponse = {
  number: number;
  html_url: string;
  state: string;
  merged?: boolean;
  merged_at?: string | null;
  mergeable?: boolean | null;
  mergeable_state?: string | null;
  head?: { ref?: string; sha?: string };
  title?: string;
};

function mapPullRequest(data: PullRequestRawResponse): GithubPullRequest {
  const isMerged = data.merged === true || Boolean(data.merged_at);
  const state: GithubPullRequest['state'] = isMerged
    ? 'merged'
    : data.state === 'closed'
      ? 'closed'
      : 'open';
  return {
    number: data.number,
    htmlUrl: data.html_url,
    state,
    mergeable: typeof data.mergeable === 'boolean' ? data.mergeable : null,
    mergeableState: typeof data.mergeable_state === 'string' ? data.mergeable_state : null,
    headRef: data.head?.ref ?? '',
    headSha: data.head?.sha ?? '',
    title: data.title ?? '',
  };
}

async function parseGithubErrorMessage(res: Response, fallback: string): Promise<string> {
  const raw = await res.text().catch(() => '');
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as { message?: unknown };
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
  } catch {
    // Plain text body
  }
  return `${fallback}: ${raw.slice(0, 300)}`;
}

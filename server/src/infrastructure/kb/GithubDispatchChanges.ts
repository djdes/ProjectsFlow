import type { Project } from '../../domain/project/Project.js';
import type { GithubApiClient } from '../../application/github/GithubApiClient.js';
import type { KbStamp } from '../../application/agent/GetDispatchChanges.js';
import { resolveEffectiveGithubToken } from '../../application/github/resolveEffectiveGithubToken.js';

type Deps = Parameters<typeof resolveEffectiveGithubToken>[0] & {
  api: Pick<GithubApiClient, 'listRecentCommits' | 'listRepoTreeRecursive'>;
};

// Check the current caller's GitHub access every time. Only immutable paths and
// blob IDs are reused for a known HEAD. Never cache credentials or file contents.
export class GithubDispatchChanges {
  private readonly trees = new Map<string, { head: string; files: KbStamp[] }>();

  constructor(private readonly deps: Deps) {}

  async read(project: Project, userId: string, signal: AbortSignal) {
    const name = project.kbRepoFullName;
    if (!name || !/^[\w.-]+\/[\w.-]+$/.test(name)) return null;
    const [owner, repo] = name.split('/');
    if (!owner || !repo || [owner, repo].some(s => s === '.' || s === '..')) return null;
    const auth = await resolveEffectiveGithubToken(this.deps, userId, project.id);
    if (!auth || signal.aborted) return null;
    const [commit] = await this.deps.api.listRecentCommits(auth.accessToken, { owner, repo, limit: 1, signal });
    if (!commit || !/^[0-9a-f]{40,64}$/.test(commit.sha)) return null;
    const updatedAt = commit.committedAt.toISOString();
    const cached = this.trees.get(name);
    if (cached?.head === commit.sha) return { updatedAt, files: cached.files };
    const tree = await this.deps.api.listRepoTreeRecursive(auth.accessToken, name, { ref: commit.sha, signal });
    if (tree.truncated) return null;
    const files = tree.entries
      .filter(f => f.type === 'file' && f.path.endsWith('.md') && !/(^|\/)readme\.md$/i.test(f.path))
      .map(f => ({ path: f.path, sha: f.sha, updatedAt: null }));
    if (!files.every(f => /^[0-9a-f]{40,64}$/.test(f.sha))) return null;
    if (this.trees.size >= 64) this.trees.delete(this.trees.keys().next().value!);
    this.trees.set(name, { head: commit.sha, files });
    return { updatedAt, files };
  }
}

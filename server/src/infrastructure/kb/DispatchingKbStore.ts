import { KbNotConnectedError } from '../../domain/kb/errors.js';
import type { Project } from '../../domain/project/Project.js';
import type { KbDocument, KbDocumentSummary } from '../../domain/kb/KbDocument.js';
import type {
  KbDeleteInput,
  KbWriteInput,
  ProjectKbStore,
} from '../../application/kb/ProjectKbStore.js';

// Единственная точка ветвления github↔local. Use-case'ы зовут этот стор и не знают про бэкенд.
export class DispatchingKbStore implements ProjectKbStore {
  constructor(
    private readonly deps: { github: ProjectKbStore; local: ProjectKbStore; onChange?: (dispatcher: string) => void },
  ) {}

  private pick(project: Project): ProjectKbStore {
    if (project.kbKind === 'github') return this.deps.github;
    if (project.kbKind === 'local') return this.deps.local;
    throw new KbNotConnectedError();
  }

  list(project: Project, actorUserId: string): Promise<KbDocumentSummary[]> {
    return this.pick(project).list(project, actorUserId);
  }
  read(project: Project, path: string, actorUserId: string): Promise<KbDocument | null> {
    return this.pick(project).read(project, path, actorUserId);
  }
  private changed(project: Project): void {
    if (!project.dispatcherUserId) return;
    try { this.deps.onChange?.(project.dispatcherUserId); } catch { /* best effort */ }
  }

  async write(project: Project, input: KbWriteInput, actorUserId: string): Promise<{ sha: string }> {
    const written = await this.pick(project).write(project, input, actorUserId);
    this.changed(project);
    return written;
  }
  async delete(project: Project, input: KbDeleteInput, actorUserId: string): Promise<void> {
    await this.pick(project).delete(project, input, actorUserId);
    this.changed(project);
  }
}

import { RepositoryCodeEditor } from "../RepositoryCodeEditor";
import { NotConnected, SectionHeader } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function CodeSection({
  project,
  canEdit,
}: DashboardContentProps): React.ReactElement {
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Код"
        description="Файлы подключённого GitHub-репозитория. Сохранение создаёт отдельный коммит и защищено SHA от перезаписи новой версии."
      />
      {project.gitRepoUrl ? (
        <RepositoryCodeEditor
          projectId={project.id}
          repoUrl={project.gitRepoUrl}
          canEdit={canEdit}
        />
      ) : (
        <NotConnected
          title="Репозиторий не подключён"
          description="Подключите GitHub-репозиторий проекта, чтобы просматривать и редактировать его текстовые файлы."
        />
      )}
    </div>
  );
}

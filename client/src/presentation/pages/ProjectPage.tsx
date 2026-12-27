import { PageSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { PageLoadError } from '@/presentation/components/loading/PageLoadError';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LayoutGrid, Trash2 } from 'lucide-react';
import { ProjectBreadcrumbs } from '@/presentation/layout/ProjectBreadcrumbs';
import { HeaderCompletedTodayPill } from '@/presentation/components/stats/CompletedTodayPill';
import { Button } from '@/components/ui/button';
import { useProject } from '@/presentation/hooks/useProject';
import { useProjectsContext } from '@/presentation/hooks/ProjectsProvider';
import { GitRepoSection } from '@/presentation/components/forms/GitRepoSection';
import { RecentCommitsSection } from '@/presentation/components/github/RecentCommitsSection';
import { KbSection } from '@/presentation/components/kb/KbSection';
import { EditableProjectTitle } from '@/presentation/components/project/EditableProjectTitle';
import { TeamSection } from '@/presentation/components/project/TeamSection';
import { DispatcherSection } from '@/presentation/components/project/DispatcherSection';
import { WorkerBudgetAndAnalyticsPanel } from '@/presentation/components/project/WorkerBudgetAndAnalyticsPanel';
import { DeleteProjectDialog } from '@/presentation/components/project/DeleteProjectDialog';
import { ProjectStatusSelect } from '@/presentation/components/project/ProjectStatusSelect';
import { NotificationPrefsCard } from '@/presentation/components/project/NotificationPrefsCard';
import { IntakeFormsSettingsCard } from '@/presentation/components/project/IntakeFormsSettingsCard';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';

export function ProjectPage(): React.ReactElement {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { data, loading, notFound, error } = useProject(projectId ?? '');
  const { refresh: refreshProjects, applyReplace } = useProjectsContext();
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (loading) return <PageSkeleton layout="overview" />;
  if (error) return <PageLoadError />;

  if (notFound || !data) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="max-w-md space-y-4 text-center">
          <h1 className="font-serif text-2xl font-semibold">Проект не&nbsp;найден</h1>
          <p className="text-sm text-muted-foreground">
            Возможно, проект был удалён или&nbsp;ссылка устарела.
          </p>
          <Button asChild variant="outline">
            <Link to="/">На&nbsp;главную</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Хлебные крошки: строка min-h-11 (44px), вертикально центрирована, прижата к верху —
          на одной горизонтали со свитчером пространства в сайдбаре (Notion top-alignment). */}
      <div className="sticky inset-bs-0 z-20 flex h-11 items-center justify-between gap-2 border-be bg-background px-2.5">
        <ProjectBreadcrumbs
          projectId={data.id}
          projectName={data.name}
          projectIcon={data.icon}
          view="overview"
        />
        <HeaderCompletedTodayPill />
      </div>

      {/* Тело: отступы как у доски проекта (16/56/96px), контент — центрированная колонка
          max-w-4xl (Notion): на широких мониторах воздух по бокам симметричен. На телефоне —
          те же 16px по бокам и сверху, что на всех страницах: раньше обзор один стоял с
          полями 24px, и его заголовок не попадал на ось крошек и соседних разделов. */}
      <div className="px-4 pbe-12 pbs-4 sm:px-14 sm:pbs-6 lg:px-24">
        <div className="mx-auto w-full max-w-4xl space-y-6">
          <div className="space-y-3">
            <EditableProjectTitle projectId={data.id} name={data.name} />
            <div className="flex flex-wrap items-center gap-2">
              <ProjectStatusSelect project={data} />
              <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                <Link to={`/projects/${data.id}`}>
                  <LayoutGrid className="size-4" />
                  Доска задач
                </Link>
              </Button>
            </div>
          </div>

          <TeamSection project={data} />

          {/* Гость общего проекта (db/182) видит команду и свои уведомления, но не
              репозиторий, базу знаний и диспетчера — они остаются за основным пространством. */}
          {!data.guest && <GitRepoSection project={data} />}

          {data.gitRepoUrl && !data.guest && (
            <RecentCommitsSection projectId={data.id} gitRepoUrl={data.gitRepoUrl} />
          )}

          {!data.guest && <KbSection project={data} />}

          {/* Ralph-диспетчер — не для inbox-проекта (он персональный, нет команды). */}
          {!data.isInbox && !data.guest && (
            <DispatcherSection project={data} onChanged={(p) => applyReplace(p)} />
          )}

          {/* Портал обращений клиентов — владельцам и руководителям, не для inbox/гостя. */}
          {hasOwnerRights(data.role) && !data.isInbox && !data.guest && (
            <IntakeFormsSettingsCard projectId={data.id} />
          )}

          {/* Лимиты бюджета воркера, маршрутизация моделей и аналитика эффективности. */}
          {!data.isInbox && !data.guest && (
            <WorkerBudgetAndAnalyticsPanel project={data} />
          )}

          {/* Личная настройка юзера — отдельным блоком, не внутри «Команды». */}
          {!data.isInbox && (
            <section className="border-bs pbs-5">
              <NotificationPrefsCard projectId={data.id} />
            </section>
          )}

          {/* Опасная зона — только владелец, не для inbox. Тихая строка вместо красной карточки. */}
          {hasOwnerRights(data.role) && !data.isInbox && (
            <>
              <section className="border-bs pbs-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <p className="font-medium">Удалить проект</p>
                    <p className="text-muted-foreground">
                      Безвозвратно: задачи, KB-документы, секреты и финансы. Подключённый
                      GitHub-репозиторий не затрагивается.
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteOpen(true)}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                    Удалить проект
                  </Button>
                </div>
              </section>

              <DeleteProjectDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                projectId={data.id}
                projectName={data.name}
                otherMemberCount={Math.max(0, (data.memberCount ?? 1) - 1)}
                onDeleted={() => {
                  refreshProjects();
                  navigate('/');
                }}
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}

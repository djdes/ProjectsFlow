import { PageSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { PageLoadError } from '@/presentation/components/loading/PageLoadError';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { taskCommentFromHash } from '@/lib/notificationTaskTarget';
import { useProject } from '@/presentation/hooks/useProject';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { canEditReadableTask } from '@/domain/task/taskEditorOptions';
import { useContainer } from '@/infrastructure/di/container';
import { ProjectBreadcrumbs } from '@/presentation/layout/ProjectBreadcrumbs';
import { PageTopBar } from '@/presentation/layout/PageChrome';
import { PageMessage } from '@/presentation/pages/PageScaffold';
import { TaskDrawer } from '@/presentation/components/tasks/TaskDrawer';
import type { Task } from '@/domain/task/Task';
import { splitTitleBody, parseTitleHeading, stripInlineMarkdown } from '@/lib/taskTitleBody';

// Заголовок задачи для крошек/вкладки: первая строка описания без markdown-разметки.
function taskTitle(task: Task): string {
  const raw = splitTitleBody(task.description ?? '').title;
  return stripInlineMarkdown(parseTitleHeading(raw).text).trim() || 'Без названия';
}

// Отдельная страница задачи (/projects/:projectId/tasks/:taskId) — открывается из дровера
// кнопкой «развернуть на весь экран». Тот же TaskDrawer в режиме asPage: одна
// центрированная колонка + хлебные крошки сверху (Проекты → Проект → Задача).
export function TaskDetailPage(): React.ReactElement {
  const { projectId, taskId } = useParams<{ projectId: string; taskId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { taskRepository } = useContainer();
  const { user } = useCurrentUser();
  const [task, setTask] = useState<Task | null>(null);
  const { data: project } = useProject(task?.projectId === projectId && task?.context?.canReadProject !== false ? projectId ?? '' : '');
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [resolvedKey, setResolvedKey] = useState('');
  const loadSequence = useRef(0);
  const taskKey = `${projectId}:${taskId}`;

  const load = useCallback(() => {
    if (!projectId || !taskId) return;
    setLoadError(false);
    const sequence = ++loadSequence.current;
    void taskRepository.get(projectId, taskId).then(async (found) => {
        const tasks = found.context?.canReadProject === false ? [found] : await taskRepository.list(projectId).catch(() => []);
        if (sequence !== loadSequence.current) return;
        setTask(found);
        setAllTasks(tasks);
        setNotFound(!found);
        setLoading(false);
        setResolvedKey(`${projectId}:${taskId}`);
      })
      .catch(() => {
        if (sequence !== loadSequence.current) return;
        setLoadError(true);
        setLoading(false);
        setResolvedKey(`${projectId}:${taskId}`);
      });
  }, [projectId, taskId, taskRepository]);

  const cancelLoads = useCallback(() => { loadSequence.current++; }, []);
  useEffect(() => {
    load();
    return cancelLoads;
  }, [load, cancelLoads]);

  // Заголовок вкладки браузера = название задачи.
  useEffect(() => {
    if (task) document.title = `${taskTitle(task)} · ProjectsFlow`;
    return () => {
      document.title = 'ProjectsFlow';
    };
  }, [task]);

  // Недавно редактированные задачи проекта для дропдауна крошек (топ-8 по updatedAt).
  const recentTasks = useMemo(
    () =>
      [...allTasks]
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .slice(0, 8)
        .map((t) => ({ id: t.id, title: taskTitle(t) })),
    [allTasks],
  );

  if (loading || resolvedKey !== taskKey) return <PageSkeleton layout="task" />;
  if (loadError) return <PageLoadError onRetry={() => { setLoading(true); load(); }} />;

  if (notFound || !task || !projectId) {
    return (
      <div className="flex min-h-full flex-col">
        {projectId && (
          <PageTopBar>
            <ProjectBreadcrumbs
              projectId={projectId}
              projectName={project?.name ?? task?.context?.projectName ?? '…'}
              projectIcon={project?.icon}
              view="board"
            />
          </PageTopBar>
        )}
        <PageMessage className="min-h-0 flex-1" title={<>Задача не&nbsp;найдена</>}>
          <Link
            to={projectId ? `/projects/${projectId}` : '/'}
            className="text-sm font-medium text-primary-ink hover:underline"
          >
            К&nbsp;доске задач
          </Link>
        </PageMessage>
      </div>
    );
  }

  // Крошки в том же виде, что и на остальных страницах проекта (ProjectBreadcrumbs):
  // Проекты ▾ · Проект ▾ · Задача ▾ — с hover-дропдаунами навигации.
  const breadcrumbs = (
    <ProjectBreadcrumbs
      projectId={projectId}
      projectName={project?.name ?? task?.context?.projectName ?? '…'}
      projectIcon={project?.icon}
      view="board"
      task={{ taskId: task.id, title: taskTitle(task), recent: recentTasks }}
    />
  );

  return (
    <TaskDrawer
      asPage
      breadcrumbs={breadcrumbs}
      highlightField={searchParams.get('hl')}
      state={{ mode: 'edit', task, scrollToCommentId: taskCommentFromHash(location.hash), commentNavigationKey: location.key }}
      canEdit={task.canEdit ?? canEditReadableTask(project, task, user?.id ?? null)}
      onClose={() => navigate(`/projects/${projectId}`)}
      // onSubmit нужен только в create-mode; на странице задача уже существует.
      onSubmit={async () => task}
      onCommitsChange={load}
      // «…» — как у крошек выше: чип проекта в шапке не мигает плейсхолдером «Проект».
      projectName={project?.name ?? task?.context?.projectName ?? '…'}
      // Inbox-задача, открытая страницей, — чип рисует «Входящие» с иконкой инбокса.
      isInbox={project?.isInbox ?? task.context?.isInbox ?? false}
      isShared={(project?.memberCount ?? 0) > 1}
      aiProjectId={projectId}
      onMove={async (tid, targetStatus) => {
        const updated = await taskRepository.move(projectId, tid, {
          targetStatus,
          beforeTaskId: null,
          afterTaskId: null,
        });
        const current = { ...updated, context: task.context, canEdit: task.canEdit, canCancelWork: task.canCancelWork, canTransferProject: task.canTransferProject };
        setTask(current);
        return current;
      }}
    />
  );
}

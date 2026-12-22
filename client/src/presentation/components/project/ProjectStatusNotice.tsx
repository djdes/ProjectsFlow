import { Archive, Pause } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import type { Project } from '@/domain/project/Project';
import { useUpdateProject } from '@/presentation/hooks/useUpdateProject';

// A paused or archived project used to look exactly like an active one on its board:
// the status was only visible on «Обзор», and tasks were created there as usual.
// The strip says what state the project is in and lets an editor bring it back.
export function ProjectStatusNotice({
  project,
  canManage,
}: {
  project: Pick<Project, 'id' | 'status'>;
  canManage: boolean;
}): React.ReactElement | null {
  const { submit, saving } = useUpdateProject();
  if (project.status === 'active') return null;
  const archived = project.status === 'archived';

  const restore = async (): Promise<void> => {
    try {
      await submit(project.id, { status: 'active' });
      toast.success(archived ? 'Проект возвращён из архива' : 'Проект снова в работе');
    } catch {
      toast.error('Не удалось сменить статус');
    }
  };

  return (
    <div
      role="status"
      data-pf-project-status-notice={project.status}
      className={cn(
        'mbe-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2 text-sm',
        archived ? 'bg-muted text-muted-foreground' : 'bg-warning-soft text-warning-ink',
      )}
    >
      {archived ? <Archive className="size-4 shrink-0" /> : <Pause className="size-4 shrink-0" />}
      <p className="min-w-48 flex-1">
        <span className="font-medium">{archived ? 'Проект в архиве.' : 'Проект на паузе.'}</span>{' '}
        {archived
          ? 'Он скрыт из списка проектов, задачи остались на доске.'
          : 'Задачи можно смотреть и менять, но работа по проекту приостановлена.'}
      </p>
      {canManage && (
        <Button size="sm" variant="outline" className="max-sm:ms-7" loading={saving} onClick={() => void restore()}>
          {archived ? 'Вернуть из архива' : 'Вернуть в работу'}
        </Button>
      )}
    </div>
  );
}

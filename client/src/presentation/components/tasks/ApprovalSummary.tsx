import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, GitMerge, Images, Sparkles } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import type { ApprovalSummary as ApprovalSummaryData } from '@/domain/approval/ApprovalSummary';
import { cn } from '@/lib/utils';
import { useContainer } from '@/infrastructure/di/container';

type Props = {
  projectId: string;
  taskId: string;
  // Версия задачи (обычно updatedAt): изменилась — сводку перечитываем.
  revision?: Date | string | number | null;
  onData?: (data: ApprovalSummaryData) => void;
  className?: string;
};

// Сводка ИИ «что сделано» для задачи на утверждении: до трёх приглушённых строк с искрой
// + компактные бейджи чек-листа, скриншотов и связанного PR (db/201).
// Грузится лениво — только когда карточка показалась на экране (IntersectionObserver), из
// общего кэша контейнера, поэтому повторные рендеры и окно «Принять все» не шлют повторных
// запросов.
export function ApprovalSummary({ projectId, taskId, revision, onData, className }: Props): React.ReactElement | null {
  const { loadApprovalSummary } = useContainer();
  const revisionKey = revision == null ? null : String(new Date(revision).getTime());
  const id = `${projectId}/${taskId}@${revisionKey ?? ''}`;
  const cached = loadApprovalSummary.peek({ projectId, taskId, revision: revisionKey });
  const [loaded, setLoaded] = useState<{ id: string; value: ApprovalSummaryData | null } | null>(null);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // undefined — ещё не знаем, null — ошибка сети.
  const data = cached !== undefined ? cached : loaded?.id === id ? loaded.value : undefined;
  const pending = data === undefined;

  useEffect(() => {
    if (!pending || visible) return;
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    // Небольшой запас по краю: сводка успевает подгрузиться, пока карточку доматывают.
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '120px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [pending, visible]);

  useEffect(() => {
    if (!visible || !pending) return;
    let alive = true;
    loadApprovalSummary.execute({ projectId, taskId, revision: revisionKey }).then(
      (result) => {
        if (alive) setLoaded({ id, value: result });
      },
      () => {
        // Сеть подвела — сводка необязательна: карточка остаётся без неё, без ошибки поверх работы.
        if (alive) setLoaded({ id, value: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [visible, pending, id, projectId, taskId, revisionKey, loadApprovalSummary]);

  useEffect(() => {
    if (data && onData) onData(data);
  }, [data, onData]);

  if (data === null) return null;
  if (data === undefined) {
    return (
      <div ref={ref} className={cn('flex items-center gap-1.5 pbs-0.5', className)} data-pf-approval-summary="loading">
        <Sparkles aria-hidden className="size-3 shrink-0 text-muted-foreground/60" />
        <Skeleton className="h-2.5 w-4/5 rounded-sm" />
      </div>
    );
  }

  const hasMeta = data.checklist.length > 0 || data.screenshots.length > 0 || data.pr !== null;
  if (!data.summary && !hasMeta) return null;

  const metCount = data.checklist.filter((item) => item.status === 'met').length;

  return (
    <div
      className={cn('flex flex-col gap-1 text-meta leading-snug text-muted-foreground', className)}
      data-pf-approval-summary="ready"
      title={data.summary ?? undefined}
    >
      {data.summary && (
        <div className="flex items-start gap-1.5">
          <Sparkles aria-hidden className="mbs-[0.2em] size-3 shrink-0 text-primary" />
          <p className="min-w-0 whitespace-pre-line line-clamp-3">
            <span className="sr-only">Сводка ИИ: </span>
            {data.summary}
          </p>
        </div>
      )}
      {hasMeta && (
        <div className="flex flex-wrap items-center gap-1.5 ps-4 text-2xs">
          {data.checklist.length > 0 && (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium tabular-nums',
                metCount === data.checklist.length
                  ? 'bg-done-soft text-done-ink'
                  : 'bg-manual-soft text-manual-ink',
              )}
            >
              <CheckCircle2 aria-hidden className="size-3 shrink-0" />
              {metCount}/{data.checklist.length}
            </span>
          )}
          {data.screenshots.length > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded bg-muted px-1.5 py-0.5 text-muted-foreground tabular-nums">
              <Images aria-hidden className="size-3 shrink-0" />
              {data.screenshots.length}
            </span>
          )}
          {data.pr && (
            <a
              href={data.pr.url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-0.5 rounded bg-primary-soft px-1.5 py-0.5 font-medium text-primary-ink transition-colors hover:underline"
            >
              <GitMerge aria-hidden className="size-3 shrink-0" />
              PR #{data.pr.number}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

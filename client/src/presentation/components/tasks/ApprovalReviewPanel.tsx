import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns2,
  ExternalLink,
  GitBranch,
  GitMerge,
  Layers,
  Monitor,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/sonner';
import type { AcceptAndMergeTaskPrResult, MergePrMethod } from '@/application/approval/ApprovalSummaryRepository';
import type {
  ApprovalChecklistItem,
  ApprovalChecklistStatus,
  ApprovalScreenshotPair,
  ApprovalScreenshotViewport,
  ApprovalSummary as ApprovalSummaryData,
} from '@/domain/approval/ApprovalSummary';
import { useContainer } from '@/infrastructure/di/container';
import { cn } from '@/lib/utils';

type Props = {
  projectId: string;
  taskId: string;
  revision?: Date | string | number | null;
  canApprove: boolean;
  onAccept?: () => Promise<void>;
  onReject?: () => void;
  onAcceptedAndMerged?: (result: AcceptAndMergeTaskPrResult) => void;
  className?: string;
};

type CompareMode = 'side-by-side' | 'toggle';

const STATUS_META: Record<
  ApprovalChecklistStatus,
  {
    readonly label: string;
    readonly badgeClass: string;
    readonly iconClass: string;
  }
> = {
  met: {
    label: 'Выполнено',
    badgeClass: 'bg-done-soft text-done-ink',
    iconClass: 'text-done',
  },
  partial: {
    label: 'Частично',
    badgeClass: 'bg-manual-soft text-manual-ink',
    iconClass: 'text-manual',
  },
  missing: {
    label: 'Не найдено',
    badgeClass: 'bg-destructive-soft text-destructive',
    iconClass: 'text-destructive',
  },
};

function ChecklistStatusIcon({ status }: { status: ApprovalChecklistStatus }): React.ReactElement {
  const cls = cn('size-4 shrink-0', STATUS_META[status].iconClass);
  if (status === 'met') return <CheckCircle2 aria-hidden className={cls} />;
  if (status === 'partial') return <AlertTriangle aria-hidden className={cls} />;
  return <XCircle aria-hidden className={cls} />;
}

export function ApprovalReviewPanel({
  projectId,
  taskId,
  revision,
  canApprove,
  onAccept,
  onReject,
  onAcceptedAndMerged,
  className,
}: Props): React.ReactElement {
  const { loadApprovalSummary, acceptAndMergeTaskPr } = useContainer();
  const revisionKey = revision == null ? null : String(new Date(revision).getTime());
  const requestId = `${projectId}/${taskId}@${revisionKey ?? ''}`;
  const cached = loadApprovalSummary.peek({ projectId, taskId, revision: revisionKey });

  const [loaded, setLoaded] = useState<{ id: string; data: ApprovalSummaryData } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const data = cached !== undefined ? cached : loaded?.id === requestId ? loaded.data : null;
  const loading = data === null && !loadFailed;

  // Развёрнутые пункты чек-листа (по умолчанию открываем проблемные — partial/missing).
  const [expandedRows, setExpandedRows] = useState<ReadonlySet<number>>(() => new Set());
  const [expandedInitializedFor, setExpandedInitializedFor] = useState<string | null>(null);

  // Состояние просмотрщика скриншотов «до/после».
  const [viewport, setViewport] = useState<ApprovalScreenshotViewport>('desktop');
  const [compareMode, setCompareMode] = useState<CompareMode>('side-by-side');
  const [activeSide, setActiveSide] = useState<'before' | 'after'>('after');
  const [pairIndex, setPairIndex] = useState(0);
  const [zoomImage, setZoomImage] = useState<{ url: string; title: string } | null>(null);

  // Действия приёмки.
  const [accepting, setAccepting] = useState(false);
  const [confirmingMerge, setConfirmingMerge] = useState(false);
  const [mergeMethod, setMergeMethod] = useState<MergePrMethod>('squash');
  const [merging, setMerging] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
    setConfirmingMerge(false);
    if (cached !== undefined) return;
    let alive = true;
    loadApprovalSummary.execute({ projectId, taskId, revision: revisionKey }).then(
      (result) => {
        if (alive) setLoaded({ id: requestId, data: result });
      },
      () => {
        if (alive) setLoadFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [cached, loadApprovalSummary, projectId, taskId, revisionKey, requestId]);

  // При первом получении чек-листа автоматически раскрываем пункты со статусом partial/missing.
  useEffect(() => {
    if (!data || expandedInitializedFor === requestId) return;
    const autoOpen = new Set<number>();
    data.checklist.forEach((item, index) => {
      if (item.status !== 'met' && item.evidence) autoOpen.add(index);
    });
    setExpandedRows(autoOpen);
    setExpandedInitializedFor(requestId);
  }, [data, expandedInitializedFor, requestId]);

  const desktopPairs = useMemo(
    () => (data?.screenshots ?? []).filter((s) => s.viewport === 'desktop'),
    [data?.screenshots],
  );
  const mobilePairs = useMemo(
    () => (data?.screenshots ?? []).filter((s) => s.viewport === 'mobile'),
    [data?.screenshots],
  );

  // Если выбранный вьюпорт пуст, автоматически переключаемся на тот, где есть скриншоты.
  const effectiveViewport: ApprovalScreenshotViewport =
    viewport === 'desktop'
      ? desktopPairs.length > 0
        ? 'desktop'
        : mobilePairs.length > 0
          ? 'mobile'
          : 'desktop'
      : mobilePairs.length > 0
        ? 'mobile'
        : desktopPairs.length > 0
          ? 'desktop'
          : 'mobile';

  const activePairs = effectiveViewport === 'mobile' ? mobilePairs : desktopPairs;
  const safePairIndex = activePairs.length > 0 ? Math.min(pairIndex, activePairs.length - 1) : 0;
  const currentPair: ApprovalScreenshotPair | null = activePairs[safePairIndex] ?? null;

  const checklist = data?.checklist ?? [];
  const metCount = checklist.filter((item) => item.status === 'met').length;
  const hasEvidenceRows = checklist.some((item) => item.evidence.length > 0);
  const allExpanded =
    hasEvidenceRows &&
    checklist.every((item, idx) => !item.evidence || expandedRows.has(idx));

  const pr = data?.pr ?? null;
  const prCanMerge = pr !== null && pr.state !== 'closed' && pr.state !== 'merged';
  const busy = accepting || merging;

  const toggleRow = (index: number): void => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleAllRows = (): void => {
    if (allExpanded) {
      setExpandedRows(new Set());
      return;
    }
    const all = new Set<number>();
    checklist.forEach((item, idx) => {
      if (item.evidence) all.add(idx);
    });
    setExpandedRows(all);
  };

  const handleAccept = async (): Promise<void> => {
    if (!onAccept || busy) return;
    setAccepting(true);
    try {
      await onAccept();
    } catch (err) {
      toast.error(`Не удалось принять: ${(err as Error).message}`);
    } finally {
      setAccepting(false);
    }
  };

  const handleAcceptAndMerge = async (): Promise<void> => {
    if (!pr || busy) return;
    setMerging(true);
    try {
      const result = await acceptAndMergeTaskPr.execute({
        projectId,
        taskId,
        prNumber: pr.number,
        mergeMethod,
      });
      toast.success(`Задача принята, PR #${result.pr.number} смержен`);
      setConfirmingMerge(false);
      onAcceptedAndMerged?.(result);
    } catch (err) {
      toast.error((err as Error).message || 'Не удалось смержить PR');
    } finally {
      setMerging(false);
    }
  };

  return (
    <section
      aria-label="Проверка на утверждении"
      data-pf-approval-review-panel
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-border bg-panel p-3 text-ui',
        className,
      )}
    >
      {/* Шапка панели приёмки */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="pf-tag pf-tone-approval inline-flex items-center gap-1 text-xs font-semibold">
            <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-approval" />
            На утверждении
          </span>
          {checklist.length > 0 && (
            <span
              className={cn(
                'inline-flex items-center rounded-md px-1.5 py-0.5 text-2xs font-medium tabular-nums',
                metCount === checklist.length
                  ? 'bg-done-soft text-done-ink'
                  : 'bg-manual-soft text-manual-ink',
              )}
            >
              Выполнено {metCount} из {checklist.length}
            </span>
          )}
        </div>

        {pr && (
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={pr.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-2xs font-medium text-primary-ink transition-colors hover:bg-hover"
            >
              <GitMerge aria-hidden className="size-3 shrink-0" />
              <span>PR #{pr.number}</span>
              {pr.branch && (
                <span className="hidden max-w-[140px] items-center gap-0.5 truncate text-muted-foreground sm:inline-flex">
                  <GitBranch aria-hidden className="size-2.5 shrink-0" />
                  <span className="truncate">{pr.branch}</span>
                </span>
              )}
              <ExternalLink aria-hidden className="size-3 shrink-0" />
            </a>
            {pr.state === 'merged' && (
              <span className="rounded-md bg-done-soft px-1.5 py-0.5 text-2xs font-medium text-done-ink">
                Смержен
              </span>
            )}
            {pr.state === 'closed' && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">
                Закрыт
              </span>
            )}
            {pr.state === 'open' && pr.mergeable === false && (
              <span className="rounded-md bg-destructive-soft px-1.5 py-0.5 text-2xs font-medium text-destructive">
                Конфликт слияния
              </span>
            )}
          </div>
        )}
      </div>

      {/* Скелетон на время первичной загрузки */}
      {loading && (
        <div className="flex flex-col gap-2" data-pf-approval-review="loading">
          <div className="flex items-center gap-1.5 text-meta text-muted-foreground">
            <Sparkles aria-hidden className="size-3.5 shrink-0 text-primary" />
            <span>Проверяем требования по изменениям…</span>
          </div>
          <Skeleton className="h-3 w-5/6 rounded-sm" />
          <Skeleton className="h-3 w-2/3 rounded-sm" />
        </div>
      )}

      {/* Короткая ИИ-сводка */}
      {data?.summary && (
        <div className="flex items-start gap-2 rounded-lg bg-card px-3 py-2 text-meta leading-snug text-foreground">
          <Sparkles aria-hidden className="mbs-0.5 size-3.5 shrink-0 text-primary" />
          <p className="min-w-0 flex-1 whitespace-pre-line">{data.summary}</p>
        </div>
      )}

      {/* Интерактивный ИИ-чек-лист требований против диффа */}
      {checklist.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-2xs font-semibold text-muted-foreground">
              Проверка требований по диффу
            </h4>
            {hasEvidenceRows && (
              <button
                type="button"
                onClick={toggleAllRows}
                className="text-2xs font-medium text-primary-ink transition-colors hover:underline"
              >
                {allExpanded ? 'Свернуть детали' : 'Показать все детали'}
              </button>
            )}
          </div>

          <ul className="flex flex-col gap-1" aria-label="Чек-лист проверки требований">
            {checklist.map((item, index) => (
              <ChecklistRow
                key={`${index}-${item.requirement}`}
                item={item}
                expanded={expandedRows.has(index)}
                onToggle={() => toggleRow(index)}
              />
            ))}
          </ul>
        </div>
      )}

      {/* Просмотрщик скриншотов «До / После» (Десктоп + Мобильный) */}
      {(desktopPairs.length > 0 || mobilePairs.length > 0) && currentPair && (
        <div className="flex flex-col gap-2 border-bs border-border pbs-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-2xs font-semibold text-muted-foreground">
              Сравнение скриншотов «До / После»
            </h4>
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Переключатель вьюпорта: Десктоп / Мобильный */}
              <div
                role="group"
                aria-label="Экран просмотра"
                className="inline-flex items-center rounded-md border border-border bg-card p-0.5"
              >
                <button
                  type="button"
                  disabled={desktopPairs.length === 0}
                  aria-pressed={effectiveViewport === 'desktop'}
                  onClick={() => {
                    setViewport('desktop');
                    setPairIndex(0);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    effectiveViewport === 'desktop'
                      ? 'bg-primary-soft text-primary-ink'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Monitor aria-hidden className="size-3" />
                  <span>Десктоп</span>
                  {desktopPairs.length > 0 && (
                    <span className="tabular-nums opacity-75">{desktopPairs.length}</span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={mobilePairs.length === 0}
                  aria-pressed={effectiveViewport === 'mobile'}
                  onClick={() => {
                    setViewport('mobile');
                    setPairIndex(0);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    effectiveViewport === 'mobile'
                      ? 'bg-primary-soft text-primary-ink'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Smartphone aria-hidden className="size-3" />
                  <span>Мобильный</span>
                  {mobilePairs.length > 0 && (
                    <span className="tabular-nums opacity-75">{mobilePairs.length}</span>
                  )}
                </button>
              </div>

              {/* Режим сравнения: Рядом / Переключение */}
              <div
                role="group"
                aria-label="Режим сравнения"
                className="inline-flex items-center rounded-md border border-border bg-card p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={compareMode === 'side-by-side'}
                  onClick={() => setCompareMode('side-by-side')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-2xs font-medium transition-colors',
                    compareMode === 'side-by-side'
                      ? 'bg-primary-soft text-primary-ink'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Columns2 aria-hidden className="size-3" />
                  <span>Рядом</span>
                </button>
                <button
                  type="button"
                  aria-pressed={compareMode === 'toggle'}
                  onClick={() => setCompareMode('toggle')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 text-2xs font-medium transition-colors',
                    compareMode === 'toggle'
                      ? 'bg-primary-soft text-primary-ink'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Layers aria-hidden className="size-3" />
                  <span>Переключение</span>
                </button>
              </div>
            </div>
          </div>

          {/* Выбор конкретной пары, если их больше одной */}
          {activePairs.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {activePairs.map((pair, idx) => (
                <button
                  key={`${pair.label}-${idx}`}
                  type="button"
                  onClick={() => setPairIndex(idx)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-2xs font-medium transition-colors',
                    idx === safePairIndex
                      ? 'bg-primary-soft text-primary-ink'
                      : 'bg-card text-muted-foreground hover:bg-hover hover:text-foreground',
                  )}
                >
                  {pair.label}
                </button>
              ))}
            </div>
          )}

          {compareMode === 'side-by-side' ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <ScreenshotFrame
                badge="До"
                badgeTone="muted"
                url={currentPair.beforeUrl}
                alt={`${currentPair.label} — до изменений`}
                mobile={effectiveViewport === 'mobile'}
                onZoom={(url) => setZoomImage({ url, title: `${currentPair.label} — До` })}
              />
              <ScreenshotFrame
                badge="После"
                badgeTone="done"
                url={currentPair.afterUrl}
                alt={`${currentPair.label} — после изменений`}
                mobile={effectiveViewport === 'mobile'}
                onZoom={(url) => setZoomImage({ url, title: `${currentPair.label} — После` })}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!currentPair.beforeUrl}
                  aria-pressed={activeSide === 'before'}
                  onClick={() => setActiveSide('before')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    activeSide === 'before'
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  До
                </button>
                <button
                  type="button"
                  disabled={!currentPair.afterUrl}
                  aria-pressed={activeSide === 'after'}
                  onClick={() => setActiveSide('after')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-2xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    activeSide === 'after'
                      ? 'bg-done-soft text-done-ink'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  После
                </button>
              </div>
              {(() => {
                const showAfter =
                  activeSide === 'after' ? Boolean(currentPair.afterUrl) : !currentPair.beforeUrl;
                const url = showAfter ? currentPair.afterUrl : currentPair.beforeUrl;
                return (
                  <ScreenshotFrame
                    badge={showAfter ? 'После' : 'До'}
                    badgeTone={showAfter ? 'done' : 'muted'}
                    url={url}
                    alt={`${currentPair.label} — ${showAfter ? 'после изменений' : 'до изменений'}`}
                    mobile={effectiveViewport === 'mobile'}
                    onZoom={(imgUrl) =>
                      setZoomImage({ url: imgUrl, title: `${currentPair.label} — ${showAfter ? 'После' : 'До'}` })
                    }
                  />
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Панель действий руководителя */}
      {canApprove && (
        <div className="flex flex-col gap-2 border-bs border-border pbs-2.5">
          {confirmingMerge && pr && prCanMerge ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card p-2">
              <div className="flex flex-wrap items-center gap-2 text-meta">
                <span className="font-medium text-foreground">
                  Смержить PR #{pr.number} и закрыть задачу?
                </span>
                <div
                  role="group"
                  aria-label="Способ слияния"
                  className="inline-flex items-center rounded-md border border-border bg-panel p-0.5"
                >
                  {/* i18n-ignore */}
                  {(['squash', 'merge'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      disabled={merging}
                      aria-pressed={mergeMethod === method}
                      onClick={() => setMergeMethod(method)}
                      className={cn(
                        'rounded px-2 py-0.5 text-2xs font-medium transition-colors',
                        mergeMethod === method
                          ? 'bg-card text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {/* i18n-ignore */}
                      {method === 'squash' ? 'Squash' : 'Merge'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={merging}
                  onClick={() => setConfirmingMerge(false)}
                >
                  Отмена
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  loading={merging}
                  onClick={() => void handleAcceptAndMerge()}
                  className="gap-1.5"
                >
                  <GitMerge aria-hidden className="size-3.5" />
                  Подтвердить слияние
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {pr && prCanMerge && (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={busy || pr.mergeable === false}
                    onClick={() => setConfirmingMerge(true)}
                    className="gap-1.5"
                    title={
                      pr.mergeable === false
                        ? 'В PR есть конфликты слияния — сначала разрешите их на GitHub'
                        : `Смержить PR #${pr.number} и принять задачу`
                    }
                  >
                    <GitMerge aria-hidden className="size-3.5" />
                    Принять и смержить PR #{pr.number}
                  </Button>
                )}

                {onAccept && (
                  <Button
                    type="button"
                    variant="accept"
                    size="sm"
                    loading={accepting}
                    disabled={busy}
                    onClick={() => void handleAccept()}
                    className="gap-1.5"
                  >
                    <Check aria-hidden className="size-3.5" />
                    Принять
                  </Button>
                )}

                {onReject && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={onReject}
                    className="gap-1.5"
                  >
                    <RotateCcw aria-hidden className="size-3.5" />
                    На доработку
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Просмотр скриншота в полном размере */}
      <Dialog open={zoomImage !== null} onOpenChange={(open) => !open && setZoomImage(null)}>
        <DialogContent className="max-w-[min(94vw,64rem)]">
          <DialogHeader>
            <DialogTitle>{zoomImage?.title}</DialogTitle>
          </DialogHeader>
          {zoomImage && (
            <div className="flex max-h-[75dvh] items-center justify-center overflow-auto rounded-lg bg-muted p-2">
              <img
                src={zoomImage.url}
                alt={zoomImage.title}
                className="max-h-[70dvh] w-auto max-w-full rounded object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ChecklistRow({
  item,
  expanded,
  onToggle,
}: {
  item: ApprovalChecklistItem;
  expanded: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const meta = STATUS_META[item.status];
  const hasEvidence = item.evidence.length > 0;

  return (
    <li className="rounded-lg bg-card">
      <button
        type="button"
        disabled={!hasEvidence}
        aria-expanded={hasEvidence ? expanded : undefined}
        onClick={hasEvidence ? onToggle : undefined}
        className={cn(
          'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-start text-meta transition-colors',
          hasEvidence && 'hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        <span className="mbs-0.5">
          <ChecklistStatusIcon status={item.status} />
        </span>
        <span className="min-w-0 flex-1 font-medium text-foreground">{item.requirement}</span>
        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-2xs font-medium', meta.badgeClass)}>
          {meta.label}
        </span>
        {hasEvidence && (
          <ChevronDown
            aria-hidden
            className={cn(
              'mbs-0.5 size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-150',
              expanded && 'rotate-180',
            )}
          />
        )}
      </button>
      {hasEvidence && expanded && (
        <p className="border-bs border-border px-2.5 py-1.5 ps-8 text-2xs leading-relaxed text-muted-foreground">
          {item.evidence}
        </p>
      )}
    </li>
  );
}

function ScreenshotFrame({
  badge,
  badgeTone,
  url,
  alt,
  mobile,
  onZoom,
}: {
  badge: string;
  badgeTone: 'muted' | 'done';
  url: string | null;
  alt: string;
  mobile: boolean;
  onZoom: (url: string) => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-be border-border px-2.5 py-1">
        <span
          className={cn(
            'rounded px-1.5 py-0.5 text-2xs font-semibold',
            badgeTone === 'done' ? 'bg-done-soft text-done-ink' : 'bg-muted text-muted-foreground',
          )}
        >
          {badge}
        </span>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-2xs text-primary-ink transition-colors hover:underline"
          >
            Открыть
          </a>
        )}
      </div>
      {url ? (
        <button
          type="button"
          onClick={() => onZoom(url)}
          aria-label={`Увеличить скриншот: ${alt}`}
          className="flex items-center justify-center bg-muted p-2 transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img
            src={url}
            alt={alt}
            loading="lazy"
            className={cn(
              'rounded object-contain',
              mobile ? 'max-h-72 max-w-[180px]' : 'max-h-56 w-full',
            )}
          />
        </button>
      ) : (
        <div className="flex h-36 items-center justify-center px-3 text-center text-2xs text-muted-foreground">
          Скриншот отсутствует
        </div>
      )}
    </div>
  );
}

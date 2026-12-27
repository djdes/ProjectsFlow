import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronDown,
  Clock,
  DollarSign,
  FolderGit2,
  GitBranch,
  Layers,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import {
  computeIdeaPlanTotals,
  groupIdeaPlanIntoWaves,
  pruneIdeaPlanSelection,
  type IdeaPlanNode,
  type IdeaPlanPriority,
  type IdeaPlanResult,
  type IdeaPlanRunMode,
  type IdeaPlanTaskType,
} from '@/domain/ai-planner/IdeaPlan';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { RUN_MODE_META, TASK_PRIORITIES, TASK_TYPE_LABEL } from '@/domain/task/Task';
import { useContainer } from '@/infrastructure/di/container';
import { HttpError } from '@/lib/HttpError';
import { plural } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';

type Props = {
  readonly projectId: string;
  readonly projectName?: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
};

type Phase = 'input' | 'planning' | 'preview' | 'applying' | 'error';

type EditableNode = IdeaPlanNode & {
  readonly include: boolean;
};

const GRANULARITY_OPTIONS = [
  { maxTasks: 5, label: 'Компактно (3–5)' },
  { maxTasks: 8, label: 'Стандартно (5–8)' },
  { maxTasks: 12, label: 'Подробно (8–12)' },
] as const;

const PLANNING_STAGES = [
  'Изучаем структуру репозитория и базу знаний…',
  'Декомпозируем идею на независимые волны и задачи…',
  'Проверяем граф зависимостей и оцениваем трудозатраты…',
] as const;

function formatDuration(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `~${mins} мин`;
  if (mins === 0) return `~${hours} ч`;
  return `~${hours} ч ${mins} мин`;
}

function formatUsd(cost: number): string {
  return `~$${cost.toFixed(2)}`;
}

function browserSupportsAudioRecording(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function IdeaPlanDialog({
  projectId,
  projectName,
  open,
  onOpenChange,
}: Props): React.ReactElement {
  const { ideaPlannerRepository } = useContainer();
  const ideaFieldId = useId();
  const notesFieldId = useId();

  const [phase, setPhase] = useState<Phase>('input');
  const [ideaText, setIdeaText] = useState('');
  const [contextNotes, setContextNotes] = useState('');
  const [maxTasks, setMaxTasks] = useState<number>(8);
  const [plan, setPlan] = useState<IdeaPlanResult | null>(null);
  const [rows, setRows] = useState<EditableNode[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);

  // Voice transcription state (optional: shown only when server + browser support it).
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!open || !browserSupportsAudioRecording()) return;
    let cancelled = false;
    void ideaPlannerRepository.getVoiceStatus().then((status) => {
      if (!cancelled) setVoiceAvailable(status.enabled);
    });
    return () => {
      cancelled = true;
    };
  }, [open, ideaPlannerRepository]);

  useEffect(() => {
    if (phase !== 'planning') {
      setElapsedSec(0);
      return;
    }
    setElapsedSec(0);
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (!recording) {
      setRecordingSec(0);
      return;
    }
    setRecordingSec(0);
    const timer = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  const stopMediaTracks = (): void => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      stopMediaTracks();
    };
  }, []);

  const stopRecordingAndTranscribe = (): void => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.stop();
    setRecording(false);
  };

  const startRecording = async (): Promise<void> => {
    if (!browserSupportsAudioRecording() || recording || transcribing) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        stopMediaTracks();
        const type = recorder.mimeType || 'audio/webm';
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size === 0) return;

        setTranscribing(true);
        void ideaPlannerRepository
          .transcribeVoice(blob, `idea.${ext}`)
          .then((transcript) => {
            if (!transcript) {
              toast.info('Речь не распознана — попробуйте сказать чуть громче');
              return;
            }
            setIdeaText((prev) => (prev.trim() ? `${prev.trim()}\n${transcript}` : transcript));
            toast.success('Голос расшифрован и добавлен в идею');
          })
          .catch((err: unknown) => {
            toast.error(err instanceof Error ? err.message : 'Не удалось расшифровать запись');
          })
          .finally(() => {
            setTranscribing(false);
          });
      };

      recorder.start();
      setRecording(true);
    } catch {
      stopMediaTracks();
      toast.error('Нет доступа к микрофону. Разрешите запись в браузере.');
    }
  };

  const closeDialog = (): void => {
    if (phase === 'applying') return;
    reqIdRef.current += 1;
    if (recording) stopRecordingAndTranscribe();
    stopMediaTracks();
    onOpenChange(false);
    // Reset transient errors/loading while preserving draft text if user closed accidentally.
    if (phase === 'planning' || phase === 'error') {
      setPhase('input');
      setErrorMessage('');
    }
  };

  const runPlanner = async (): Promise<void> => {
    const trimmedIdea = ideaText.trim();
    if (!trimmedIdea) return;
    const reqId = ++reqIdRef.current;
    setErrorMessage('');
    setPhase('planning');

    try {
      const result = await ideaPlannerRepository.planIdea(projectId, {
        ideaText: trimmedIdea,
        contextNotes: contextNotes.trim() || undefined,
        maxTasks,
      });
      if (reqId !== reqIdRef.current) return;
      setPlan(result);
      setRows(result.nodes.map((node) => ({ ...node, include: true })));
      setExpanded({});
      setPhase('preview');
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      const msg =
        err instanceof HttpError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Не удалось построить план задач';
      setErrorMessage(msg);
      setPhase('error');
    }
  };

  const includedRows = useMemo(() => rows.filter((r) => r.include), [rows]);
  const includedIds = useMemo(() => new Set(includedRows.map((r) => r.tempId)), [includedRows]);
  const waves = useMemo(() => groupIdeaPlanIntoWaves(rows), [rows]);
  const includedTotals = useMemo(() => computeIdeaPlanTotals(includedRows), [includedRows]);
  const rowTitleById = useMemo(
    () => new Map(rows.map((r) => [r.tempId, r.title.trim() || r.tempId])),
    [rows],
  );
  const rootSelectedCount = useMemo(() => {
    const pruned = pruneIdeaPlanSelection(rows, includedIds);
    return pruned.filter((node) => node.dependsOnTempIds.length === 0).length;
  }, [rows, includedIds]);

  const updateRow = (tempId: string, patch: Partial<EditableNode>): void => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  };

  const toggleExpand = (tempId: string): void => {
    setExpanded((prev) => ({ ...prev, [tempId]: !prev[tempId] }));
  };

  const applyPlan = async (autoStartRoots: boolean): Promise<void> => {
    if (!plan || includedRows.length === 0) return;
    const prunedNodes = pruneIdeaPlanSelection(rows, includedIds).map((node) => ({
      ...node,
      title: node.title.trim() || node.tempId,
    }));
    if (prunedNodes.length === 0) return;

    setPhase('applying');
    try {
      const applied = await ideaPlannerRepository.applyPlan(projectId, {
        summary: plan.summary,
        nodes: prunedNodes,
        autoStartRoots,
      });

      window.dispatchEvent(new CustomEvent('pf:task-changed', { detail: { projectId } }));

      if (autoStartRoots && applied.startedRootsCount > 0) {
        toast.success(
          `Создано ${applied.totalCreated} ${plural(applied.totalCreated, 'задача', 'задачи', 'задач')}, в работу запущено ${applied.startedRootsCount}`,
        );
      } else {
        toast.success(
          `Создано ${applied.totalCreated} ${plural(applied.totalCreated, 'задача', 'задачи', 'задач')} по плану`,
        );
      }

      setPhase('input');
      setIdeaText('');
      setContextNotes('');
      setPlan(null);
      setRows([]);
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof HttpError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Не удалось создать задачи по плану';
      toast.error(msg);
      setPhase('preview');
    }
  };

  const planningStageIndex = Math.min(PLANNING_STAGES.length - 1, Math.floor(elapsedSec / 6));

  const headerTitle =
    phase === 'planning'
      ? 'Строим граф задач…'
      : phase === 'preview'
        ? 'План реализации с графом задач'
        : phase === 'applying'
          ? 'Создаём задачи на доске…'
          : phase === 'error'
            ? 'Не удалось построить план'
            : 'Идея → план с графом задач';

  const headerHint =
    phase === 'planning'
      ? 'Анализируем репозиторий, разбиваем идею на волны и проверяем зависимости.'
      : phase === 'preview'
        ? 'Отредактируйте названия, приоритеты и состав задач перед созданием на доске.'
        : phase === 'applying'
          ? 'Создаём задачи в топологическом порядке и связываем зависимости…'
          : phase === 'error'
            ? 'Ваша идея сохранена — можно уточнить текст или повторить попытку.'
            : projectName
              ? `Опишите фичу или задачу для «${projectName}» — AI разложит её на волны с оценкой времени и стоимости.`
              : 'Опишите фичу или задачу — AI разложит её на волны с зависимостями, оценкой времени и стоимости.';

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDialog();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="flex flex-col gap-0 overflow-clip rounded-none p-0 max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none sm:max-h-[90dvh] sm:max-w-4xl sm:rounded-lg">
        {/* HEADER */}
        <div className="flex shrink-0 items-start gap-2.5 border-be border-border px-4 py-3 pe-12">
          <span className="mbs-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-primary-soft text-primary-ink">
            <GitBranch className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base font-semibold leading-tight">
              {headerTitle}
            </DialogTitle>
            <DialogDescription className="mbs-0.5 line-clamp-2 text-xs leading-snug">
              {headerHint}
            </DialogDescription>
          </div>
          {(phase === 'planning' || phase === 'applying') && (
            <Loader2 className="mbs-1 size-4 shrink-0 motion-safe:animate-spin text-primary" />
          )}
        </div>

        {/* BODY */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
          {phase === 'input' && (
            <div className="flex flex-col gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={ideaFieldId} className="text-xs font-medium text-foreground">
                    Опишите идею или фичу
                  </label>
                  {voiceAvailable && (
                    <Button
                      type="button"
                      variant={recording ? 'destructive' : 'outline'}
                      size="sm"
                      disabled={transcribing}
                      onClick={() => (recording ? stopRecordingAndTranscribe() : void startRecording())}
                      className="h-7 gap-1.5 px-2.5 text-xs"
                    >
                      {transcribing ? (
                        <>
                          <Loader2 className="size-3.5 motion-safe:animate-spin" />
                          Расшифровка…
                        </>
                      ) : recording ? (
                        <>
                          <Square className="size-3 fill-current" />
                          Стоп ({recordingSec} с)
                        </>
                      ) : (
                        <>
                          <Mic className="size-3.5" />
                          Голос
                        </>
                      )}
                    </Button>
                  )}
                </div>
                <textarea
                  id={ideaFieldId}
                  autoFocus
                  rows={6}
                  value={ideaText}
                  onChange={(e) => setIdeaText(e.target.value)}
                  placeholder="Например: сделать экран аналитики скорости команды с фильтрами по спринтам, графиком времени закрытия задач, экспортом в CSV и тестами API…"
                  className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor={notesFieldId} className="text-xs font-medium text-foreground">
                    Ограничения и заметки (необязательно)
                  </label>
                  <input
                    id={notesFieldId}
                    type="text"
                    value={contextNotes}
                    onChange={(e) => setContextNotes(e.target.value)}
                    placeholder="Например: без новых миграций БД, приоритет мобильной версии"
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-foreground">
                    Детализация графа
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-panel p-1">
                    {GRANULARITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.maxTasks}
                        type="button"
                        onClick={() => setMaxTasks(opt.maxTasks)}
                        className={cn(
                          'rounded-md px-2 py-1.5 text-2xs font-medium transition-[color,background-color,box-shadow]',
                          maxTasks === opt.maxTasks
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-lg bg-panel px-3 py-2.5 text-xs text-muted-foreground">
                <FolderGit2 className="mbs-0.5 size-4 shrink-0 text-primary-ink" />
                <p className="leading-relaxed">
                  Если к проекту подключён GitHub-репозиторий или база знаний, планировщик
                  автоматически учтёт реальную структуру кода и соглашения проекта.
                </p>
              </div>
            </div>
          )}

          {phase === 'planning' && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-12 text-center">
              <div className="relative">
                <span className="absolute inset-0 rounded-full bg-primary/20 motion-safe:animate-ping" />
                <span className="relative grid size-14 place-items-center rounded-full bg-primary-soft text-primary-ink">
                  <Sparkles className="size-7 motion-safe:animate-pulse" />
                </span>
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-foreground">
                  {PLANNING_STAGES[planningStageIndex]}
                </p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  Прошло {elapsedSec} с · обычно занимает 10–35 секунд
                </p>
              </div>
              <div className="flex flex-col gap-1.5 text-start">
                {PLANNING_STAGES.map((stage, idx) => (
                  <div
                    key={stage}
                    className={cn(
                      'flex items-center gap-2 text-xs transition-colors',
                      idx < planningStageIndex
                        ? 'text-foreground'
                        : idx === planningStageIndex
                          ? 'font-medium text-primary-ink'
                          : 'text-muted-foreground/60',
                    )}
                  >
                    {idx < planningStageIndex ? (
                      <Check className="size-3.5 shrink-0 text-done-ink" />
                    ) : idx === planningStageIndex ? (
                      <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" />
                    ) : (
                      <span className="size-3.5 shrink-0 rounded-full border border-border" />
                    )}
                    <span>{stage}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {phase === 'applying' && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="size-8 motion-safe:animate-spin text-primary" />
              <p className="text-sm font-medium text-foreground">
                Создаём {includedRows.length}{' '}
                {plural(includedRows.length, 'задачу', 'задачи', 'задач')} в топологическом порядке…
              </p>
              <p className="text-xs text-muted-foreground">
                Связываем идентификаторы зависимостей и раскладываем карточки по колонкам.
              </p>
            </div>
          )}

          {phase === 'error' && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center">
              <span className="grid size-14 place-items-center rounded-full bg-destructive/10 text-destructive">
                <X className="size-7" />
              </span>
              <p className="text-sm font-semibold text-foreground">Не удалось построить план</p>
              <p className="max-w-md text-xs text-muted-foreground">{errorMessage}</p>
            </div>
          )}

          {phase === 'preview' && plan && (
            <div className="flex flex-col gap-4">
              {/* Summary & Metrics bar */}
              <div className="rounded-xl border border-border bg-panel p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm font-medium leading-snug text-foreground">
                    {plan.summary}
                  </p>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium',
                      plan.repoContextUsed
                        ? 'bg-primary-soft text-primary-ink'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <FolderGit2 className="size-3" />
                    {plan.repoContextUsed ? 'Контекст репо учтён' : 'Без контекста репо'}
                  </span>
                </div>

                <div className="mbs-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 font-medium text-foreground">
                    <Check className="size-3.5 text-primary-ink" />
                    Выбрано {includedRows.length} из {rows.length}{' '}
                    {plural(rows.length, 'задачи', 'задач', 'задач')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 text-muted-foreground">
                    <Layers className="size-3.5" />
                    {waves.length} {plural(waves.length, 'волна', 'волны', 'волн')}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 tabular-nums text-muted-foreground">
                    <Clock className="size-3.5" />
                    {formatDuration(includedTotals.totalEstimatedMinutes)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-2.5 py-1 font-medium tabular-nums text-foreground">
                    <DollarSign className="size-3.5 text-primary-ink" />
                    {formatUsd(includedTotals.totalEstimatedCostUsd)}
                  </span>
                </div>
              </div>

              {/* Layered DAG Preview by Execution Wave */}
              <div className="flex flex-col gap-3">
                {waves.map((wave, idx) => {
                  const waveNumber = wave.waveIndex + 1;
                  const activeInWave = wave.nodes.filter((n) => n.include).length;
                  return (
                    <div key={wave.waveIndex} className="flex flex-col gap-2">
                      {idx > 0 && (
                        <div className="flex items-center justify-center gap-1.5 py-0.5 text-2xs text-muted-foreground">
                          <ArrowDown className="size-3.5" />
                          <span>После завершения задач предыдущей волны</span>
                        </div>
                      )}

                      <section className="rounded-xl border border-border bg-card p-3">
                        <div className="mbe-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 items-center rounded-full bg-primary-soft px-2 text-2xs font-semibold text-primary-ink">
                              Волна {waveNumber}
                            </span>
                            <span className="text-xs font-medium text-muted-foreground">
                              {wave.waveIndex === 0
                                ? 'Стартовые задачи — можно запускать параллельно'
                                : 'Зависимые задачи — выполняются после блокеров'}
                            </span>
                          </div>
                          <span className="text-2xs tabular-nums text-muted-foreground">
                            {activeInWave}/{wave.nodes.length}{' '}
                            {plural(wave.nodes.length, 'задача', 'задачи', 'задач')}
                          </span>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {wave.nodes.map((row) => {
                            const isExpanded = Boolean(expanded[row.tempId]);
                            const missingDeps = row.dependsOnTempIds.filter((dep) => !includedIds.has(dep));
                            const prioMeta = PRIORITY_META[row.priority];

                            return (
                              <div
                                key={row.tempId}
                                className={cn(
                                  'flex flex-col gap-2 rounded-lg border border-border border-s-2 bg-background p-2.5 transition-opacity',
                                  prioMeta.border,
                                  !row.include && 'opacity-55',
                                )}
                              >
                                <div className="flex items-start gap-2">
                                  <Checkbox
                                    checked={row.include}
                                    onCheckedChange={(checked) =>
                                      updateRow(row.tempId, { include: checked === true })
                                    }
                                    aria-label={`Включить задачу «${row.title}»`}
                                    className="mbs-1"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <input
                                      type="text"
                                      value={row.title}
                                      onChange={(e) =>
                                        updateRow(row.tempId, { title: e.target.value })
                                      }
                                      aria-label="Название задачи"
                                      className="w-full rounded px-1 py-0.5 text-sm font-semibold text-foreground focus:bg-panel focus:outline-none focus:ring-1 focus:ring-ring"
                                    />
                                    <div className="mbs-1 flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                                      <span className="rounded bg-panel px-1.5 py-0.5 font-mono">
                                        {row.tempId}
                                      </span>
                                      <span className="tabular-nums">
                                        {formatDuration(row.estimatedMinutes)}
                                      </span>
                                      <span>·</span>
                                      <span className="tabular-nums font-medium text-foreground">
                                        {formatUsd(row.estimatedCostUsd)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Inline editable metadata */}
                                <div className="flex flex-wrap items-center gap-1.5 ps-6">
                                  <select
                                    aria-label="Приоритет задачи"
                                    value={row.priority}
                                    onChange={(e) =>
                                      updateRow(row.tempId, {
                                        priority: Number(e.target.value) as IdeaPlanPriority,
                                      })
                                    }
                                    className="h-6 cursor-pointer rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                                  >
                                    {TASK_PRIORITIES.map((p) => (
                                      <option key={p} value={p}>
                                        {PRIORITY_META[p].label}
                                      </option>
                                    ))}
                                  </select>

                                  <select
                                    aria-label="Тип задачи"
                                    value={row.taskType}
                                    onChange={(e) =>
                                      updateRow(row.tempId, {
                                        taskType: e.target.value as IdeaPlanTaskType,
                                      })
                                    }
                                    className="h-6 cursor-pointer rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                                  >
                                    <option value="feature">{TASK_TYPE_LABEL.feature}</option>
                                    <option value="bug">{TASK_TYPE_LABEL.bug}</option>
                                  </select>

                                  <select
                                    aria-label="Режим запуска воркера"
                                    value={row.runMode}
                                    onChange={(e) =>
                                      updateRow(row.tempId, {
                                        runMode: e.target.value as IdeaPlanRunMode,
                                      })
                                    }
                                    className="h-6 cursor-pointer rounded-md border border-border bg-background px-1.5 text-2xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                                  >
                                    <option value="quick">{RUN_MODE_META.quick.label}</option>
                                    <option value="full">{RUN_MODE_META.full.label}</option>
                                  </select>
                                </div>

                                {/* Dependencies chips */}
                                {row.dependsOnTempIds.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 ps-6">
                                    <span className="text-2xs text-muted-foreground">После:</span>
                                    {row.dependsOnTempIds.map((depId) => {
                                      const depIncluded = includedIds.has(depId);
                                      return (
                                        <span
                                          key={depId}
                                          className={cn(
                                            'inline-flex max-w-[14rem] items-center gap-1 truncate rounded-full px-2 py-0.5 text-2xs',
                                            depIncluded
                                              ? 'bg-panel text-foreground'
                                              : 'bg-destructive/10 text-destructive line-through',
                                          )}
                                          title={rowTitleById.get(depId) ?? depId}
                                        >
                                          <span className="font-mono opacity-70">{depId}</span>
                                          <span className="truncate">
                                            {rowTitleById.get(depId) ?? depId}
                                          </span>
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}

                                {row.include && missingDeps.length > 0 && (
                                  <div className="flex items-center gap-1.5 ps-6 text-2xs text-muted-foreground">
                                    <AlertTriangle className="size-3 shrink-0 text-destructive" />
                                    <span>
                                      Отключённые зависимости будут отвязаны при создании
                                    </span>
                                  </div>
                                )}

                                {/* Expandable description & acceptance criteria */}
                                <div className="ps-6">
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(row.tempId)}
                                    className="inline-flex items-center gap-1 text-2xs font-medium text-primary-ink hover:underline"
                                  >
                                    <ChevronDown
                                      className={cn(
                                        'size-3 motion-safe:transition-transform',
                                        isExpanded && 'rotate-180',
                                      )}
                                    />
                                    {isExpanded
                                      ? 'Скрыть детали'
                                      : `Описание и критерии (${row.acceptanceCriteria.length})`}
                                  </button>

                                  {isExpanded && (
                                    <div className="mbs-2 space-y-2 rounded-md bg-panel p-2.5 text-xs">
                                      {row.description && (
                                        <p className="whitespace-pre-wrap leading-relaxed text-foreground">
                                          {row.description}
                                        </p>
                                      )}
                                      {row.acceptanceCriteria.length > 0 && (
                                        <div className="space-y-1">
                                          <p className="text-2xs font-semibold text-muted-foreground">
                                            Критерии приёмки
                                          </p>
                                          <ul className="space-y-1 ps-4 text-xs text-foreground list-disc">
                                            {row.acceptanceCriteria.map((criterion) => (
                                              <li key={criterion}>{criterion}</li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-bs border-border px-4 py-3">
          {phase === 'input' && (
            <>
              <Button type="button" variant="ghost" onClick={closeDialog}>
                Отмена
              </Button>
              <Button
                type="button"
                disabled={!ideaText.trim() || recording || transcribing}
                onClick={() => void runPlanner()}
                className="gap-1.5"
              >
                <Sparkles className="size-4" />
                Построить план
              </Button>
            </>
          )}

          {phase === 'planning' && (
            <div className="flex w-full justify-end">
              <Button type="button" variant="ghost" onClick={closeDialog} className="gap-1.5">
                <X className="size-4" />
                Отмена
              </Button>
            </div>
          )}

          {phase === 'applying' && (
            <div className="flex w-full justify-end">
              <Button type="button" variant="ghost" disabled className="gap-1.5">
                <Loader2 className="size-4 motion-safe:animate-spin" />
                Создаём задачи…
              </Button>
            </div>
          )}

          {phase === 'error' && (
            <>
              <Button type="button" variant="ghost" onClick={() => setPhase('input')}>
                Изменить идею
              </Button>
              <Button type="button" onClick={() => void runPlanner()} className="gap-1.5">
                <RotateCcw className="size-4" />
                Повторить
              </Button>
            </>
          )}

          {phase === 'preview' && (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPhase('input')}
                className="gap-1.5"
              >
                <RotateCcw className="size-3.5" />
                Изменить идею
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={includedRows.length === 0}
                  onClick={() => void applyPlan(false)}
                  className="gap-1.5"
                >
                  <Check className="size-4" />
                  Создать задачи
                </Button>
                <Button
                  type="button"
                  disabled={includedRows.length === 0}
                  onClick={() => void applyPlan(true)}
                  className="gap-1.5"
                >
                  <Play className="size-3.5 fill-current" />
                  Создать и запустить первые задачи
                  {rootSelectedCount > 0 && (
                    <span className="rounded-full bg-primary-foreground/20 px-1.5 text-2xs font-semibold tabular-nums">
                      {rootSelectedCount}
                    </span>
                  )}
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

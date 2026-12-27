import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bug,
  Check,
  Clock,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useContainer } from '@/infrastructure/di/container';
import { HttpError } from '@/lib/HttpError';
import {
  INTAKE_TRACK_STEPS,
  intakeStatusLabel,
  intakeTrackStepIndex,
  type TrackedIntakeSubmission,
} from '@/domain/intake/IntakeForm';

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function IntakeTrackPage(): React.ReactElement {
  const { slug = '', token = '' } = useParams<{ slug: string; token: string }>();
  const { intakeRepository } = useContainer();

  const [submission, setSubmission] = useState<TrackedIntakeSubmission | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh: boolean): Promise<void> => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await intakeRepository.trackSubmission(slug, token);
        if (!res) {
          setNotFound(true);
          setSubmission(null);
        } else {
          setNotFound(false);
          setSubmission(res);
          document.title = `${res.title} — ${res.formTitle}`;
        }
      } catch (err) {
        setError(err instanceof HttpError ? err.message : 'Не удалось загрузить статус');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [slug, token, intakeRepository],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 motion-safe:animate-spin" />
          Загрузка статуса…
        </div>
      </div>
    );
  }

  if (notFound || !submission) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="max-w-md space-y-4 text-center">
          <h1 className="font-serif text-h1 font-semibold">Обращение не найдено</h1>
          <p className="text-sm text-muted-foreground">
            Проверьте ссылку отслеживания — возможно, обращение было удалено или адрес неполный.
          </p>
          {slug && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/f/${encodeURIComponent(slug)}`}>
                <ArrowLeft className="size-4" />
                Вернуться к форме
              </Link>
            </Button>
          )}
        </div>
      </div>
    );
  }

  const activeStep = intakeTrackStepIndex(submission.status);
  const isDone = submission.status === 'done';

  return (
    <div className="min-h-dvh bg-background px-4 py-8 text-foreground sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-xl space-y-4">
        <div className="rounded-lg border border-border bg-card p-5 shadow-card sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{submission.formTitle}</p>
              <h1 className="font-serif text-h1 font-semibold break-words">{submission.title}</h1>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={refreshing}
              onClick={() => void load(true)}
            >
              <RefreshCw className={`size-3.5 ${refreshing ? 'motion-safe:animate-spin' : ''}`} />
              Обновить
            </Button>
          </div>

          <div className="mbs-4 flex flex-wrap items-center gap-2">
            <span
              className={
                isDone
                  ? 'inline-flex items-center rounded-sm bg-done-soft px-2.5 py-1 text-xs font-medium text-done-ink'
                  : submission.status === 'awaiting_clarification' ||
                      submission.status === 'pending_approval'
                    ? 'inline-flex items-center rounded-sm bg-approval-soft px-2.5 py-1 text-xs font-medium text-approval-ink'
                    : 'inline-flex items-center rounded-sm bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary-ink'
              }
            >
              {intakeStatusLabel(submission.status)}
            </span>

            {submission.taskType === 'bug' && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-destructive-soft px-2 py-1 text-xs font-medium text-destructive">
                <Bug className="size-3.5" />
                Ошибка
              </span>
            )}
            {submission.taskType === 'feature' && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5" />
                Улучшение
              </span>
            )}
          </div>

          {error && (
            <p role="alert" className="mbs-4 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <ol className="mbs-6 space-y-4">
            {INTAKE_TRACK_STEPS.map((step, index) => {
              const completed = index < activeStep || (isDone && index === activeStep);
              const current = !isDone && index === activeStep;
              return (
                <li key={step.key} className="flex items-start gap-3">
                  <span
                    className={
                      completed
                        ? 'flex size-7 shrink-0 items-center justify-center rounded-full bg-done text-primary-foreground'
                        : current
                          ? 'flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground'
                          : 'flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-medium text-muted-foreground'
                    }
                    aria-hidden="true"
                  >
                    {completed ? <Check className="size-4" /> : index + 1}
                  </span>
                  <div className="min-w-0 pbs-0.5">
                    <p
                      className={
                        completed || current
                          ? 'text-sm font-medium text-foreground'
                          : 'text-sm font-medium text-muted-foreground'
                      }
                    >
                      {step.label}
                    </p>
                    <p className="text-xs text-muted-foreground">{step.description}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mbs-6 flex flex-wrap items-center justify-between gap-3 border-bs border-border pbs-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5" />
              Создано: {formatTimestamp(submission.createdAt)}
            </span>
            <span>Обновлено: {formatTimestamp(submission.updatedAt)}</span>
          </div>
        </div>

        <div className="flex items-center justify-between px-1">
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
            <Link to={`/f/${encodeURIComponent(submission.slug)}`}>
              <ArrowLeft className="size-4" />
              Отправить новое обращение
            </Link>
          </Button>
          <span className="text-xs text-muted-foreground">ProjectsFlow</span>
        </div>
      </div>
    </div>
  );
}

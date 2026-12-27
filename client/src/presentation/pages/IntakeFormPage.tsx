import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  ImagePlus,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import { HttpError } from '@/lib/HttpError';
import { plural } from '@/lib/i18n/runtime';
import {
  ALLOWED_INTAKE_IMAGE_TYPES,
  MAX_INTAKE_SCREENSHOTS,
  MAX_INTAKE_SCREENSHOT_BYTES,
  type IntakeSubmissionResult,
  type PublicIntakeForm,
} from '@/domain/intake/IntakeForm';

type PreviewShot = {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string;
};

const ALLOWED_SET = new Set<string>(ALLOWED_INTAKE_IMAGE_TYPES);

export function IntakeFormPage(): React.ReactElement {
  const { slug = '' } = useParams<{ slug: string }>();
  const [searchParams] = useSearchParams();
  const embed = searchParams.get('embed') === '1';
  const pageUrlParam = searchParams.get('page') ?? '';
  const { intakeRepository } = useContainer();

  const [form, setForm] = useState<PublicIntakeForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [submitterName, setSubmitterName] = useState('');
  const [submitterEmail, setSubmitterEmail] = useState('');
  const [extraValues, setExtraValues] = useState<Record<string, string>>({});
  const [honeypot, setHoneypot] = useState('');
  const [shots, setShots] = useState<PreviewShot[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<IntakeSubmissionResult | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const shotsRef = useRef<PreviewShot[]>([]);

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  useEffect(() => {
    return () => {
      for (const s of shotsRef.current) URL.revokeObjectURL(s.previewUrl);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setLoadError(null);
    intakeRepository.getPublicForm(slug).then(
      (loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setNotFound(true);
        } else {
          setForm(loaded);
          document.title = loaded.title;
        }
        setLoading(false);
      },
      (err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof HttpError ? err.message : 'Не удалось загрузить форму');
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [slug, intakeRepository]);

  const addFiles = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;

    setShots((prev) => {
      const next = [...prev];
      for (const file of incoming) {
        if (next.length >= MAX_INTAKE_SCREENSHOTS) {
          toast.error(`Можно приложить не более ${MAX_INTAKE_SCREENSHOTS} скриншотов`);
          break;
        }
        if (!ALLOWED_SET.has(file.type)) {
          toast.error('Поддерживаются только изображения PNG, JPEG, WebP и GIF');
          continue;
        }
        if (file.size > MAX_INTAKE_SCREENSHOT_BYTES) {
          toast.error('Размер скриншота превышает 5 МБ');
          continue;
        }
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          previewUrl: URL.createObjectURL(file),
        });
      }
      return next;
    });
  }, []);

  const removeShot = useCallback((id: string) => {
    setShots((prev) => {
      const found = prev.find((s) => s.id === id);
      if (found) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((s) => s.id !== id);
    });
  }, []);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const images: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item && item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) images.push(file);
        }
      }
      if (images.length > 0) {
        e.preventDefault();
        addFiles(images);
      }
    },
    [addFiles],
  );

  const trackingPath = useMemo(() => {
    if (!submitted || !form) return '';
    return `/f/${encodeURIComponent(form.slug)}/track/${encodeURIComponent(submitted.trackingToken)}`;
  }, [submitted, form]);

  const fullTrackingUrl = useMemo(() => {
    if (!submitted) return '';
    if (typeof window !== 'undefined' && trackingPath) {
      return `${window.location.origin}${trackingPath}`;
    }
    return submitted.trackingUrl;
  }, [submitted, trackingPath]);

  const handleCopyTracking = useCallback(async () => {
    if (!fullTrackingUrl) return;
    try {
      await navigator.clipboard.writeText(fullTrackingUrl);
      setCopied(true);
      toast.success('Ссылка для отслеживания скопирована');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Не удалось скопировать ссылку');
    }
  }, [fullTrackingUrl]);

  const resetForm = useCallback(() => {
    for (const s of shotsRef.current) URL.revokeObjectURL(s.previewUrl);
    setShots([]);
    setTitle('');
    setDetails('');
    setExtraValues({});
    setSubmitError(null);
    setSubmitted(null);
  }, []);

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!form) return;
    setSubmitError(null);

    if (!title.trim()) {
      setSubmitError('Укажите тему обращения');
      return;
    }
    if (!details.trim()) {
      setSubmitError('Опишите проблему или предложение');
      return;
    }

    for (const field of form.fields) {
      if (field.required && !(extraValues[field.id] ?? '').trim()) {
        setSubmitError(`Заполните обязательное поле «${field.label}»`);
        return;
      }
    }

    const extraFields = form.fields
      .map((field) => ({ label: field.label, value: (extraValues[field.id] ?? '').trim() }))
      .filter((item) => item.value.length > 0);

    setSubmitting(true);
    try {
      const result = await intakeRepository.submitPublicForm(form.slug, {
        title: title.trim(),
        details: details.trim(),
        submitterName: submitterName.trim() || undefined,
        submitterEmail: submitterEmail.trim() || undefined,
        extraFields,
        pageUrl: pageUrlParam.trim() || undefined,
        honeypot,
        screenshots: shots.map((s) => s.file),
      });
      setSubmitted(result);
    } catch (err) {
      setSubmitError(
        err instanceof HttpError
          ? err.message
          : 'Не удалось отправить обращение. Попробуйте ещё раз.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 motion-safe:animate-spin" />
          Загрузка формы…
        </div>
      </div>
    );
  }

  if (notFound || !form) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="font-serif text-h1 font-semibold">Форма недоступна</h1>
          <p className="text-sm text-muted-foreground">
            Возможно, приём обращений по этой ссылке выключен или адрес указан с ошибкой.
          </p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="font-serif text-h1 font-semibold">Не удалось открыть форму</h1>
          <p className="text-sm text-muted-foreground">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        embed
          ? 'min-h-dvh bg-background p-4 text-foreground'
          : 'min-h-dvh bg-background px-4 py-8 text-foreground sm:px-6 sm:py-12'
      }
    >
      <div className="mx-auto w-full max-w-xl">
        <div className="rounded-lg border border-border bg-card p-5 shadow-card sm:p-7">
          {submitted ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-done-soft text-done-ink">
                  <CheckCircle2 className="size-5" />
                </span>
                <div className="min-w-0 space-y-1">
                  <h1 className="font-serif text-h1 font-semibold">Обращение принято</h1>
                  <p className="text-sm text-muted-foreground">
                    Сохраните ссылку ниже — по ней можно следить за статусом выполнения в реальном времени.
                  </p>
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-border bg-muted p-3">
                <p className="text-xs font-medium text-muted-foreground">Ссылка для отслеживания</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-sm bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">
                    {fullTrackingUrl}
                  </code>
                  <Button type="button" variant="outline" size="sm" onClick={handleCopyTracking}>
                    <ClipboardCopy className="size-3.5" />
                    {copied ? 'Скопировано' : 'Копировать'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm">
                  <Link to={trackingPath}>
                    <ExternalLink className="size-3.5" />
                    Открыть статус
                  </Link>
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={resetForm}>
                  Отправить ещё одно обращение
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} onPaste={handlePaste} className="space-y-5" noValidate>
              <div className="space-y-1.5">
                <h1 className="font-serif text-h1 font-semibold">{form.title}</h1>
                {form.description && (
                  <p className="whitespace-pre-line text-sm text-muted-foreground">
                    {form.description}
                  </p>
                )}
              </div>

              {/* Hidden anti-spam honeypot field */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="intake-website-trap">Website</label>
                <input
                  id="intake-website-trap"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="intake-title">Тема обращения *</Label>
                <Input
                  id="intake-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Коротко опишите суть проблемы или идеи"
                  maxLength={200}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="intake-details">Подробности *</Label>
                <textarea
                  id="intake-details"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Что произошло, какие шаги приводят к ошибке или какой результат ожидается"
                  rows={5}
                  maxLength={10000}
                  required
                  className="flex w-full rounded-md border border-input bg-field px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {form.fields.map((field) => {
                const inputId = `intake-extra-${field.id}`;
                const val = extraValues[field.id] ?? '';
                return (
                  <div key={field.id} className="space-y-1.5">
                    <Label htmlFor={inputId}>
                      {field.label}
                      {field.required ? ' *' : ''}
                    </Label>
                    {field.type === 'textarea' ? (
                      <textarea
                        id={inputId}
                        value={val}
                        onChange={(e) =>
                          setExtraValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        rows={3}
                        className="flex w-full rounded-md border border-input bg-field px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    ) : field.type === 'select' && field.options && field.options.length > 0 ? (
                      <select
                        id={inputId}
                        value={val}
                        onChange={(e) =>
                          setExtraValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        className="flex h-9 w-full rounded-md border border-input bg-field px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">Выберите вариант</option>
                        {field.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id={inputId}
                        value={val}
                        onChange={(e) =>
                          setExtraValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                      />
                    )}
                  </div>
                );
              })}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="intake-name">Ваше имя</Label>
                  <Input
                    id="intake-name"
                    value={submitterName}
                    onChange={(e) => setSubmitterName(e.target.value)}
                    placeholder="Необязательно"
                    maxLength={120}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="intake-email">Email для связи</Label>
                  <Input
                    id="intake-email"
                    type="email"
                    value={submitterEmail}
                    onChange={(e) => setSubmitterEmail(e.target.value)}
                    placeholder="name@company.ru"
                    maxLength={200}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="intake-screenshots">Скриншоты</Label>
                  <span className="text-xs text-muted-foreground">
                    До {MAX_INTAKE_SCREENSHOTS} изображений (PNG, JPEG, WebP, GIF), можно вставить через Ctrl+V
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  id="intake-screenshots"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files) addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={shots.length >= MAX_INTAKE_SCREENSHOTS}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus className="size-4" />
                    Прикрепить скриншот
                  </Button>
                  {shots.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      Выбрано {shots.length} {plural(shots.length, 'файл', 'файла', 'файлов')}
                    </span>
                  )}
                </div>

                {shots.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 pbs-1">
                    {shots.map((shot) => (
                      <div
                        key={shot.id}
                        className="relative overflow-hidden rounded-md border border-border bg-muted"
                      >
                        <img
                          src={shot.previewUrl}
                          alt={shot.file.name}
                          className="h-24 w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => removeShot(shot.id)}
                          aria-label={`Удалить ${shot.file.name}`}
                          className="absolute inset-bs-1 end-1 flex size-6 items-center justify-center rounded-full bg-background text-foreground shadow-card hover:text-destructive"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {submitError && (
                <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
                  {submitError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 border-bs border-border pbs-4">
                <Button type="submit" loading={submitting} disabled={submitting}>
                  <Send className="size-4" />
                  Отправить обращение
                </Button>
              </div>
            </form>
          )}
        </div>

        {!embed && (
          <p className="mbs-4 text-center text-xs text-muted-foreground">
            Работает на ProjectsFlow
          </p>
        )}
      </div>
    </div>
  );
}

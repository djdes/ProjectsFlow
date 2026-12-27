import { useCallback, useEffect, useState } from 'react';
import {
  Code2,
  Copy,
  ExternalLink,
  Inbox,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import { HttpError } from '@/lib/HttpError';
import { plural } from '@/lib/i18n/runtime';
import { OverviewSection } from '@/presentation/components/project/OverviewSection';
import {
  normalizeIntakeSlugInput,
  type IntakeForm,
} from '@/domain/intake/IntakeForm';

type Props = {
  readonly projectId: string;
};

export function IntakeFormsSettingsCard({ projectId }: Props): React.ReactElement {
  const { intakeRepository } = useContainer();
  const confirm = useConfirm();

  const [forms, setForms] = useState<IntakeForm[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [autoTriageAi, setAutoTriageAi] = useState(true);
  const [creating, setCreating] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedSnippetId, setExpandedSnippetId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setForms(null);
    setLoadError(null);
    intakeRepository.listForms(projectId).then(
      (list) => {
        if (!cancelled) setForms(list);
      },
      (err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof HttpError ? err.message : 'Не удалось загрузить формы');
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, intakeRepository]);

  const copyText = useCallback(async (text: string, okMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(okMessage);
    } catch {
      toast.error('Не удалось скопировать');
    }
  }, []);

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('Укажите название формы');
      return;
    }
    setCreating(true);
    try {
      const created = await intakeRepository.createForm(projectId, {
        title: title.trim(),
        slug: slug.trim() || undefined,
        description: description.trim() || null,
        enabled: true,
        autoTriageAi,
      });
      setForms((prev) => [created, ...(prev ?? [])]);
      setTitle('');
      setSlug('');
      setDescription('');
      setAutoTriageAi(true);
      setCreateOpen(false);
      toast.success('Форма обращений создана');
    } catch (err) {
      toast.error(err instanceof HttpError ? err.message : 'Не удалось создать форму');
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = useCallback(
    async (form: IntakeForm, field: 'enabled' | 'autoTriageAi', value: boolean) => {
      setBusyId(form.id);
      try {
        const updated = await intakeRepository.updateForm(projectId, form.id, {
          [field]: value,
        });
        setForms((prev) => (prev ?? []).map((item) => (item.id === form.id ? updated : item)));
      } catch (err) {
        toast.error(err instanceof HttpError ? err.message : 'Не удалось обновить форму');
      } finally {
        setBusyId(null);
      }
    },
    [projectId, intakeRepository],
  );

  const handleDelete = useCallback(
    async (form: IntakeForm) => {
      const ok = await confirm({
        title: 'Удалить форму обращений?',
        description: `Публичная ссылка /f/${form.slug} и встроенный виджет перестанут работать. Уже созданные задачи останутся в проекте.`,
        confirmLabel: 'Удалить',
        destructive: true,
      });
      if (!ok) return;
      setBusyId(form.id);
      try {
        await intakeRepository.deleteForm(projectId, form.id);
        setForms((prev) => (prev ?? []).filter((item) => item.id !== form.id));
        toast.success('Форма удалена');
      } catch (err) {
        toast.error(err instanceof HttpError ? err.message : 'Не удалось удалить форму');
      } finally {
        setBusyId(null);
      }
    },
    [confirm, projectId, intakeRepository],
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <OverviewSection
      icon={<Inbox className="size-4 text-muted-foreground" />}
      title="Портал обращений"
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setCreateOpen((v) => !v)}
        >
          <Plus className="size-3.5" />
          Новая форма
        </Button>
      }
    >
      <p className="mbe-3 text-sm text-muted-foreground">
        Публичные формы для баг-репортов и заявок клиентов. Обращения попадают в бэклог проекта,
        а клиент получает ссылку для отслеживания статуса.
      </p>

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="mbe-4 space-y-3 rounded-md border border-border bg-muted p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="new-intake-title">Название формы</Label>
              <Input
                id="new-intake-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Сообщить об ошибке"
                maxLength={160}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-intake-slug">Адрес (slug, необязательно)</Label>
              <Input
                id="new-intake-slug"
                value={slug}
                onChange={(e) => setSlug(normalizeIntakeSlugInput(e.target.value))}
                placeholder="support-bugs"
                maxLength={80}
              />
              {slug && (
                <p className="text-2xs text-muted-foreground">
                  Ссылка: <code>/f/{slug}</code>
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="new-intake-desc">Пояснение для клиента</Label>
            <Input
              id="new-intake-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Опишите, что случилось — мы разберёмся и обновим статус"
              maxLength={2000}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pbs-1">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Switch
                checked={autoTriageAi}
                onCheckedChange={setAutoTriageAi}
              />
              <span>ИИ-триаж (определять тип, приоритет и краткое резюме)</span>
            </label>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCreateOpen(false)}
              >
                Отмена
              </Button>
              <Button type="submit" size="sm" loading={creating} disabled={creating}>
                Создать форму
              </Button>
            </div>
          </div>
        </form>
      )}

      {forms === null && !loadError && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 motion-safe:animate-spin" />
          Загрузка форм…
        </div>
      )}

      {loadError && <p className="text-sm text-destructive">{loadError}</p>}

      {forms !== null && forms.length === 0 && !createOpen && (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          Форм пока нет. Нажмите «Новая форма», чтобы получить публичную ссылку и код виджета для сайта.
        </p>
      )}

      {forms !== null && forms.length > 0 && (
        <div className="space-y-2.5">
          {forms.map((form) => {
            const publicUrl = origin
              ? `${origin}/f/${encodeURIComponent(form.slug)}`
              : form.publicUrl;
            const snippet = origin
              ? `<script src="${origin}/api/public/intake/${encodeURIComponent(form.slug)}/widget.js" defer></script>`
              : form.widgetSnippet;
            const snippetOpen = expandedSnippetId === form.id;
            const busy = busyId === form.id;

            return (
              <div
                key={form.id}
                className="space-y-2.5 rounded-md border border-border bg-card p-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{form.title}</p>
                      <span
                        className={
                          form.enabled
                            ? 'rounded-sm bg-done-soft px-1.5 py-0.5 text-2xs font-medium text-done-ink'
                            : 'rounded-sm bg-muted px-1.5 py-0.5 text-2xs font-medium text-muted-foreground'
                        }
                      >
                        {form.enabled ? 'Включена' : 'Выключена'}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <code>/f/{form.slug}</code> · {form.submissionCount}{' '}
                      {plural(form.submissionCount, 'обращение', 'обращения', 'обращений')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Sparkles className="size-3.5" />
                      <span>ИИ-триаж</span>
                      <Switch
                        checked={form.autoTriageAi}
                        disabled={busy}
                        onCheckedChange={(v) => void handleToggle(form, 'autoTriageAi', v)}
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Активна</span>
                      <Switch
                        checked={form.enabled}
                        disabled={busy}
                        onCheckedChange={(v) => void handleToggle(form, 'enabled', v)}
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copyText(publicUrl, 'Публичная ссылка скопирована')}
                  >
                    <Copy className="size-3.5" />
                    Ссылка
                  </Button>
                  <Button asChild variant="ghost" size="sm">
                    <a href={publicUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-3.5" />
                      Открыть
                    </a>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copyText(snippet, 'Код виджета скопирован')}
                  >
                    <Code2 className="size-3.5" />
                    Код виджета
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setExpandedSnippetId((prev) => (prev === form.id ? null : form.id))
                    }
                  >
                    {snippetOpen ? 'Скрыть код' : 'Показать код'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleDelete(form)}
                    className="ms-auto text-muted-foreground hover:text-destructive"
                    aria-label={`Удалить форму ${form.title}`}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>

                {snippetOpen && (
                  <div className="rounded-sm border border-border bg-muted p-2.5">
                    <p className="mbe-1 text-2xs text-muted-foreground">
                      Вставьте перед закрывающим тегом <code>&lt;/body&gt;</code> на вашем сайте:
                    </p>
                    <code className="block break-all font-mono text-xs text-foreground">
                      {snippet}
                    </code>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </OverviewSection>
  );
}

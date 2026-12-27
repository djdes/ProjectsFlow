import { useState } from "react";
import { Copy, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import { SEGMENTS_CLASS, SectionHeader, segmentClass } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function MarketingSection({
  project,
  canEdit,
  dashboardSettings,
  onProjectUpdated,
  onDashboardSettingsUpdated,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [tab, setTab] = useState<"overview" | "meta" | "advanced" | "social">(
    "overview",
  );
  const [title, setTitle] = useState(
    dashboardSettings.seo.title || project.name,
  );
  const [description, setDescription] = useState(
    dashboardSettings.seo.description || project.description || "",
  );
  const [robotsIndex, setRobotsIndex] = useState(
    dashboardSettings.seo.robotsIndex,
  );
  const [canonicalUrl, setCanonicalUrl] = useState(
    dashboardSettings.seo.canonicalUrl,
  );
  const [structuredData, setStructuredData] = useState(
    dashboardSettings.seo.structuredData,
  );
  const [goal, setGoal] = useState(dashboardSettings.socialContent.goal);
  const [channels, setChannels] = useState<readonly string[]>(
    dashboardSettings.socialContent.channels,
  );
  const [generated, setGenerated] = useState<readonly string[]>(
    dashboardSettings.socialContent.generated,
  );
  const [saving, setSaving] = useState(false);
  const save = async (): Promise<void> => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      const settings = await projectRepository.updateAppDashboardSettings(
        project.id,
        {
          seo: {
            title: title.trim(),
            description: description.trim(),
            robotsIndex,
            canonicalUrl: canonicalUrl.trim(),
            structuredData: structuredData.trim(),
          },
          socialContent: { goal: goal.trim(), channels, generated },
        },
      );
      let updated = project;
      if (project.description !== (description.trim() || null)) {
        updated = await projectRepository.update(project.id, {
          description: description.trim() || null,
        });
      }
      if (updated.isPublic && updated.publicIndexing !== robotsIndex) {
        await projectRepository.setPublicIndexing(project.id, robotsIndex);
        updated = { ...updated, publicIndexing: robotsIndex };
      }
      onDashboardSettingsUpdated(settings);
      onProjectUpdated(updated);
      toast.success("Данные публикации сохранены");
    } catch {
      toast.error("Не удалось сохранить данные публикации");
    } finally {
      setSaving(false);
    }
  };
  const generateSocial = async (): Promise<void> => {
    const subject = title.trim() || project.name;
    const details =
      description.trim() ||
      `Откройте ${subject} и попробуйте возможности приложения.`;
    const selectedChannels = channels.length ? channels : ["Telegram"];
    const next = selectedChannels.map((channel) => {
      if (channel === "Telegram")
        return `🚀 ${subject}\n\n${details}\n\n${goal.trim() || "Посмотрите приложение и поделитесь впечатлениями."}`;
      if (channel === "LinkedIn")
        return `${subject}: ${details} ${goal.trim() || "Будем рады обратной связи от профессионального сообщества."}`;
      if (channel === "VK")
        return `${subject}\n${details}\n${goal.trim() || "Переходите и оцените новую версию."}`;
      return `${subject} — ${details}`;
    });
    setGenerated(next);
    setSaving(true);
    try {
      const settings = await projectRepository.updateAppDashboardSettings(
        project.id,
        {
          socialContent: {
            goal: goal.trim(),
            channels: selectedChannels,
            generated: next,
          },
        },
      );
      setChannels(selectedChannels);
      onDashboardSettingsUpdated(settings);
      toast.success("Контент-план создан и сохранён");
    } catch {
      toast.error("Не удалось сохранить контент-план");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-5">
      <SectionHeader
        title="SEO и маркетинг"
        description="Поисковое представление, расширенная разметка и готовый контент-план для публикации."
        action={
          <Button
            size="sm"
            disabled={!canEdit || saving || !title.trim()}
            onClick={() => void save()}
          >
            {saving && <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />}
            Сохранить
          </Button>
        }
      />
      <div
        className={cn(SEGMENTS_CLASS, "flex-wrap")}
        role="tablist"
        aria-label="SEO"
      >
        {(
          [
            ["overview", "Обзор"],
            ["meta", "Meta tags"],
            ["advanced", "Advanced"],
            ["social", "Соцсети"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={segmentClass(tab === id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "overview" && (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-xl p-4 bg-card shadow-card">
            <Sparkles className="size-5 text-primary" />
            <h3 className="mbs-4 font-medium">Поисковое представление</h3>
            <p className="mbs-1 text-sm leading-6 text-muted-foreground">
              Отдельные метаданные приложения, канонический адрес, JSON-LD и
              управление индексацией.
            </p>
          </section>
          {/* Превью сниппета поисковой выдачи: заголовок — ссылкой, адрес — зелёным, как в выдаче. */}
          <section className="rounded-xl bg-panel p-4">
            <p className="truncate text-lg text-primary-ink">
              {title || project.name}
            </p>
            <p className="pf-tone-green mbs-1 text-xs text-tone">
              {canonicalUrl ||
                `projectsflow.ru › p › ${project.publicSlug ?? "preview"}`}
            </p>
            <p className="mbs-2 line-clamp-2 text-sm text-muted-foreground">
              {description || "Описание пока не задано."}
            </p>
          </section>
        </div>
      )}
      {tab === "meta" && (
        <div className="max-w-2xl space-y-4 rounded-xl p-4 bg-card shadow-card">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Title</span>
            <input
              value={title}
              maxLength={70}
              onChange={(event) => setTitle(event.target.value)}
              disabled={!canEdit}
              className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
            />
            <span className="text-xs text-muted-foreground">
              {title.length}/70
            </span>
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Description</span>
            <textarea
              value={description}
              maxLength={180}
              onChange={(event) => setDescription(event.target.value)}
              disabled={!canEdit}
              rows={4}
              className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <span className="text-xs text-muted-foreground">
              {description.length}/180
            </span>
          </label>
        </div>
      )}
      {tab === "advanced" && (
        <div className="max-w-3xl space-y-4 rounded-xl p-4 bg-card shadow-card">
          <label className="flex items-start justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">
                Разрешить индексацию
              </span>
              <span className="mbs-1 block text-xs leading-5 text-muted-foreground">
                Поисковики увидят настройку после публикации проекта.
              </span>
              {!project.isPublic && (
                <span className="mbs-1 block text-xs text-warning">
                  Проект пока не опубликован.
                </span>
              )}
            </span>
            <input
              type="checkbox"
              checked={robotsIndex}
              onChange={(event) => setRobotsIndex(event.target.checked)}
              disabled={!canEdit}
              className="mbs-1 size-4"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Канонический URL</span>
            <input
              value={canonicalUrl}
              onChange={(event) => setCanonicalUrl(event.target.value)}
              placeholder="https://example.com/page"
              disabled={!canEdit}
              className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">JSON-LD</span>
            <textarea
              value={structuredData}
              onChange={(event) => setStructuredData(event.target.value)}
              placeholder={'{\n  "@context": "https://schema.org"\n}'}
              disabled={!canEdit}
              rows={9}
              className="w-full resize-y rounded-lg bg-panel px-3 py-2 font-mono text-xs text-foreground"
            />
            <span className="text-xs text-muted-foreground">
              Перед сохранением JSON проверяется сервером.
            </span>
          </label>
        </div>
      )}
      {tab === "social" && (
        <div className="space-y-4">
          <section className="max-w-3xl space-y-4 rounded-xl p-4 bg-card shadow-card">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Цель публикации</span>
              <textarea
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                rows={3}
                placeholder="Например: рассказать о запуске и получить первые отзывы"
                disabled={!canEdit}
                className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
            <fieldset>
              <legend className="text-sm font-medium">Каналы</legend>
              <div className="mbs-2 flex flex-wrap gap-2">
                {["Telegram", "VK", "LinkedIn"].map((channel) => (
                  <label
                    key={channel}
                    className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={channels.includes(channel)}
                      onChange={(event) =>
                        setChannels(
                          event.target.checked
                            ? [...channels, channel]
                            : channels.filter((item) => item !== channel),
                        )
                      }
                      disabled={!canEdit}
                    />
                    {channel}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button
              onClick={() => void generateSocial()}
              disabled={!canEdit || saving}
            >
              <Sparkles className="me-1.5 size-4" />
              Создать контент-план
            </Button>
          </section>
          {generated.length > 0 && (
            <div className="grid gap-3 lg:grid-cols-2">
              {generated.map((post, index) => (
                <article
                  key={`${index}-${post.slice(0, 12)}`}
                  className="rounded-xl p-4 bg-card shadow-card"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      {channels[index] ?? `Публикация ${index + 1}`}
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(post)
                          .then(() => toast.success("Текст скопирован"))
                      }
                      aria-label="Скопировать публикацию"
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                  <p className="mbs-3 whitespace-pre-wrap text-sm leading-6">
                    {post}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

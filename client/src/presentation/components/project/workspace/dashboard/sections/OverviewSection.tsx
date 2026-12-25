import { useEffect, useState } from "react";
import { plural } from '@/lib/i18n/runtime';
import {
  CheckCircle2,
  Check,
  Copy,
  Database,
  ExternalLink,
  Globe2,
  Loader2,
  Pencil,
  ShieldCheck,
  Star,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { hasOwnerRights } from "@/domain/project/ProjectMembership";
import {
  ProjectGroupHintsCard,
} from "@/presentation/components/project/ProjectGroupHintsCard";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import {
  publicBoardDisplayUrl,
  publicBoardUrl,
  siteResultDisplayUrl,
  siteResultUrl,
} from "@/lib/publicBoardUrl";
import { emitPublishChanged } from "@/presentation/lib/publishEvents";
import { cn } from "@/lib/utils";
import { formatDashboardBytes } from "../dashboardConfig";
import {
  ProjectIconPicker,
} from "@/presentation/components/project/ProjectIconPicker";
import { StatusPill } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function OverviewSection({
  project,
  dashboard,
  site,
  members,
  canEdit,
  onOpenPreview,
  onProjectUpdated,
  onToggleFavorite,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(project.description ?? "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const isOwner = project.role === "owner";
  const deployed = Boolean(site?.siteSlug && site.deployedAt);
  const url = site?.siteSlug ? siteResultUrl(site.siteSlug) : null;
  const usagePercent =
    dashboard.storageLimitBytes > 0
      ? Math.min(
          100,
          (dashboard.usageBytes / dashboard.storageLimitBytes) * 100,
        )
      : 0;
  useEffect(() => {
    if (!editingDescription) setDescriptionDraft(project.description ?? "");
  }, [editingDescription, project.description]);

  const saveDescription = async (): Promise<void> => {
    if (!canEdit || profileBusy) return;
    setProfileBusy(true);
    try {
      const updated = await projectRepository.update(project.id, {
        description: descriptionDraft.trim() || null,
      });
      onProjectUpdated(updated);
      setEditingDescription(false);
      toast.success("Описание сохранено");
    } catch {
      toast.error("Не удалось сохранить описание");
    } finally {
      setProfileBusy(false);
    }
  };

  const toggleFavorite = async (): Promise<void> => {
    if (favoriteBusy) return;
    setFavoriteBusy(true);
    try {
      await onToggleFavorite(!project.isFavorite);
      toast.success(project.isFavorite ? "Убрано из избранного" : "Добавлено в избранное");
    } catch {
      toast.error("Не удалось изменить избранное");
    } finally {
      setFavoriteBusy(false);
    }
  };
  const copy = async (): Promise<void> => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Ссылка скопирована");
    } catch {
      toast.error("Браузер не разрешил скопировать ссылку");
    }
  };
  // Публикация проекта — тот же путь, что и в окне «Поделиться» (ProjectPublishTab):
  // projectRepository.publish/unpublish + emitPublishChanged. Второй путь не заводим.
  const publish = async (): Promise<void> => {
    if (!isOwner || publishBusy) return;
    setPublishBusy(true);
    try {
      const { slug } = await projectRepository.publish(project.id);
      onProjectUpdated({ ...project, isPublic: true, publicSlug: slug });
      emitPublishChanged({
        projectId: project.id,
        isPublic: true,
        publicSlug: slug,
        publicIndexing: project.publicIndexing,
      });
      toast.success("Проект опубликован");
    } catch {
      toast.error("Не удалось опубликовать");
    } finally {
      setPublishBusy(false);
    }
  };
  const unpublish = async (): Promise<void> => {
    if (!isOwner || publishBusy) return;
    setPublishBusy(true);
    try {
      await projectRepository.unpublish(project.id);
      onProjectUpdated({ ...project, isPublic: false });
      emitPublishChanged({
        projectId: project.id,
        isPublic: false,
        publicSlug: project.publicSlug,
        publicIndexing: project.publicIndexing,
      });
      toast.success("Публикация снята");
    } catch {
      toast.error("Не удалось снять с публикации");
    } finally {
      setPublishBusy(false);
    }
  };
  const copyBoardLink = async (): Promise<void> => {
    if (!project.publicSlug) return;
    try {
      await navigator.clipboard.writeText(publicBoardUrl(project.publicSlug));
      toast.success("Ссылка доски скопирована");
    } catch {
      toast.error("Браузер не разрешил скопировать ссылку");
    }
  };
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start gap-4">
        <span className="grid size-16 shrink-0 place-items-center rounded-xl bg-panel">
          <ProjectIconPicker
            projectId={project.id}
            icon={project.icon}
            big
            disabled={!canEdit}
            onChanged={(icon) => onProjectUpdated({ ...project, icon })}
          />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-2xl font-semibold">{project.name}</h2>
            {canEdit && !editingDescription && (
              <button type="button" className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground" aria-label="Редактировать описание" onClick={() => setEditingDescription(true)}>
                <Pencil className="size-4" />
              </button>
            )}
          </div>
          {editingDescription ? (
            <div className="mbs-2 flex max-w-2xl items-start gap-2">
              <textarea
                value={descriptionDraft}
                onChange={(event) => setDescriptionDraft(event.target.value.slice(0, 500))}
                rows={3}
                autoFocus
                placeholder="Коротко опишите приложение…"
                className="min-h-20 flex-1 resize-y rounded-lg border bg-background px-3 py-2 text-sm leading-6 outline-none focus:ring-2 focus:ring-ring/25"
              />
              <div className="flex shrink-0 flex-col gap-1">
                <Button type="button" size="icon" className="size-8" aria-label="Сохранить описание" disabled={profileBusy} onClick={() => void saveDescription()}>
                  {profileBusy ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Check className="size-4" />}
                </Button>
                <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Отменить" disabled={profileBusy} onClick={() => { setDescriptionDraft(project.description ?? ""); setEditingDescription(false); }}>
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          ) : (
            <p className="mbs-1 max-w-2xl text-sm leading-6 text-muted-foreground">
              {project.description || "Результат проекта, пользователи и данные приложения в одном месте."}
            </p>
          )}
          <p className="mbs-1 text-xs text-muted-foreground">
            Создан{" "}
            {new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(
              project.createdAt,
            )}
          </p>
          {project.isPublic && project.publicSlug && (
            <div className="mbs-2 flex flex-wrap items-center gap-2">
              <StatusPill tone="ok">Опубликован</StatusPill>
              <a
                href={publicBoardUrl(project.publicSlug)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 items-center gap-1 truncate text-xs text-primary-ink hover:underline"
              >
                <span className="truncate">
                  {publicBoardDisplayUrl(project.publicSlug)}
                </span>
                <ExternalLink className="size-3 shrink-0" />
              </a>
              <button
                type="button"
                onClick={() => void copyBoardLink()}
                aria-label="Скопировать ссылку доски"
                className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-hover hover:text-foreground"
              >
                <Copy className="size-3.5" />
              </button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isOwner &&
            (project.isPublic ? (
              <Button
                variant="outline"
                size="sm"
                disabled={publishBusy}
                onClick={() => void unpublish()}
              >
                {publishBusy && (
                  <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
                )}
                Снять с публикации
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={publishBusy}
                onClick={() => void publish()}
              >
                {publishBusy ? (
                  <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
                ) : (
                  <Globe2 className="me-1.5 size-4" />
                )}
                Опубликовать
              </Button>
            ))}
          <Button
            variant="ghost"
            size="icon"
            disabled={favoriteBusy}
            onClick={() => void toggleFavorite()}
            aria-label={project.isFavorite ? "Убрать из избранного" : "Добавить в избранное"}
            className={project.isFavorite ? "pf-tone-yellow text-tone" : undefined}
          >
            <Star className={cn("size-5", project.isFavorite && "fill-current")} />
          </Button>
        </div>
      </header>
      <div className="grid gap-3 lg:grid-cols-3">
        <section className="rounded-xl p-4 lg:col-span-2 bg-card shadow-card">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Результат проекта</p>
              <p className="mbs-0.5 text-xs text-muted-foreground">
                Опубликованный сайт воркера
              </p>
            </div>
            <StatusPill tone={deployed ? "ok" : "warn"}>
              {deployed ? "Опубликован" : "Ожидает запуска"}
            </StatusPill>
          </div>
          {url ? (
            <div className="mbs-5 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate rounded-md bg-panel px-3 py-2 text-sm">
                {siteResultDisplayUrl(site!.siteSlug!)}
              </span>
              <Button
                variant="outline"
                size="icon"
                onClick={() => void copy()}
                aria-label="Скопировать адрес"
              >
                <Copy className="size-4" />
              </Button>
              {deployed && (
                <Button size="sm" onClick={onOpenPreview}>
                  Открыть Preview
                </Button>
              )}
              <Button asChild variant="outline" size="icon">
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Открыть результат отдельно"
                >
                  <ExternalLink className="size-4" />
                </a>
              </Button>
            </div>
          ) : (
            <p className="mbs-5 text-sm text-muted-foreground">
              Адрес появится после настройки проекта.
            </p>
          )}
          <div className="mbs-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span>{site?.fileCount ?? 0} {plural(site?.fileCount ?? 0, 'файл', 'файла', 'файлов')}</span>
            <span>{site?.routes.length ?? 0} {plural(site?.routes.length ?? 0, 'маршрут', 'маршрута', 'маршрутов')}</span>
            <span>
              {site?.deployedAt
                ? `Обновлено ${new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(site.deployedAt))}`
                : "Ещё не публиковался"}
            </span>
          </div>
        </section>
        <section className="rounded-xl p-4 bg-card shadow-card">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-muted-foreground" />
            <p className="text-sm font-semibold">Доступ</p>
          </div>
          <p className="mbs-4 text-2xl font-semibold">{members.length}</p>
          <p className="text-xs text-muted-foreground">участников проекта</p>
          <button
            type="button"
            className="mbs-4 text-sm font-medium text-primary-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("pf:open-project-share", {
                  detail: { projectId: project.id },
                }),
              )
            }
          >
            Управлять доступом
          </button>
        </section>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <section className="rounded-xl p-4 bg-card shadow-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Database className="size-4 text-muted-foreground" />
                <p className="text-sm font-semibold">База приложения</p>
              </div>
              <p className="mbs-1 text-xs text-muted-foreground">
                {dashboard.status === "active"
                  ? `${dashboard.schema?.tables.length ?? 0} ${plural(dashboard.schema?.tables.length ?? 0, 'таблица', 'таблицы', 'таблиц')}`
                  : "Не подключена"}
              </p>
            </div>
            <span className="text-xs text-muted-foreground">
              {formatDashboardBytes(dashboard.usageBytes)} /{" "}
              {formatDashboardBytes(dashboard.storageLimitBytes)}
            </span>
          </div>
          <div
            className="mbs-4 h-1.5 overflow-clip rounded-full bg-muted"
            role="progressbar"
            aria-label="Использование хранилища"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(usagePercent)}
          >
            <span
              className="block h-full rounded-full bg-primary"
              style={{ width: `${usagePercent}%` }}
            />
          </div>
          {dashboard.schema && (
            <div className="mbs-4 flex flex-wrap gap-1.5">
              {dashboard.schema.tables.slice(0, 8).map((table) => (
                <span
                  key={table.name}
                  className="rounded-md bg-muted/60 px-2 py-1 text-xs"
                >
                  {table.name}
                </span>
              ))}
            </div>
          )}
        </section>
        <section className="rounded-xl p-4 bg-card shadow-card">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" />
            <p className="text-sm font-semibold">Автоматические проверки</p>
          </div>
          <div className="mbs-4 space-y-2.5">
            <HealthRow
              ok={Boolean(url?.startsWith("https://"))}
              label="HTTPS-адрес результата"
            />
            <HealthRow
              ok={Boolean(site?.siteSlug)}
              label="Изолированный поддомен проекта"
            />
            <HealthRow
              ok={deployed}
              label="Опубликованный артефакт"
              hint={
                site?.deployedAt
                  ? `${site.fileCount} ${plural(site.fileCount, 'файл', 'файла', 'файлов')} · ${new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(site.deployedAt))}`
                  : undefined
              }
            />
            <HealthRow
              ok={dashboard.status === "active"}
              label="Управляемая база данных"
              optional
            />
          </div>
        </section>
      </div>
      {hasOwnerRights(project.role) && !project.isInbox && (
        <ProjectGroupHintsCard project={project} onProjectUpdated={onProjectUpdated} />
      )}
    </div>
  );
}

function HealthRow({
  ok,
  label,
  optional = false,
  hint,
}: {
  ok: boolean;
  label: string;
  optional?: boolean;
  hint?: string;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-2 text-sm">
      <CheckCircle2
        className={cn(
          "size-4",
          ok ? "text-done" : "text-muted-foreground/40",
        )}
      />
      <span className={ok ? "" : "text-muted-foreground"}>{label}</span>
      {hint ? (
        <span className="ms-auto whitespace-nowrap text-xs text-muted-foreground">
          {hint}
        </span>
      ) : (
        optional &&
        !ok && (
          <span className="ms-auto text-xs text-muted-foreground">
            необязательно
          </span>
        )
      )}
    </div>
  );
}

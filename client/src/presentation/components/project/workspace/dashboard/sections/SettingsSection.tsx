import { useState } from "react";
import { Copy, Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type {
  AppDashboardSettings,
} from "@/application/project/ProjectRepository";
import {
  DeleteProjectDialog,
} from "@/presentation/components/project/DeleteProjectDialog";
import {
  SEGMENTS_CLASS,
  SectionHeader,
  StatusPill,
  segmentClass,
} from "./sectionUi";
import {
  AuthRow,
  ComingSoonAuthRow,
  GoogleAuthProviderRow,
} from "./SettingsAuthRows";
import type { DashboardContentProps } from "./types";

export function SettingsSection({
  project,
  site,
  dashboard,
  canEdit,
  dashboardSettings,
  members,
  onProjectUpdated,
  onDashboardSettingsUpdated,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [tab, setTab] = useState<"app" | "access" | "auth">("app");
  const [description, setDescription] = useState(
    dashboardSettings.profile.description || project.description || "",
  );
  const [mainRoute, setMainRoute] = useState(
    dashboardSettings.profile.mainRoute,
  );
  const [visibility, setVisibility] = useState(
    dashboardSettings.updatedAt
      ? dashboardSettings.profile.visibility
      : project.isPublic
        ? "public"
        : "private",
  );
  const [logoUrl, setLogoUrl] = useState(dashboardSettings.branding.logoUrl);
  const [socialImageUrl, setSocialImageUrl] = useState(
    dashboardSettings.branding.socialImageUrl,
  );
  const [showPlatformBadge, setShowPlatformBadge] = useState(
    dashboardSettings.branding.showPlatformBadge,
  );
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const saveProfile = async (): Promise<void> => {
    setSaving(true);
    try {
      let updated = project;
      if (project.description !== (description.trim() || null)) {
        updated = await projectRepository.update(project.id, {
          description: description.trim() || null,
        });
      }
      if (
        project.role === "owner" &&
        visibility === "public" &&
        !updated.isPublic
      ) {
        const published = await projectRepository.publish(project.id);
        updated = { ...updated, isPublic: true, publicSlug: published.slug };
      } else if (
        project.role === "owner" &&
        visibility === "private" &&
        updated.isPublic
      ) {
        await projectRepository.unpublish(project.id);
        updated = { ...updated, isPublic: false, publicIndexing: false };
      }
      const next = await projectRepository.updateAppDashboardSettings(
        project.id,
        {
          profile: { description: description.trim(), mainRoute, visibility },
          branding: {
            logoUrl: logoUrl.trim(),
            socialImageUrl: socialImageUrl.trim(),
            showPlatformBadge,
          },
        },
      );
      onDashboardSettingsUpdated(next);
      onProjectUpdated(updated);
      toast.success("Профиль и видимость приложения сохранены");
    } catch {
      toast.error("Не удалось сохранить настройки приложения");
    } finally {
      setSaving(false);
    }
  };
  const togglePublish = async (): Promise<void> => {
    setSaving(true);
    try {
      if (project.isPublic) {
        await projectRepository.unpublish(project.id);
        const next = await projectRepository.updateAppDashboardSettings(
          project.id,
          { profile: { visibility: "private" } },
        );
        onDashboardSettingsUpdated(next);
        setVisibility("private");
        onProjectUpdated({
          ...project,
          isPublic: false,
          publicIndexing: false,
        });
        toast.success("Публичная страница скрыта");
      } else {
        const published = await projectRepository.publish(project.id);
        const next = await projectRepository.updateAppDashboardSettings(
          project.id,
          { profile: { visibility: "public" } },
        );
        onDashboardSettingsUpdated(next);
        setVisibility("public");
        onProjectUpdated({
          ...project,
          isPublic: true,
          publicSlug: published.slug,
        });
        toast.success("Публичная страница опубликована");
      }
    } catch {
      toast.error("Не удалось изменить публикацию");
    } finally {
      setSaving(false);
    }
  };
  const toggleIndexing = async (): Promise<void> => {
    setSaving(true);
    try {
      await projectRepository.setPublicIndexing(
        project.id,
        !project.publicIndexing,
      );
      onProjectUpdated({ ...project, publicIndexing: !project.publicIndexing });
      toast.success(
        project.publicIndexing ? "Индексация отключена" : "Индексация включена",
      );
    } catch {
      toast.error("Не удалось изменить индексацию");
    } finally {
      setSaving(false);
    }
  };
  const updateAuth = async (
    patch: Partial<AppDashboardSettings["auth"]>,
  ): Promise<void> => {
    setSaving(true);
    try {
      const next = await projectRepository.updateAppDashboardSettings(
        project.id,
        { auth: patch },
      );
      onDashboardSettingsUpdated(next);
      toast.success("Настройки входа сохранены");
    } catch {
      toast.error("Не удалось сохранить настройки входа");
    } finally {
      setSaving(false);
    }
  };
  const downloadTemplate = (): void => {
    const payload = JSON.stringify(
      {
        version: 1,
        project: { name: project.name, icon: project.icon, description },
        dashboard: dashboardSettings,
      },
      null,
      2,
    );
    const url = URL.createObjectURL(
      new Blob([payload], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project.name.replace(/[^a-zа-я0-9_-]+/gi, "-").toLowerCase() || "project"}.projectsflow-template.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Шаблон скачан");
  };
  const createCopy = async (): Promise<void> => {
    setSaving(true);
    try {
      const copy = await projectRepository.create({
        name: `${project.name} — копия ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`,
      });
      const updated = await projectRepository.update(copy.id, {
        icon: project.icon,
        description: description.trim() || null,
        coverUrl: project.coverUrl,
        coverPosition: project.coverPosition,
      });
      await projectRepository.updateAppDashboardSettings(updated.id, {
        profile: dashboardSettings.profile,
        branding: dashboardSettings.branding,
        seo: dashboardSettings.seo,
        auth: dashboardSettings.auth,
        advanced: dashboardSettings.advanced,
        socialContent: dashboardSettings.socialContent,
      });
      toast.success("Копия конфигурации создана");
      window.location.assign(`/projects/${updated.id}`);
    } catch {
      toast.error("Не удалось создать копию");
    } finally {
      setSaving(false);
    }
  };
  const routes = site?.routes.length ? site.routes : ["/"];
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Настройки"
        description="Профиль приложения, публикация и запросы на внешние способы входа."
      />
      <div
        className={SEGMENTS_CLASS}
        role="tablist"
        aria-label="Настройки"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "app"}
          onClick={() => setTab("app")}
          className={segmentClass(tab === "app")}
        >
          Приложение
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "access"}
          onClick={() => setTab("access")}
          className={segmentClass(tab === "access")}
        >
          Доступ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "auth"}
          onClick={() => setTab("auth")}
          className={segmentClass(tab === "auth")}
        >
          Вход
        </button>
      </div>
      {tab === "app" && (
        <div className="space-y-4">
          <section className="max-w-3xl space-y-4 rounded-xl p-4 bg-card shadow-card">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Логотип приложения</span>
                <input
                  value={logoUrl}
                  onChange={(event) => setLogoUrl(event.target.value)}
                  placeholder="https://cdn.example.com/logo.png"
                  disabled={!canEdit || saving}
                  className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
                />
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt="Предпросмотр логотипа"
                    className="size-14 rounded-xl border object-cover"
                  />
                )}
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Изображение для соцсетей</span>
                <input
                  value={socialImageUrl}
                  onChange={(event) => setSocialImageUrl(event.target.value)}
                  placeholder="https://cdn.example.com/social-1200x630.png"
                  disabled={!canEdit || saving}
                  className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
                />
                {socialImageUrl && (
                  <img
                    src={socialImageUrl}
                    alt="Превью для соцсетей"
                    className="h-20 w-full rounded-lg border object-cover"
                  />
                )}
              </label>
            </div>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Описание приложения</span>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                disabled={!canEdit || saving}
                rows={4}
                className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">
                Начальная страница Preview
              </span>
              <select
                value={mainRoute}
                onChange={(event) => setMainRoute(event.target.value)}
                disabled={!canEdit || saving}
                className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
              >
                {routes.map((route) => (
                  <option key={route} value={route}>
                    {route}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">
                Видимость страницы проекта
              </span>
              <select
                value={visibility}
                onChange={(event) =>
                  setVisibility(event.target.value as "public" | "private")
                }
                disabled={project.role !== "owner" || saving}
                className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
              >
                <option value="private">Только участники проекта</option>
                <option value="public">Публичная страница</option>
              </select>
              <span className="text-xs text-muted-foreground">
                Сохраняется вместе с профилем и реально публикует либо скрывает
                общую страницу проекта.
              </span>
            </label>
            <Button
              disabled={!canEdit || saving || !mainRoute.startsWith("/")}
              onClick={() => void saveProfile()}
            >
              {saving && <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />}
              Сохранить профиль
            </Button>
            <button
              type="button"
              role="switch"
              aria-checked={showPlatformBadge}
              disabled={!canEdit || saving}
              onClick={() => setShowPlatformBadge((value) => !value)}
              className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-start text-sm"
            >
              <span>
                <span className="block font-medium">
                  Badge «Создано в ProjectsFlow»
                </span>
                <span className="mbs-0.5 block text-xs text-muted-foreground">
                  Настройка сохраняется вместе с профилем и доступна
                  публикатору.
                </span>
              </span>
              <span
                className={cn(
                  "h-5 w-9 rounded-full p-0.5 transition-colors",
                  showPlatformBadge ? "bg-primary" : "bg-foreground/20",
                )}
              >
                <span
                  className={cn(
                    "block size-4 rounded-full bg-white shadow motion-safe:transition-transform",
                    showPlatformBadge && "translate-x-4",
                  )}
                />
              </span>
            </button>
          </section>
          <section className="max-w-3xl rounded-xl p-4 bg-card shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">
                  Публичная страница проекта
                </p>
                <p className="mbs-1 text-xs text-muted-foreground">
                  {project.isPublic
                    ? `Опубликована${project.publicSlug ? ` · /p/${project.publicSlug}` : ""}`
                    : "Доступна только участникам проекта"}
                </p>
              </div>
              <Button
                variant={project.isPublic ? "outline" : "default"}
                size="sm"
                disabled={saving || project.role !== "owner"}
                onClick={() => void togglePublish()}
              >
                {project.isPublic ? "Скрыть" : "Опубликовать"}
              </Button>
            </div>
            {project.isPublic && (
              <button
                type="button"
                role="switch"
                aria-checked={project.publicIndexing}
                disabled={saving || project.role !== "owner"}
                onClick={() => void toggleIndexing()}
                className="mbs-4 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-start text-sm"
              >
                <span>
                  <span className="block font-medium">
                    Индексация поисковиками
                  </span>
                  <span className="mbs-0.5 block text-xs text-muted-foreground">
                    Управляет реальным publicIndexing проекта.
                  </span>
                </span>
                <span
                  className={cn(
                    "h-5 w-9 rounded-full p-0.5 transition-colors",
                    project.publicIndexing
                      ? "bg-primary"
                      : "bg-foreground/20",
                  )}
                >
                  <span
                    className={cn(
                      "block size-4 rounded-full bg-white shadow motion-safe:transition-transform",
                      project.publicIndexing && "translate-x-4",
                    )}
                  />
                </span>
              </button>
            )}
          </section>
          <section className="max-w-3xl overflow-clip rounded-xl bg-card shadow-card">
            <div className="bg-panel px-4 py-3">
              <p className="text-sm font-semibold">Копирование и шаблоны</p>
              <p className="mbs-1 text-xs text-muted-foreground">
                Копия переносит профиль и конфигурацию Dashboard в новый проект.
                Репозиторий и рабочие данные не дублируются скрытно.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 p-4">
              <Button
                variant="outline"
                disabled={!canEdit || saving}
                onClick={() => void createCopy()}
              >
                <Copy className="me-1.5 size-4" />
                Создать копию
              </Button>
              <Button variant="outline" onClick={downloadTemplate}>
                <Download className="me-1.5 size-4" />
                Скачать шаблон
              </Button>
            </div>
          </section>
          {project.role === "owner" && (
            <section className="max-w-3xl rounded-xl border border-destructive/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-destructive">
                    Опасная зона
                  </p>
                  <p className="mbs-1 text-xs text-muted-foreground">
                    Удаление проекта необратимо; GitHub-репозиторий останется на
                    GitHub.
                  </p>
                </div>
                <Button
                  variant="destructive"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="me-1.5 size-4" />
                  Удалить приложение
                </Button>
              </div>
            </section>
          )}
        </div>
      )}
      {tab === "access" && (
        <section className="max-w-3xl overflow-clip rounded-xl bg-card shadow-card">
          <div className="divide-y">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <span>
                <span className="block text-sm font-medium">
                  Участники ProjectsFlow
                </span>
                <span className="mbs-1 block text-xs text-muted-foreground">
                  Доступ к Dashboard проверяется сервером по роли проекта.
                </span>
              </span>
              <StatusPill tone="ok">Включено</StatusPill>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <span>
                <span className="block text-sm font-medium">
                  Runtime-сессии приложения
                </span>
                <span className="mbs-1 block text-xs text-muted-foreground">
                  {dashboard.status === "active"
                    ? "App Database активна; правила CRUD применяются к каждой таблице."
                    : "Статический результат не использует runtime-базу и пользовательские сессии."}
                </span>
              </span>
              <StatusPill tone={dashboard.status === "active" ? "ok" : "muted"}>
                {dashboard.status === "active" ? "Активно" : "Не требуется"}
              </StatusPill>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <span>
                <span className="block text-sm font-medium">
                  GitHub-доступ воркера
                </span>
                <span className="mbs-1 block text-xs text-muted-foreground">
                  Токен выдаётся через project-scoped delegation и не
                  показывается в Dashboard.
                </span>
              </span>
              <StatusPill tone={project.gitRepoUrl ? "ok" : "warn"}>
                {project.gitRepoUrl ? "Репо подключён" : "Нет репо"}
              </StatusPill>
            </div>
          </div>
        </section>
      )}
      {tab === "auth" && (
        <section className="max-w-3xl overflow-clip rounded-xl bg-card shadow-card">
          <div className="bg-panel px-4 py-3">
            <p className="text-sm font-semibold">Способы входа</p>
            <p className="mbs-1 text-xs text-muted-foreground">
              Email применяется к runtime API сразу. Внешние провайдеры
              переходят в настройку и не считаются включёнными без ключей и
              callback.
            </p>
          </div>
          <div className="divide-y">
            <AuthRow
              name="Email и пароль"
              state={
                dashboardSettings.auth.emailPassword ? "enabled" : "disabled"
              }
              disabled={!canEdit || saving}
              onClick={() =>
                void updateAuth({
                  emailPassword: !dashboardSettings.auth.emailPassword,
                })
              }
            />
            <GoogleAuthProviderRow
              projectId={project.id}
              siteSlug={site?.siteSlug ?? null}
              canEdit={canEdit}
            />
            <ComingSoonAuthRow name="Microsoft" />
            <ComingSoonAuthRow name="Facebook" />
            <ComingSoonAuthRow name="Apple" />
            <ComingSoonAuthRow name="Single Sign-on (SSO)" />
          </div>
        </section>
      )}
      <DeleteProjectDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        projectId={project.id}
        projectName={project.name}
        otherMemberCount={Math.max(0, members.length - 1)}
        onDeleted={() => window.location.assign("/projects")}
      />
    </div>
  );
}

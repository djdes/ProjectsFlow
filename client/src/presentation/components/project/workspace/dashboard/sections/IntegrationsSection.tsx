import { useState } from "react";
import { plural } from '@/lib/i18n/runtime';
import { Database, Github, Globe2, Link2, Loader2, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { formatDashboardBytes } from "../dashboardConfig";
import { SectionHeader, StatusPill } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function IntegrationsSection({
  project,
  dashboard,
  site,
  canEdit,
  dashboardSettings,
  onOpenPreview,
  onDashboardSettingsUpdated,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [saving, setSaving] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState(
    dashboardSettings.integrations.webhookUrl,
  );
  const [emailSender, setEmailSender] = useState(
    dashboardSettings.integrations.emailSender,
  );
  const [oauthIssuer, setOauthIssuer] = useState(
    dashboardSettings.integrations.oauthIssuer,
  );
  const integrations = [
    {
      id: "github",
      name: "GitHub",
      description: project.gitRepoUrl ?? "Репозиторий проекта не подключён.",
      icon: Github,
      connected: Boolean(project.gitRepoUrl),
      href: project.gitRepoUrl,
    },
    {
      id: "kb",
      name: "База знаний",
      description:
        project.kbKind === "github"
          ? "Документы синхронизируются с GitHub."
          : project.kbKind === "local"
            ? "Используется локальная база знаний ProjectsFlow."
            : "База знаний не создана.",
      icon: Link2,
      connected: project.kbKind !== "none",
      href: null,
    },
    {
      id: "database",
      name: "App Database",
      description:
        dashboard.status === "active"
          ? `${dashboard.schema?.tables.length ?? 0} ${plural(dashboard.schema?.tables.length ?? 0, 'таблица', 'таблицы', 'таблиц')} · ${formatDashboardBytes(dashboard.usageBytes)}`
          : "Управляемая база приложения не создана.",
      icon: Database,
      connected: dashboard.status === "active",
      href: null,
    },
    {
      id: "site",
      name: "Публикация",
      description: site?.deployedAt
        ? `Обновлено ${new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" }).format(new Date(site.deployedAt))}`
        : "Результат ещё не опубликован.",
      icon: Globe2,
      connected: Boolean(site?.deployedAt),
      href: null,
    },
  ] as const;
  const requestIntegration = async (
    id: "email" | "webhooks" | "oauth",
  ): Promise<void> => {
    setSaving(id);
    try {
      const nextValue =
        dashboardSettings.integrations[id] === "pending"
          ? "disabled"
          : "pending";
      const next = await projectRepository.updateAppDashboardSettings(
        project.id,
        { integrations: { [id]: nextValue } },
      );
      onDashboardSettingsUpdated(next);
      toast.success(
        nextValue === "pending"
          ? "Запрос на подключение сохранён"
          : "Запрос отменён",
      );
    } catch {
      toast.error("Не удалось изменить интеграцию");
    } finally {
      setSaving(null);
    }
  };
  const saveConnections = async (): Promise<void> => {
    setSaving("config");
    try {
      const next = await projectRepository.updateAppDashboardSettings(
        project.id,
        {
          integrations: {
            emailSender: emailSender.trim(),
            webhookUrl: webhookUrl.trim(),
            oauthIssuer: oauthIssuer.trim(),
            email: emailSender.trim() ? "configured" : "disabled",
            webhooks: webhookUrl.trim() ? "pending" : "disabled",
            oauth: oauthIssuer.trim() ? "configured" : "disabled",
          },
        },
      );
      onDashboardSettingsUpdated(next);
      toast.success("Параметры подключений сохранены");
    } catch {
      toast.error("Проверьте HTTPS-адреса и повторите");
    } finally {
      setSaving(null);
    }
  };
  const testWebhook = async (): Promise<void> => {
    setSaving("webhook-test");
    try {
      let settings = dashboardSettings;
      if (webhookUrl.trim() !== dashboardSettings.integrations.webhookUrl) {
        settings = await projectRepository.updateAppDashboardSettings(
          project.id,
          {
            integrations: {
              webhookUrl: webhookUrl.trim(),
              webhooks: "pending",
            },
          },
        );
      }
      settings = await projectRepository.testAppWebhook(project.id);
      onDashboardSettingsUpdated(settings);
      toast[
        settings.integrations.webhooks === "configured" ? "success" : "error"
      ](
        settings.integrations.webhooks === "configured"
          ? "Тестовый webhook доставлен"
          : "Webhook ответил ошибкой",
      );
    } catch {
      toast.error("Тестовый webhook не доставлен");
    } finally {
      setSaving(null);
    }
  };
  const external = [
    {
      id: "email" as const,
      name: "Email",
      description: "Транзакционные письма и уведомления приложения.",
    },
    {
      id: "webhooks" as const,
      name: "Webhooks",
      description: "Исходящие события для внешних систем.",
    },
    {
      id: "oauth" as const,
      name: "OAuth",
      description: "Вход через внешних провайдеров.",
    },
  ];
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Интеграции"
        description="Подключённые ресурсы показаны сразу; внешние сервисы можно отправить на настройку без ложного статуса «готово»."
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {integrations.map((integration) => {
          const Icon = integration.icon;
          const content = (
            <div className="flex items-start gap-3">
              <span className="grid size-10 place-items-center rounded-lg bg-muted">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{integration.name}</span>
                  <StatusPill tone={integration.connected ? "ok" : "muted"}>
                    {integration.connected ? "Подключено" : "Не настроено"}
                  </StatusPill>
                </span>
                <span className="mbs-1 block break-all text-sm leading-6 text-muted-foreground">
                  {integration.description}
                </span>
              </span>
            </div>
          );
          return integration.href ? (
            <a
              key={integration.id}
              href={integration.href}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl p-4 transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring bg-card shadow-card"
            >
              {content}
            </a>
          ) : (
            <section key={integration.id} className="rounded-xl p-4 bg-card shadow-card">
              {content}
              {integration.id === "site" && integration.connected && (
                <Button
                  className="mbs-3"
                  size="sm"
                  variant="outline"
                  onClick={onOpenPreview}
                >
                  Открыть Preview
                </Button>
              )}
            </section>
          );
        })}
      </div>
      <section className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="bg-panel px-4 py-3">
          <p className="text-sm font-semibold">Внешние подключения</p>
          <p className="mbs-1 text-xs text-muted-foreground">
            Статус «Ожидает настройки» означает сохранённый запрос, а не
            завершённое подключение.
          </p>
        </div>
        <div className="divide-y">
          {external.map((item) => {
            const state = dashboardSettings.integrations[item.id];
            const pending = state === "pending";
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-3 px-4 py-4"
              >
                <Plug className="size-4 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.description}
                  </span>
                </span>
                <StatusPill
                  tone={
                    state === "configured"
                      ? "ok"
                      : pending || state === "error"
                        ? "warn"
                        : "muted"
                  }
                >
                  {state === "configured"
                    ? "Настроено"
                    : state === "error"
                      ? "Ошибка"
                      : pending
                        ? "Ожидает настройки"
                        : "Выключено"}
                </StatusPill>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canEdit || saving !== null}
                  onClick={() => void requestIntegration(item.id)}
                >
                  {saving === item.id && (
                    <Loader2 className="me-1.5 size-3.5 motion-safe:animate-spin" />
                  )}
                  {pending ? "Отменить" : "Запросить"}
                </Button>
              </div>
            );
          })}
        </div>
      </section>
      <section className="max-w-3xl space-y-4 rounded-xl p-4 bg-card shadow-card">
        <div>
          <p className="text-sm font-semibold">Параметры подключений</p>
          <p className="mbs-1 text-xs leading-5 text-muted-foreground">
            Секреты здесь не отображаются. Webhook проверяется реальным тестовым
            POST-запросом; локальные и приватные адреса сервер блокирует.
          </p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">HTTPS-адрес вебхука</span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={webhookUrl}
              onChange={(event) => setWebhookUrl(event.target.value)}
              placeholder="https://hooks.example.com/projectsflow"
              disabled={!canEdit || saving !== null}
              className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!canEdit || saving !== null || !webhookUrl.trim()}
              onClick={() => void testWebhook()}
            >
              {saving === "webhook-test" && (
                <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
              )}
              Проверить
            </Button>
          </div>
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Email отправителя</span>
          <input
            value={emailSender}
            onChange={(event) => setEmailSender(event.target.value)}
            placeholder="ProjectsFlow <hello@example.com>"
            disabled={!canEdit || saving !== null}
            className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">OAuth / OIDC issuer</span>
          <input
            value={oauthIssuer}
            onChange={(event) => setOauthIssuer(event.target.value)}
            placeholder="https://accounts.example.com"
            disabled={!canEdit || saving !== null}
            className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
          />
        </label>
        <Button
          disabled={!canEdit || saving !== null}
          onClick={() => void saveConnections()}
        >
          {saving === "config" && (
            <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
          )}
          Сохранить подключения
        </Button>
      </section>
    </div>
  );
}

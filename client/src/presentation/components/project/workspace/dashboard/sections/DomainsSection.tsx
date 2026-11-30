import { useState } from "react";
import { Copy, ExternalLink, Globe2, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { siteResultDisplayUrl, siteResultUrl } from "@/lib/publicBoardUrl";
import { normalizeCustomDomain } from "../dashboardConfig";
import { SectionHeader, StatusPill } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function DomainsSection({
  project,
  site,
  canEdit,
  dashboardSettings,
  onDashboardSettingsUpdated,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const builtIn = site?.siteSlug ? siteResultDisplayUrl(site.siteSlug) : null;
  const [hostname, setHostname] = useState(
    dashboardSettings.customDomain.hostname ?? "",
  );
  const [saving, setSaving] = useState(false);
  const copy = async (): Promise<void> => {
    if (!site?.siteSlug) return;
    await navigator.clipboard.writeText(siteResultUrl(site.siteSlug));
    toast.success("Адрес скопирован");
  };
  const custom = normalizeCustomDomain(hostname);
  const saveCustomDomain = async (): Promise<void> => {
    if (hostname.trim() && !custom) {
      toast.error("Введите домен вида app.example.com");
      return;
    }
    setSaving(true);
    try {
      const next = await projectRepository.updateAppDashboardSettings(
        project.id,
        { customDomain: { hostname: custom } },
      );
      onDashboardSettingsUpdated(next);
      setHostname(next.customDomain.hostname ?? "");
      toast.success(
        custom
          ? "Домен отправлен на проверку"
          : "Пользовательский домен удалён",
      );
    } catch {
      toast.error("Не удалось сохранить домен");
    } finally {
      setSaving(false);
    }
  };
  const verify = async (): Promise<void> => {
    setSaving(true);
    try {
      const next = await projectRepository.verifyAppCustomDomain(project.id);
      onDashboardSettingsUpdated(next);
      toast[next.customDomain.status === "verified" ? "success" : "error"](
        next.customDomain.status === "verified"
          ? "CNAME подтверждён"
          : (next.customDomain.error ?? "CNAME пока не подтверждён"),
      );
    } catch {
      toast.error("Не удалось проверить DNS");
    } finally {
      setSaving(false);
    }
  };
  const domainState = dashboardSettings.customDomain.status;
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Домены"
        description="Встроенный адрес работает сразу; пользовательский домен проверяется по реальной DNS-записи CNAME."
      />
      <section className="rounded-xl p-4 bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <Globe2 className="size-5" />
            </span>
            <div>
              <p className="text-sm font-medium">Встроенный URL</p>
              <p className="mbs-1 break-all text-sm text-muted-foreground">
                {builtIn ?? "Появится после подготовки результата"}
              </p>
              <p className="mbs-1 text-xs text-muted-foreground">
                HTTPS и поддомен выдаются автоматически.
              </p>
            </div>
          </div>
          {builtIn && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => void copy()}>
                <Copy className="me-1.5 size-3.5" />
                Копировать
              </Button>
              <Button asChild size="sm">
                <a
                  href={siteResultUrl(site!.siteSlug!)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="me-1.5 size-3.5" />
                  Открыть
                </a>
              </Button>
            </div>
          )}
        </div>
      </section>
      <section className="max-w-3xl rounded-xl p-4 bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Пользовательский домен</p>
            <p className="mbs-1 text-xs text-muted-foreground">
              Добавьте CNAME на{" "}
              <code className="rounded bg-muted px-1">
                {site?.siteSlug ?? "project"}.projectsflow.ru
              </code>
              , затем нажмите «Проверить DNS».
            </p>
          </div>
          {domainState !== "none" && (
            <StatusPill tone={domainState === "verified" ? "ok" : "warn"}>
              {domainState === "verified"
                ? "Подтверждён"
                : domainState === "error"
                  ? "Нужна настройка"
                  : "Ожидает DNS"}
            </StatusPill>
          )}
        </div>
        <label className="mbs-4 block">
          <span className="sr-only">Пользовательский домен</span>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={hostname}
              onChange={(event) => setHostname(event.target.value)}
              placeholder="app.example.com"
              disabled={!canEdit || saving}
              className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm"
            />
            <Button
              onClick={() => void saveCustomDomain()}
              disabled={!canEdit || saving}
            >
              {saving && <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />}
              Сохранить
            </Button>
            {dashboardSettings.customDomain.hostname && (
              <Button
                variant="outline"
                onClick={() => void verify()}
                disabled={!canEdit || saving}
              >
                <RefreshCw className="me-1.5 size-4" />
                Проверить DNS
              </Button>
            )}
          </div>
        </label>
        {dashboardSettings.customDomain.error && (
          <p className="mbs-3 text-sm text-warning">
            {dashboardSettings.customDomain.error}
          </p>
        )}
        {dashboardSettings.customDomain.lastCheckedAt && (
          <p className="mbs-2 text-xs text-muted-foreground">
            Последняя проверка:{" "}
            {new Intl.DateTimeFormat("ru-RU", {
              dateStyle: "short",
              timeStyle: "short",
            }).format(new Date(dashboardSettings.customDomain.lastCheckedAt))}
          </p>
        )}
      </section>
    </div>
  );
}

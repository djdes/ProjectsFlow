import { useState } from "react";
import { Copy, Download, ExternalLink, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { siteResultDisplayUrl, siteResultUrl } from "@/lib/publicBoardUrl";
import { cn } from "@/lib/utils";
import {
  buildProjectApiMarkdown,
  buildProjectOpenApi,
} from "../dashboardConfig";
import {
  NotConnected,
  SEGMENTS_CLASS,
  SectionHeader,
  segmentClass,
} from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function ApiSection({
  project,
  dashboard,
  site,
}: DashboardContentProps): React.ReactElement {
  const [tab, setTab] = useState<"docs" | "sdk" | "openapi">("docs");
  const tableNames = dashboard.schema?.tables.map((table) => table.name) ?? [];
  const runtimeUrl = site?.siteSlug ? siteResultUrl(site.siteSlug) : null;
  const openApi = buildProjectOpenApi(
    project.id,
    tableNames,
    runtimeUrl ?? undefined,
  );
  const copy = async (value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Скопировано");
    } catch {
      toast.error("Браузер не разрешил доступ к буферу обмена");
    }
  };
  const downloadOpenApi = (): void => {
    const url = URL.createObjectURL(
      new Blob([openApi], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project.name.replace(/[^a-zа-я0-9_-]+/gi, "-").toLowerCase() || "projectsflow-app"}-openapi.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const sdkSnippet = `const API_URL = ${JSON.stringify(runtimeUrl ?? "https://<ваш-сайт>.projectsflow.ru")};

export async function appRequest(path, options = {}) {
  const token = localStorage.getItem("app_token");
  const response = await fetch(\`\${API_URL}\${path}\`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: \`Bearer \${token}\` } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(await response.text());
  return response.status === 204 ? null : response.json();
}`;
  const llmContext = buildProjectApiMarkdown(
    project.name,
    project.id,
    tableNames,
    runtimeUrl ?? undefined,
  );
  const methods = [
    {
      method: "GET",
      suffix: "",
      label: "Получить и отфильтровать записи",
      tone: "pf-tone-green",
    },
    {
      method: "POST",
      suffix: "",
      label: "Создать запись",
      tone: "pf-tone-blue",
    },
    {
      method: "PATCH",
      suffix: "/{id}",
      label: "Изменить запись по ID",
      tone: "pf-tone-yellow",
    },
    {
      method: "DELETE",
      suffix: "/{id}",
      label: "Удалить запись по ID (обратимо)",
      tone: "pf-tone-red",
    },
    {
      method: "POST",
      suffix: "/bulk",
      label: "Создать до 100 записей за запрос",
      tone: "pf-tone-blue",
    },
    {
      method: "PUT",
      suffix: "/bulk",
      label: "Обновить до 100 записей списком",
      tone: "pf-tone-purple",
    },
    {
      method: "POST",
      suffix: "/update-many",
      label: "Обновить записи по условию",
      tone: "pf-tone-purple",
    },
    {
      method: "POST",
      suffix: "/{id}/restore",
      label: "Восстановить удалённую запись",
      tone: "pf-tone-green",
    },
  ] as const;
  return (
    <div className="space-y-5">
      <SectionHeader
        title="API"
        description="Документация создаётся из опубликованной схемы приложения. Ключи и приватные значения не показываются."
      />
      <div
        className={SEGMENTS_CLASS}
        role="tablist"
        aria-label="API документация"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "docs"}
          onClick={() => setTab("docs")}
          className={segmentClass(tab === "docs")}
        >
          Endpoints
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "openapi"}
          onClick={() => setTab("openapi")}
          className={segmentClass(tab === "openapi")}
        >
          OpenAPI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "sdk"}
          onClick={() => setTab("sdk")}
          className={segmentClass(tab === "sdk")}
        >
          JavaScript SDK
        </button>
      </div>
      {tab === "docs" ? (
        <div className="space-y-3">
          {tableNames.length ? (
            tableNames.map((table) => (
              <section
                key={table}
                className="overflow-clip rounded-xl bg-card shadow-card"
              >
                <div className="bg-panel px-3 py-2">
                  <p className="font-mono text-xs font-semibold">{table}</p>
                  <p className="mbs-1 text-xs text-muted-foreground">
                    {runtimeUrl
                      ? siteResultDisplayUrl(site!.siteSlug!)
                      : "Полный адрес появится после публикации результата"}
                  </p>
                </div>
                <div className="divide-y">
                  {methods.map((endpoint) => (
                    <div
                      key={`${endpoint.method} ${endpoint.suffix}`}
                      className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5"
                    >
                      <span
                        className={cn(
                          // Метод — категория (как в Swagger), цвет — тон Notion: в светлой
                          // теме тёмный текст на пастели, в тёмной — цветной текст на тинте.
                          "w-fit rounded-sm bg-tone-bg px-2 py-1 font-mono text-2xs font-semibold text-tone-fg dark:text-tone",
                          endpoint.tone,
                        )}
                      >
                        {endpoint.method}
                      </span>
                      <span className="min-w-0">
                        <code className="block truncate text-xs">
                          /api/data/{table}
                          {endpoint.suffix}
                        </code>
                        <span className="mbs-0.5 block text-xs text-muted-foreground">
                          {endpoint.label}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() =>
                          void copy(
                            `${runtimeUrl ?? ""}/api/data/${table}${endpoint.suffix}`,
                          )
                        }
                        aria-label={`Скопировать ${endpoint.method} ${table}${endpoint.suffix}`}
                        disabled={!runtimeUrl}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </section>
            ))
          ) : (
            <NotConnected
              title="API пока пуст"
              description="В приложении нет опубликованных таблиц, поэтому endpoints не генерируются."
            />
          )}
        </div>
      ) : tab === "sdk" ? (
        <div className="overflow-clip rounded-xl bg-panel">
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-be px-3 py-2 text-xs text-muted-foreground">
            <span>projectsflow-app.js</span>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => void copy(sdkSnippet)}
            >
              <Copy className="me-1.5 size-3.5" />
              Копировать SDK
            </Button>
          </div>
          <pre className="max-h-[520px] overflow-auto p-4 font-mono text-xs leading-6 text-foreground">
            <code>{sdkSnippet}</code>
          </pre>
        </div>
      ) : (
        <div className="overflow-clip rounded-xl bg-panel">
          <div className="flex h-11 items-center justify-between border-be px-3 text-xs text-muted-foreground">
            <span>openapi.json</span>
            <div className="flex gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={downloadOpenApi}
              >
                <Download className="me-1.5 size-3.5" />
                Скачать
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => void copy(openApi)}
              >
                <Copy className="me-1.5 size-3.5" />
                Копировать
              </Button>
            </div>
          </div>
          <pre className="max-h-[520px] overflow-auto p-4 font-mono text-xs leading-6 text-foreground">
            <code>{openApi}</code>
          </pre>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void copy(llmContext)}
        >
          <Sparkles className="me-1.5 size-3.5" />
          Скопировать для LLM
        </Button>
        {runtimeUrl && (
          <Button variant="outline" size="sm" asChild>
            <a
              href={`${runtimeUrl}/api/auth/config`}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink className="me-1.5 size-3.5" />
              Проверить runtime
            </a>
          </Button>
        )}
      </div>
      <div className="rounded-xl border border-warning/20 bg-warning/5 p-4 text-sm">
        <p className="font-medium">Аутентификация</p>
        <p className="mbs-1 text-muted-foreground">
          Runtime API использует сессию опубликованного приложения и правила
          доступа таблицы; приватные ключи здесь не показываются.
        </p>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { plural } from '@/lib/i18n/runtime';
import { BarChart3, Globe2, Loader2 } from "lucide-react";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type { AppTraffic } from "@/application/project/ProjectRepository";
import { SectionHeader } from "./sectionUi";
import type { DashboardContentProps } from "./types";

const APP_TRAFFIC_CLASS_LABELS: Record<
  "desktop" | "mobile" | "bot" | "other",
  string
> = {
  desktop: "Компьютеры",
  mobile: "Телефоны",
  bot: "Боты",
  other: "Другое",
};

// Аналитика раздваивается: «Приложение» — обезличенный трафик опубликованного сайта (db/137,
// без IP/raw UA), «Карточка проекта» — внутренние просмотры страницы проекта в ProjectsFlow.
export function AnalyticsSection({
  project,
  analytics,
  dashboard,
  site,
  members,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [scope, setScope] = useState<"app" | "project">("app");
  const published = Boolean(site?.deployedAt);
  const [traffic, setTraffic] = useState<AppTraffic | null>(null);
  const [trafficState, setTrafficState] = useState<
    "idle" | "loading" | "error"
  >("idle");

  useEffect(() => {
    if (scope !== "app" || !published) return;
    let cancelled = false;
    setTrafficState("loading");
    void projectRepository
      .getAppTraffic(project.id, 28)
      .then((next) => {
        if (cancelled) return;
        setTraffic(next);
        setTrafficState("idle");
      })
      .catch(() => {
        if (!cancelled) setTrafficState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [scope, published, project.id, projectRepository]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Аналитика"
        description="Трафик опубликованного приложения и внутренние просмотры карточки проекта."
        action={
          <div className="inline-flex rounded-lg border p-0.5">
            {(
              [
                ["app", "Приложение"],
                ["project", "Карточка проекта"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setScope(value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  scope === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      {scope === "app" ? (
        <AppTrafficView
          published={published}
          traffic={traffic}
          state={trafficState}
          routes={site?.routes.length ?? 0}
        />
      ) : (
        <ProjectCardAnalyticsView
          analytics={analytics}
          dashboard={dashboard}
          site={site}
          members={members}
        />
      )}
    </div>
  );
}

// Трафик опубликованного приложения. Только агрегаты (визиты/сессии по дням + грубые корзины
// клиента) — никаких «топ путей»/фасетов по данным приложения (раздел 4 плана).
function AppTrafficView({
  published,
  traffic,
  state,
  routes,
}: {
  published: boolean;
  traffic: AppTraffic | null;
  state: "idle" | "loading" | "error";
  routes: number;
}): React.ReactElement {
  if (!published) {
    return (
      <div className="grid min-h-64 place-items-center rounded-xl border border-dashed bg-panel px-6 text-center">
        <div>
          <Globe2 className="mx-auto mbe-3 size-7 text-muted-foreground opacity-60" />
          <p className="text-sm font-medium">Приложение ещё не опубликовано</p>
          <p className="mx-auto mbs-1 max-w-sm text-xs text-muted-foreground">
            Как только вы опубликуете сайт, здесь появится обезличенный трафик:
            визиты, уникальные сессии и типы устройств. Мы не храним IP и
            User-Agent.
          </p>
        </div>
      </div>
    );
  }
  if (state === "loading" && !traffic) {
    return (
      <div className="grid min-h-64 place-items-center rounded-xl text-sm text-muted-foreground bg-card shadow-card">
        <Loader2 className="size-5 motion-safe:animate-spin" />
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="grid min-h-64 place-items-center rounded-xl text-sm text-muted-foreground bg-card shadow-card">
        Не удалось загрузить трафик приложения.
      </div>
    );
  }
  const perDay = traffic?.perDay ?? [];
  const dailyMax = Math.max(1, ...perDay.map((day) => day.visits), 0);
  const metrics = [
    { label: "Визиты", value: traffic?.totalVisits ?? 0 },
    { label: "Уникальные сессии", value: traffic?.totalSessions ?? 0 },
    { label: "Маршрутов сайта", value: routes },
    { label: "Окно, дней", value: traffic?.windowDays ?? 28 },
  ];
  const classes = (["desktop", "mobile", "bot", "other"] as const).map(
    (cls) => ({
      cls,
      label: APP_TRAFFIC_CLASS_LABELS[cls],
      value: traffic?.byClass[cls] ?? 0,
    }),
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <section key={metric.label} className="rounded-xl p-4 bg-card shadow-card">
            <p className="text-xs font-medium text-muted-foreground">
              {metric.label}
            </p>
            <p className="mbs-3 text-2xl font-semibold">{metric.value}</p>
          </section>
        ))}
      </div>
      <section className="rounded-xl p-4 bg-card shadow-card">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Визиты по дням</h3>
        </div>
        {perDay.length ? (
          <div
            className="mbs-5 flex h-44 items-end gap-1 overflow-x-auto"
            aria-label="График визитов приложения"
          >
            {perDay.map((day, i) => (
              <div
                key={day.date}
                className="group flex min-w-3 flex-1 flex-col items-center justify-end gap-1"
                title={`${day.date}: ${day.visits} ${plural(day.visits, 'визит', 'визита', 'визитов')}, ${day.sessions} ${plural(day.sessions, 'сессия', 'сессии', 'сессий')}`}
              >
                {/* Столбики вырастают на пружине один за другим (pf-bar-grow, styles/motion.css). */}
                <span
                  className="pf-bar-grow w-full rounded-bs bg-primary/75 transition-colors group-hover:bg-primary"
                  style={{
                    height: `${Math.max(day.visits ? 6 : 2, (day.visits / dailyMax) * 132)}px`,
                    '--i': i,
                  } as React.CSSProperties}
                />
                <span className="hidden text-2xs text-muted-foreground xl:block">
                  {day.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mbs-5 grid min-h-28 place-items-center text-sm text-muted-foreground">
            За выбранный период визитов не было.
          </div>
        )}
      </section>
      <section className="rounded-xl p-4 bg-card shadow-card">
        <h3 className="text-sm font-semibold">Типы клиентов</h3>
        <div className="mbs-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {classes.map((item) => (
            <div key={item.cls} className="rounded-lg bg-panel px-3 py-2">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="mbs-1 text-lg font-semibold tabular-nums">
                {item.value}
              </p>
            </div>
          ))}
        </div>
        <p className="mbs-3 text-xs text-muted-foreground">
          Обезличенная статистика: без IP и User-Agent, сессии считаются по
          посуточно ротируемому ключу.
        </p>
      </section>
    </>
  );
}

// Внутренние просмотры карточки проекта в ProjectsFlow (существующая метрика ProjectAnalytics).
function ProjectCardAnalyticsView({
  analytics,
  dashboard,
  site,
  members,
}: {
  analytics: DashboardContentProps["analytics"];
  dashboard: DashboardContentProps["dashboard"];
  site: DashboardContentProps["site"];
  members: DashboardContentProps["members"];
}): React.ReactElement {
  const tableCount = dashboard.schema?.tables.length ?? 0;
  const routes = site?.routes.length ?? 0;
  const dailyMax = Math.max(
    1,
    ...(analytics?.perDay.map((day) => day.count) ?? [0]),
  );
  const uniqueViewers = analytics?.viewers.length ?? 0;
  const metrics = [
    { label: "Просмотры", value: analytics?.totalViews ?? 0 },
    { label: "Зрители", value: uniqueViewers },
    { label: "Маршруты", value: routes },
    { label: "Таблицы", value: tableCount },
  ];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <section key={metric.label} className="rounded-xl p-4 bg-card shadow-card">
            <p className="text-xs font-medium text-muted-foreground">
              {metric.label}
            </p>
            <p className="mbs-3 text-2xl font-semibold">{metric.value}</p>
          </section>
        ))}
      </div>
      <section className="rounded-xl p-4 bg-card shadow-card">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Просмотры по дням</h3>
        </div>
        <div
          className="mbs-5 flex h-44 items-end gap-1 overflow-x-auto"
          aria-label="График просмотров"
        >
          {analytics?.perDay.map((day, i) => (
            <div
              key={day.date}
              className="group flex min-w-3 flex-1 flex-col items-center justify-end gap-1"
              title={`${day.date}: ${day.count} ${plural(day.count, 'просмотр', 'просмотра', 'просмотров')}, ${day.unique} ${plural(day.unique, 'зритель', 'зрителя', 'зрителей')}`}
            >
              <span
                className="pf-bar-grow w-full rounded-bs bg-primary/75 transition-colors group-hover:bg-primary"
                style={{
                  height: `${Math.max(day.count ? 6 : 2, (day.count / dailyMax) * 132)}px`,
                  '--i': i,
                } as React.CSSProperties}
              />
              <span className="hidden text-2xs text-muted-foreground xl:block">
                {day.date.slice(5)}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="border-be px-4 py-3 text-sm font-semibold">
          Последние зрители
        </div>
        {analytics?.viewers.length ? (
          <div className="divide-y">
            {analytics.viewers.slice(0, 8).map((viewer) => (
              <div
                key={viewer.userId}
                className="flex items-center gap-3 px-4 py-3"
              >
                <span className="grid size-8 place-items-center overflow-clip rounded-full bg-muted text-xs font-semibold">
                  {viewer.avatarUrl ? (
                    <img
                      src={viewer.avatarUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    viewer.displayName.slice(0, 1).toUpperCase()
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {viewer.displayName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Intl.DateTimeFormat("ru-RU", {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(viewer.lastViewedAt)}
                  </p>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {viewer.viewCount}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid min-h-28 place-items-center text-sm text-muted-foreground">
            За выбранный период просмотров не было.
          </div>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        В проекте {members.length} {plural(members.length, 'участник', 'участника', 'участников')} · опубликовано{" "}
        {site?.fileCount ?? 0} {plural(site?.fileCount ?? 0, 'файл', 'файла', 'файлов')}.
      </p>
    </>
  );
}

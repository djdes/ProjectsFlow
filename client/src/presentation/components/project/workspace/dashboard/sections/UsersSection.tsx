import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { cn } from "@/lib/utils";
import type { ProjectRole } from "@/domain/project/ProjectMembership";
import type { AppRuntimeUser } from "@/application/project/ProjectRepository";
import { SEGMENTS_CLASS, SectionHeader, segmentClass } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function UsersSection({
  project,
  members,
  canEdit,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [tab, setTab] = useState<"runtime" | "team">("runtime");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<ProjectRole | "">("");
  const [runtimeUsers, setRuntimeUsers] = useState<readonly AppRuntimeUser[]>(
    [],
  );
  const [runtimeLoading, setRuntimeLoading] = useState(true);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<string | null>(
    null,
  );

  const loadRuntimeUsers = async (): Promise<void> => {
    setRuntimeLoading(true);
    setRuntimeError(null);
    try {
      setRuntimeUsers(await projectRepository.listAppRuntimeUsers(project.id));
    } catch (error) {
      setRuntimeError(
        error instanceof Error
          ? error.message
          : "Не удалось загрузить пользователей приложения",
      );
    } finally {
      setRuntimeLoading(false);
    }
  };

  useEffect(() => {
    void loadRuntimeUsers();
  }, [project.id]);

  const filteredMembers = useMemo(
    () =>
      members.filter(
        (member) =>
          (!role || member.role === role) &&
          (!search.trim() ||
            `${member.user.displayName} ${member.user.email}`
              .toLowerCase()
              .includes(search.trim().toLowerCase())),
      ),
    [members, role, search],
  );
  const filteredRuntimeUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query
      ? runtimeUsers.filter((user) => user.email.toLowerCase().includes(query))
      : runtimeUsers;
  }, [runtimeUsers, search]);

  const revokeSessions = async (user: AppRuntimeUser): Promise<void> => {
    setBusyUserId(user.id);
    try {
      const revoked = await projectRepository.revokeAppRuntimeUserSessions(
        project.id,
        user.id,
      );
      toast.success(
        revoked ? `Сессии завершены: ${revoked}` : "Активных сессий нет",
      );
      await loadRuntimeUsers();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Не удалось завершить сессии",
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const deleteRuntimeUser = async (user: AppRuntimeUser): Promise<void> => {
    if (deleteConfirmation !== user.id) {
      setDeleteConfirmation(user.id);
      return;
    }
    setBusyUserId(user.id);
    try {
      await projectRepository.deleteAppRuntimeUser(project.id, user.id);
      setRuntimeUsers((current) =>
        current.filter((candidate) => candidate.id !== user.id),
      );
      setDeleteConfirmation(null);
      toast.success("Пользователь приложения удалён");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Не удалось удалить пользователя",
      );
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Пользователи"
        description="Аккаунты опубликованного приложения, активные сессии и команда проекта — без смешивания двух разных систем доступа."
        action={
          tab === "runtime" ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadRuntimeUsers()}
              disabled={runtimeLoading}
            >
              <RefreshCw
                className={cn(
                  "me-1.5 size-3.5",
                  runtimeLoading && "motion-safe:animate-spin",
                )}
              />
              Обновить
            </Button>
          ) : (
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent("pf:open-project-share", {
                    detail: { projectId: project.id },
                  }),
                )
              }
            >
              <UserPlus className="size-3.5" />
              Пригласить
            </Button>
          )
        }
      />
      <div className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="flex min-h-14 flex-wrap items-center gap-2 border-be px-3 py-2">
          <div
            className={SEGMENTS_CLASS}
            role="tablist"
            aria-label="Тип пользователей"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "runtime"}
              onClick={() => {
                setTab("runtime");
                setRole("");
              }}
              className={segmentClass(tab === "runtime")}
            >
              Пользователи приложения ({runtimeUsers.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "team"}
              onClick={() => setTab("team")}
              className={segmentClass(tab === "team")}
            >
              Команда ({members.length})
            </button>
          </div>
          <label className="ms-auto flex h-9 min-w-[220px] items-center gap-2 rounded-md border px-2.5">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              placeholder={
                tab === "runtime" ? "Email пользователя…" : "Имя или email…"
              }
              aria-label="Поиск пользователей"
            />
          </label>
          {tab === "team" && (
            <select
              aria-label="Фильтр роли"
              value={role}
              onChange={(event) =>
                setRole(event.target.value as ProjectRole | "")
              }
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="">Все роли</option>
              <option value="owner">Владелец</option>
              <option value="editor">Редактор</option>
              <option value="viewer">Наблюдатель</option>
            </select>
          )}
        </div>
        <div className="divide-y">
          {tab === "runtime" ? (
            runtimeLoading ? (
              <div className="grid min-h-64 place-items-center text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 motion-safe:animate-spin" />
                  Загружаем пользователей приложения…
                </span>
              </div>
            ) : runtimeError ? (
              <div className="grid min-h-64 place-items-center gap-3 px-5 text-center text-sm text-muted-foreground">
                <div>
                  <AlertTriangle className="mx-auto mbe-2 size-5 text-warning" />
                  <p>{runtimeError}</p>
                  <Button
                    className="mbs-3"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadRuntimeUsers()}
                  >
                    Повторить
                  </Button>
                </div>
              </div>
            ) : filteredRuntimeUsers.length === 0 ? (
              <div className="grid min-h-64 place-items-center px-5 text-center text-sm text-muted-foreground">
                <div>
                  <Users className="mx-auto mbe-2 size-6 opacity-50" />
                  <p>
                    {runtimeUsers.length
                      ? "Пользователи не найдены."
                      : "В опубликованном приложении пока никто не зарегистрировался."}
                  </p>
                </div>
              </div>
            ) : (
              filteredRuntimeUsers.map((user) => (
                <div
                  key={user.id}
                  className="grid min-h-16 grid-cols-[40px_minmax(180px,1fr)_160px_130px_auto] items-center gap-3 px-3 text-sm max-lg:grid-cols-[40px_minmax(150px,1fr)_100px_auto]"
                >
                  <span className="grid size-8 place-items-center rounded-full bg-primary-soft font-semibold text-primary-ink">
                    {user.email.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{user.email}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      ID: {user.id}
                    </p>
                  </div>
                  <span className="text-muted-foreground max-lg:hidden">
                    {new Intl.DateTimeFormat("ru-RU", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(user.createdAt))}
                  </span>
                  <span className="text-muted-foreground">
                    Сессий: {user.activeSessions}
                  </span>
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={
                        !canEdit ||
                        busyUserId === user.id ||
                        !user.activeSessions
                      }
                      onClick={() => void revokeSessions(user)}
                    >
                      Завершить сессии
                    </Button>
                    <Button
                      variant={
                        deleteConfirmation === user.id ? "destructive" : "ghost"
                      }
                      size="sm"
                      disabled={!canEdit || busyUserId === user.id}
                      onBlur={() =>
                        setDeleteConfirmation((current) =>
                          current === user.id ? null : current,
                        )
                      }
                      onClick={() => void deleteRuntimeUser(user)}
                    >
                      {busyUserId === user.id ? (
                        <Loader2 className="size-3.5 motion-safe:animate-spin" />
                      ) : deleteConfirmation === user.id ? (
                        "Подтвердить"
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              ))
            )
          ) : filteredMembers.length === 0 ? (
            <div className="grid min-h-64 place-items-center text-sm text-muted-foreground">
              Участники не найдены.
            </div>
          ) : (
            filteredMembers.map((member) => (
              <div
                key={member.userId}
                className="grid min-h-16 grid-cols-[40px_minmax(130px,1fr)_minmax(130px,1fr)_110px] items-center gap-3 px-3 text-sm max-sm:grid-cols-[40px_1fr_auto]"
              >
                <span className="grid size-8 place-items-center overflow-clip rounded-full bg-muted font-medium">
                  {member.user.avatarUrl ? (
                    <img
                      src={member.user.avatarUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    member.user.displayName.slice(0, 1).toUpperCase()
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {member.user.displayName}
                  </p>
                  {member.userId === project.ownerId && (
                    <p className="text-xs text-muted-foreground">
                      Создатель проекта
                    </p>
                  )}
                </div>
                <span className="truncate text-muted-foreground max-sm:hidden">
                  {member.user.email}
                </span>
                <span className="w-fit rounded-full bg-muted/60 px-2 py-1 text-xs">
                  {member.role === "owner"
                    ? "Владелец"
                    : member.role === "editor"
                      ? "Редактор"
                      : "Наблюдатель"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

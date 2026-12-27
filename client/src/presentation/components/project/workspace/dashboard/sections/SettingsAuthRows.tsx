import { useEffect, useState } from "react";
import { Copy, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { siteResultUrl } from "@/lib/publicBoardUrl";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import type {
  GoogleAuthProviderStatus,
} from "@/application/project/ProjectRepository";
import { StatusPill } from "./sectionUi";

export function AuthRow({
  name,
  state,
  disabled,
  onClick,
}: {
  name: string;
  state: "enabled" | "disabled" | "pending";
  disabled: boolean;
  onClick: () => void;
}): React.ReactElement {
  const active = state === "enabled";
  return (
    <div className="flex items-center gap-3 px-4 py-4">
      <span className="min-w-0 flex-1 text-sm font-medium">{name}</span>
      <StatusPill
        tone={
          state === "enabled" ? "ok" : state === "pending" ? "warn" : "muted"
        }
      >
        {state === "enabled"
          ? "Включено"
          : state === "pending"
            ? "Ожидает настройки"
            : "Выключено"}
      </StatusPill>
      <button
        type="button"
        role="switch"
        aria-checked={active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "h-6 w-11 rounded-full p-0.5 transition-colors disabled:opacity-50",
          active ? "bg-primary" : "bg-foreground/20",
        )}
      >
        <span
          className={cn(
            "block size-5 rounded-full bg-white shadow motion-safe:transition-transform",
            active && "translate-x-5",
          )}
        />
      </button>
    </div>
  );
}

// Провайдеры, для которых бэкенд ещё не написан. Честно показываем «Скоро» без переключателя,
// который ничего не делает (см. срез 9 плана dashboard-parity).
export function ComingSoonAuthRow({ name }: { name: string }): React.ReactElement {
  return (
    <div className="flex items-center gap-3 px-4 py-4">
      <span className="min-w-0 flex-1 text-sm font-medium text-muted-foreground">
        {name}
      </span>
      <StatusPill tone="muted">Скоро</StatusPill>
    </div>
  );
}

// Google OAuth — реальный провайдер (срез 9). Форма настройки: client_id + client_secret
// (секрет write-only, наружу не возвращается), callback URL для регистрации в Google Cloud Console
// и переключатель включения. Без ключей вход не работает — честно, без имитации.
export function GoogleAuthProviderRow({
  projectId,
  siteSlug,
  canEdit,
}: {
  projectId: string;
  siteSlug: string | null;
  canEdit: boolean;
}): React.ReactElement {
  const { projectRepository } = useContainer();
  const [status, setStatus] = useState<GoogleAuthProviderStatus | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const callbackUrl = siteSlug
    ? `${siteResultUrl(siteSlug)}/api/auth/google/callback`
    : null;

  useEffect(() => {
    let cancelled = false;
    void projectRepository
      .getGoogleAuthProvider(projectId)
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setClientId(next.clientId);
      })
      .catch(() => {
        if (!cancelled) setStatus({ configured: false, enabled: false, clientId: "" });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, projectRepository]);

  const save = async (enabled: boolean): Promise<void> => {
    if (!clientId.trim()) {
      toast.error("Укажите Client ID");
      return;
    }
    if (!status?.configured && !clientSecret.trim()) {
      toast.error("Укажите Client Secret");
      return;
    }
    setBusy(true);
    try {
      const next = await projectRepository.saveGoogleAuthProvider(projectId, {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        enabled,
      });
      setStatus(next);
      setClientSecret("");
      toast.success(
        enabled ? "Вход через Google включён" : "Настройки Google сохранены",
      );
    } catch {
      toast.error("Не удалось сохранить настройки Google");
    } finally {
      setBusy(false);
    }
  };

  const disable = async (): Promise<void> => {
    setBusy(true);
    try {
      const next = await projectRepository.disableGoogleAuthProvider(projectId);
      setStatus(next);
      toast.success("Вход через Google выключен");
    } catch {
      toast.error("Не удалось выключить Google");
    } finally {
      setBusy(false);
    }
  };

  const tone: "ok" | "warn" | "muted" = !status
    ? "muted"
    : status.enabled
      ? "ok"
      : status.configured
        ? "warn"
        : "muted";
  const label = !status
    ? "…"
    : status.enabled
      ? "Включено"
      : status.configured
        ? "Настроено, выключено"
        : "Выключено";

  return (
    <div className="px-4 py-4">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-sm font-medium">Google</span>
        <StatusPill tone={tone}>{label}</StatusPill>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canEdit}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Свернуть" : "Настроить"}
        </Button>
      </div>
      {expanded && (
        <div className="mbs-4 space-y-4 rounded-lg bg-panel p-4">
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>
              Создайте OAuth-клиент в{" "}
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary-ink underline-offset-2 hover:underline"
              >
                Google Cloud Console
                <ExternalLink className="size-3" />
              </a>{" "}
              (APIs &amp; Services → Credentials → OAuth client ID → Web
              application) и добавьте callback URL ниже в «Authorized redirect
              URIs».
            </p>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">Разрешённый URI перенаправления</span>
            {callbackUrl ? (
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border bg-background px-2 py-1.5 text-xs">
                  {callbackUrl}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(callbackUrl);
                    toast.success("Callback URL скопирован");
                  }}
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
            ) : (
              <p className="rounded-md border border-dashed px-2 py-1.5 text-xs text-muted-foreground">
                Опубликуйте приложение, чтобы получить постоянный callback URL.
              </p>
            )}
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">Идентификатор клиента</span>
            <Input
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder="xxxxxxxx.apps.googleusercontent.com"
              disabled={!canEdit || busy}
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium">Секрет клиента</span>
            <Input
              type="password"
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
              placeholder={
                status?.configured ? "•••••••• (сохранён, оставьте пустым)" : "GOCSPX-…"
              }
              disabled={!canEdit || busy}
              autoComplete="off"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!canEdit || busy}
              onClick={() => void save(true)}
            >
              {busy ? <Loader2 className="size-4 motion-safe:animate-spin" /> : null}
              {status?.enabled ? "Сохранить" : "Сохранить и включить"}
            </Button>
            {status?.enabled && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canEdit || busy}
                onClick={() => void disable()}
              >
                Выключить
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

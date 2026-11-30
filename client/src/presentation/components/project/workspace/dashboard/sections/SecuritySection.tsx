import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { useContainer } from "@/infrastructure/di/container";
import { siteResultUrl } from "@/lib/publicBoardUrl";
import { cn } from "@/lib/utils";
import type { AppSecurityScan } from "@/application/project/ProjectRepository";
import { SectionHeader, StatusPill } from "./sectionUi";
import type { DashboardContentProps } from "./types";

export function SecuritySection({
  dashboard,
  site,
  project,
}: DashboardContentProps): React.ReactElement {
  const { projectRepository } = useContainer();
  const [scan, setScan] = useState<AppSecurityScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const url = site?.siteSlug ? siteResultUrl(site.siteSlug) : null;
  const checks = [
    {
      label: "Для результата настроен HTTPS-адрес",
      ok: Boolean(url?.startsWith("https://")),
    },
    {
      label: "Бэкенд базы данных подготовлен",
      ok: dashboard.status === "active",
    },
    { label: "Ссылка на репозиторий указана", ok: Boolean(project.gitRepoUrl) },
    { label: "Есть отметка времени публикации", ok: Boolean(site?.deployedAt) },
  ];
  const runScan = async (): Promise<void> => {
    setScanning(true);
    try {
      setScan(await projectRepository.scanAppSecurity(project.id));
    } catch {
      toast.error("Не удалось выполнить серверную проверку");
    } finally {
      setScanning(false);
    }
  };
  return (
    <div className="space-y-5">
      <SectionHeader
        title="Безопасность"
        description="Серверная проверка репозитория, способов входа, домена, webhook, индексации и настроек приватности."
        action={
          <Button size="sm" disabled={scanning} onClick={() => void runScan()}>
            {scanning ? (
              <Loader2 className="me-1.5 size-4 motion-safe:animate-spin" />
            ) : (
              <ShieldCheck className="me-1.5 size-4" />
            )}
            Проверить
          </Button>
        }
      />
      {scan && (
        <div
          role="status"
          className={cn(
            "rounded-xl p-4 bg-card shadow-card",
            scan.findings.length
              ? "border-warning/30 bg-warning/5"
              : "border-done/30 bg-done/5",
          )}
        >
          <p className="font-medium">
            {scan.findings.length
              ? `Найдено замечаний: ${scan.findings.length}`
              : "Проверка пройдена без замечаний"}
          </p>
          <p className="mbs-1 text-sm text-muted-foreground">
            Выполнено{" "}
            {new Intl.DateTimeFormat("ru-RU", {
              dateStyle: "short",
              timeStyle: "short",
            }).format(new Date(scan.scannedAt))}
          </p>
        </div>
      )}
      {scan && scan.findings.length > 0 && (
        <section className="overflow-clip rounded-xl bg-card shadow-card">
          <div className="border-be px-4 py-3 text-sm font-semibold">
            Результаты серверной проверки
          </div>
          <div className="divide-y">
            {scan.findings.map((finding) => (
              <div
                key={finding.code}
                className="flex items-start gap-3 px-4 py-4"
              >
                <AlertTriangle
                  className={cn(
                    "mbs-0.5 size-4 shrink-0",
                    finding.severity === "critical"
                      ? "text-destructive"
                      : finding.severity === "warning"
                        ? "text-warning"
                        : "text-primary",
                  )}
                />
                <div>
                  <p className="text-sm font-medium">{finding.title}</p>
                  <p className="mbs-1 text-xs leading-5 text-muted-foreground">
                    {finding.remediation}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="overflow-clip rounded-xl bg-card shadow-card">
        <div className="border-be px-4 py-3 text-sm font-semibold">
          Контрольный список
        </div>
        <div className="divide-y">
          {checks.map((check) => (
            <div
              key={check.label}
              className="flex items-center gap-3 px-4 py-3 text-sm"
            >
              {check.ok ? (
                <CheckCircle2 className="size-4 text-done" />
              ) : (
                <AlertTriangle className="size-4 text-warning" />
              )}
              <span className="flex-1">{check.label}</span>
              <StatusPill tone={check.ok ? "ok" : "warn"}>
                {check.ok ? "Готово" : "Проверьте"}
              </StatusPill>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

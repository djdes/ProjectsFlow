import { CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";

// Вкладки разделов — вид SegmentedControl дизайна C4: серая подложка, выбранный сегмент —
// белая плашка с лёгкой тенью (в тёмной теме — приподнятая графитовая), остальные — вторичным
// цветом. Высота 32px — вровень с полями поиска в той же строке.
export const SEGMENTS_CLASS =
  "inline-flex rounded-lg bg-foreground/[0.06] p-0.5 dark:bg-panel";

export const segmentClass = (active: boolean): string =>
  cn(
    "h-8 rounded-md px-3 text-ui transition-colors",
    active
      ? "bg-background font-semibold text-foreground shadow-[0_1px_2px_oklch(16.84%_0_none/0.12)] dark:bg-raised dark:shadow-none"
      : "font-medium text-muted-foreground hover:text-foreground",
  );

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}): React.ReactElement {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mbs-1 max-w-3xl text-sm leading-6 text-muted-foreground">
          {description}
        </p>
      </div>
      {action}
    </header>
  );
}

export function StatusPill({
  tone,
  children,
}: {
  tone: "ok" | "warn" | "muted";
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <span
      className={cn(
        // Метка статуса C4: радиус 4px, мягкая подложка смысла и тёмный текст на ней.
        "inline-flex items-center rounded-sm px-1.5 py-0.5 text-xs font-medium",
        tone === "ok" && "bg-done-soft text-done-ink",
        tone === "warn" && "bg-warning-soft text-warning-ink",
        tone === "muted" && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function NotConnected({
  title,
  description,
}: {
  title: string;
  description: string;
}): React.ReactElement {
  return (
    <div className="rounded-xl border border-dashed bg-panel p-5">
      <div className="flex items-start gap-3">
        <CircleDashed className="mbs-0.5 size-5 text-muted-foreground" />
        <div>
          <p className="text-sm font-medium">{title}</p>
          <p className="mbs-1 text-sm leading-6 text-muted-foreground">
            {description}
          </p>
        </div>
      </div>
    </div>
  );
}

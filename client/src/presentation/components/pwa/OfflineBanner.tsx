import { useOnlineStatus } from '@/presentation/hooks/useOnlineStatus';

// Inline SVG matching Lucide's WifiOff so main.tsx does not pull the 338-icon `icons` chunk on initial load.
function WifiOffIcon(): React.ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mbs-0.5 size-4 shrink-0"
      aria-hidden="true"
    >
      <path d="M12 20h.01" />
      <path d="M8.5 16.429a5 5 0 0 1 7 0" />
      <path d="M5 12.859a10 10 0 0 1 5.17-2.69" />
      <path d="M19 12.859a10 10 0 0 0-2.007-1.523" />
      <path d="M2 8.82a15 15 0 0 1 4.177-2.643" />
      <path d="M22 8.82a15 15 0 0 0-11.288-3.764" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

// The offline pill: the app was opened from the version saved by the service worker, or the
// connection dropped while working. Mounted at the root (main.tsx), so it is also visible on the
// session check error screen. Floats above the phone's bottom navigation and home indicator like
// the other floating pills; taps pass through it. On phones the right edge is left free for the
// round "new task" button of the inbox.
export function OfflineBanner(): React.ReactElement | null {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-pf-offline-banner
      className="pointer-events-none fixed inset-x-0 inset-be-[calc(4.5rem_+_env(safe-area-inset-bottom,0px))] z-[120] flex justify-start ps-[max(0.75rem,env(safe-area-inset-left,0px))] pe-[calc(5.5rem_+_env(safe-area-inset-right,0px))] md:inset-be-4 md:justify-center md:pe-[max(0.75rem,env(safe-area-inset-right,0px))]"
    >
      <div className="flex min-w-0 max-w-md items-start gap-2 rounded-2xl bg-foreground px-3.5 py-2 text-ui text-background shadow-float">
        <WifiOffIcon />
        <p className="min-w-0">
          <span className="font-semibold">Нет сети</span> — показываем последние загруженные данные, изменения не сохранятся
        </p>
      </div>
    </div>
  );
}

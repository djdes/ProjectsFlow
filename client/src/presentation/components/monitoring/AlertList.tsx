import { Link } from 'react-router-dom';
import { Bug } from 'lucide-react';
import { relativeTime } from '@/lib/relativeTime';
import { plural } from '@/lib/i18n/runtime';
import type { ServerAlert } from '@/domain/monitoring/Alert';
import {
  monitoringAlertFingerprint,
  type IncidentTaskLink,
} from '@/domain/incidents/IncidentPolicy';
import { SeverityBadge } from './StatusBadge';

export function AlertList({
  alerts,
  incidentLinks,
}: {
  alerts: ServerAlert[];
  incidentLinks?: readonly IncidentTaskLink[];
}): React.ReactElement {
  if (alerts.length === 0) {
    return <p className="text-sm text-muted-foreground">Активных алертов нет.</p>;
  }

  const linkByFp = new Map<string, IncidentTaskLink>();
  for (const link of incidentLinks ?? []) {
    if (link.sourceKind === 'monitoring_alert') {
      linkByFp.set(link.fingerprint, link);
    }
  }

  return (
    <ul className="space-y-2">
      {alerts.map((a) => {
        const linked = linkByFp.get(
          monitoringAlertFingerprint({
            serverId: a.serverId,
            ruleKind: a.ruleKind,
            dedupKey: a.dedupKey,
          }),
        );
        return (
          <li key={a.id} className="flex flex-wrap items-start gap-2 rounded-md border border-border p-2.5">
            <SeverityBadge severity={a.severity} />
            <div className="min-w-0 flex-1">
              <p className="text-sm">{a.message}</p>
              <p className="text-xs text-muted-foreground">
                с {relativeTime(a.firstSeenAt)} · {a.ruleKind}
              </p>
            </div>
            {linked && (
              <Link
                to={`/projects/${a.projectId}/tasks/${linked.taskId}`}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary-ink transition-colors hover:bg-hover"
              >
                <Bug className="size-3 shrink-0" />
                <span>Задача-инцидент</span>
                {linked.occurrenceCount > 1 && (
                  <span className="tabular-nums opacity-80">
                    · {linked.occurrenceCount}{' '}
                    {plural(linked.occurrenceCount, 'повтор', 'повтора', 'повторов')}
                  </span>
                )}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

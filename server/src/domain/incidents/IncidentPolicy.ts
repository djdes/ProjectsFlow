import { createHash } from 'node:crypto';
import type { AlertKind, AlertSeverity } from '../monitoring/Alert.js';
import type { TaskStatus } from '../task/Task.js';

export type IncidentSourceKind = 'monitoring_alert' | 'app_error';

export type IncidentPolicy = {
  readonly projectId: string;
  readonly enabled: boolean;
  readonly autoAssignWorker: boolean;
  readonly errorSpikeThreshold: number;
  readonly errorSpikeWindowMinutes: number;
  readonly minAlertSeverity: AlertSeverity;
  readonly updatedAt: Date | null;
};

export type IncidentTaskLink = {
  readonly id: string;
  readonly projectId: string;
  readonly sourceKind: IncidentSourceKind;
  readonly fingerprint: string;
  readonly taskId: string;
  readonly occurrenceCount: number;
  readonly lastSeenAt: Date;
  readonly createdAt: Date;
};

export type IncidentTaskLinkView = IncidentTaskLink & {
  readonly taskStatus: TaskStatus | null;
  readonly taskTitle: string | null;
};

export type MonitoringAlertIncidentSignal = {
  readonly kind: 'monitoring_alert';
  readonly projectId: string;
  readonly serverId: string;
  readonly serverName: string;
  readonly alertId: string;
  readonly ruleKind: AlertKind;
  readonly dedupKey: string;
  readonly severity: AlertSeverity;
  readonly message: string;
  readonly details: Record<string, unknown> | null;
  readonly occurredAt: Date;
};

export type AppErrorIncidentSignal = {
  readonly kind: 'app_error';
  readonly projectId: string;
  readonly program: string;
  readonly version: string | null;
  readonly machine: string | null;
  readonly userName: string | null;
  readonly level: string;
  readonly caption: string;
  readonly details: string | null;
  readonly logTail: string | null;
  readonly recentCount: number;
  readonly windowMinutes: number;
  readonly occurredAt: Date;
};

export type IncidentSignal = MonitoringAlertIncidentSignal | AppErrorIncidentSignal;

export const DEFAULT_INCIDENT_POLICY = {
  enabled: false,
  autoAssignWorker: false,
  errorSpikeThreshold: 5,
  errorSpikeWindowMinutes: 15,
  minAlertSeverity: 'critical' as AlertSeverity,
} as const;

export function defaultIncidentPolicy(projectId: string): IncidentPolicy {
  return {
    projectId,
    ...DEFAULT_INCIDENT_POLICY,
    updatedAt: null,
  };
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  info: 1,
  warning: 2,
  critical: 3,
};

export function isAlertSeverity(value: unknown): value is AlertSeverity {
  return value === 'info' || value === 'warning' || value === 'critical';
}

export function shouldOpenAlertIncident(
  policy: Pick<IncidentPolicy, 'enabled' | 'minAlertSeverity'>,
  severity: AlertSeverity,
): boolean {
  if (!policy.enabled) return false;
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[policy.minAlertSeverity];
}

export function shouldOpenErrorSpikeIncident(
  policy: Pick<IncidentPolicy, 'enabled' | 'errorSpikeThreshold'>,
  recentCount: number,
): boolean {
  if (!policy.enabled) return false;
  if (policy.errorSpikeThreshold <= 0) return false;
  return recentCount >= policy.errorSpikeThreshold;
}

const FINGERPRINT_MAX = 128;

function clampFingerprint(raw: string): string {
  if (raw.length <= FINGERPRINT_MAX) return raw;
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 32);
  return `${raw.slice(0, FINGERPRINT_MAX - 33)}:${hash}`;
}

export function monitoringAlertFingerprint(input: {
  readonly serverId: string;
  readonly ruleKind: string;
  readonly dedupKey: string;
}): string {
  const dedup = input.dedupKey.trim();
  return clampFingerprint(`alert:${input.serverId}:${input.ruleKind}:${dedup}`);
}

export function appErrorFingerprint(input: {
  readonly program: string;
  readonly caption: string;
}): string {
  const normProgram = input.program.trim().toLowerCase();
  const normCaption = input.caption.trim().toLowerCase().replace(/\s+/g, ' ');
  const digest = createHash('sha256')
    .update(`${normProgram}\0${normCaption}`)
    .digest('hex')
    .slice(0, 40);
  return clampFingerprint(`err:${normProgram.slice(0, 60)}:${digest}`);
}

function repoTail(urlOrFullName: string | null | undefined): string | null {
  if (!urlOrFullName) return null;
  const clean = urlOrFullName.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = clean.split(/[/:]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]!.toLowerCase() : null;
}

// Pure matcher connecting an error-kit `program` string to a project (name, aliases, repo name, siteSlug).
export function matchesProjectProgram(
  project: {
    readonly name: string;
    readonly aliases?: readonly string[];
    readonly appRepoFullName?: string | null;
    readonly gitRepoUrl?: string | null;
    readonly siteSlug?: string | null;
  },
  program: string,
): boolean {
  const target = program.trim().toLowerCase();
  if (!target) return false;
  const candidates = new Set<string>();
  candidates.add(project.name.trim().toLowerCase());
  for (const alias of project.aliases ?? []) {
    const a = alias.trim().toLowerCase();
    if (a) candidates.add(a);
  }
  const appRepo = repoTail(project.appRepoFullName);
  if (appRepo) candidates.add(appRepo);
  const gitRepo = repoTail(project.gitRepoUrl);
  if (gitRepo) candidates.add(gitRepo);
  if (project.siteSlug) candidates.add(project.siteSlug.trim().toLowerCase());
  return candidates.has(target);
}

const LOG_SNIPPET_LIMIT = 2400;
const DETAILS_SNIPPET_LIMIT = 2400;

function trimBlock(text: string, limit: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  return `…\n${trimmed.slice(-limit)}`;
}

function alertReproductionHints(ruleKind: AlertKind, serverName: string, dedupKey: string): string[] {
  switch (ruleKind) {
    case 'process_down':
      return [
        `Проверить статус процесса \`${dedupKey || 'pm2'}\` на сервере \`${serverName}\` и последние строки stdout/stderr.`,
        'Сопоставить момент падения с последними коммитами/деплоями и необработанными исключениями.',
      ];
    case 'http_down':
      return [
        `Повторить HTTP-проверку эндпоинта \`${dedupKey || 'health'}\` и проверить логи reverse-proxy / приложения на \`${serverName}\`.`,
        'Убедиться, что сервер слушает нужный порт и не падает по таймауту или 5xx.',
      ];
    case 'restart_spike':
      return [
        `Проверить причину частых перезапусков \`${dedupKey || 'pm2'}\` на \`${serverName}\` (OOM, uncaughtException, crash loop).`,
      ];
    case 'disk_usage':
      return [
        `Проверить занятое место на разделе \`${dedupKey || '/'}\` сервера \`${serverName}\` (ротация логов, временные файлы, кэши).`,
      ];
    case 'ssl_expiry':
      return [
        `Проверить срок действия и автопродление SSL-сертификата (${dedupKey || serverName}).`,
      ];
    case 'metric_anomaly':
      return [
        `Проверить рост метрики \`${dedupKey || 'resource'}\` на \`${serverName}\`: профилировать утечку памяти/CPU и горячие запросы.`,
      ];
    case 'snapshot_stale':
      return [
        `Проверить доступность агента мониторинга и канала доставки снимков на \`${serverName}\`.`,
      ];
  }
}

export function buildIncidentTaskMarkdown(signal: IncidentSignal): string {
  if (signal.kind === 'monitoring_alert') {
    const title = `[Инцидент] ${signal.serverName}: ${signal.message}`;
    const lines: string[] = [
      title,
      '',
      '### Контекст инцидента',
      `- **Источник:** мониторинг серверов (\`${signal.ruleKind}\`)`,
      `- **Сервер:** ${signal.serverName} (\`${signal.serverId}\`)`,
      `- **Уровень:** \`${signal.severity}\``,
      ...(signal.dedupKey ? [`- **Ключ:** \`${signal.dedupKey}\``] : []),
      `- **Время фиксации:** ${signal.occurredAt.toISOString()}`,
      `- **Alert ID:** \`${signal.alertId}\``,
    ];

    if (signal.details && Object.keys(signal.details).length > 0) {
      lines.push('', '### Метрики и детали', '```json', trimBlock(JSON.stringify(signal.details, null, 2), DETAILS_SNIPPET_LIMIT), '```');
    }

    lines.push('', '### Как воспроизвести и проверить');
    for (const hint of alertReproductionHints(signal.ruleKind, signal.serverName, signal.dedupKey)) {
      lines.push(`- ${hint}`);
    }

    lines.push(
      '',
      '### Инструкции для AI-воркера',
      '1. Найди первопричину (root cause) срабатывания алерта по коду, конфигурации и метрикам выше.',
      '2. Подготовь минимальный безопасный фикс, устраняющий причину (а не маскирующий симптом).',
      '3. Добавь регрессионный тест и прогони проверки проекта (typecheck, lint, тесты).',
      '4. Открой PR с описанием причины, решения и шагов верификации.',
    );

    return lines.join('\n');
  }

  const title = `[Инцидент] ${signal.program}: ${signal.caption}`;
  const lines: string[] = [
    title,
    '',
    '### Контекст инцидента',
    `- **Источник:** всплеск ошибок приложения (\`${signal.program}\`)`,
    `- **Частота:** ${signal.recentCount} повторов за последние ${signal.windowMinutes} мин`,
    `- **Уровень:** \`${signal.level}\``,
    ...(signal.version ? [`- **Версия:** \`${signal.version}\``] : []),
    ...(signal.machine ? [`- **Хост:** \`${signal.machine}\``] : []),
    ...(signal.userName ? [`- **Пользователь:** \`${signal.userName}\``] : []),
    `- **Последнее срабатывание:** ${signal.occurredAt.toISOString()}`,
  ];

  if (signal.details) {
    lines.push('', '### Стек и детали ошибки', '```text', trimBlock(signal.details, DETAILS_SNIPPET_LIMIT), '```');
  }

  if (signal.logTail) {
    lines.push('', '### Фрагмент лога', '```text', trimBlock(signal.logTail, LOG_SNIPPET_LIMIT), '```');
  }

  lines.push(
    '',
    '### Как воспроизвести и проверить',
    `- Найти место в коде \`${signal.program}\`, где формируется ошибка «${signal.caption.slice(0, 140)}».`,
    '- Воспроизвести сценарий по стеку/логу и проверить граничные входные данные.',
    '',
    '### Инструкции для AI-воркера',
    '1. Определи корневую причину ошибки по стеку и фрагменту лога.',
    '2. Внеси точечный фикс с корректной обработкой граничного случая.',
    '3. Покрой регрессию автотестом и убедись, что сборка и тесты зелёные.',
    '4. Открой PR с описанием root cause и результатов проверки.',
  );

  return lines.join('\n');
}

export function buildIncidentRecurrenceComment(signal: IncidentSignal, occurrenceCount: number): string {
  const iso = signal.occurredAt.toISOString();
  if (signal.kind === 'monitoring_alert') {
    return `Повторное срабатывание инцидента (#${occurrenceCount}, ${iso}): [${signal.severity}] ${signal.serverName} — ${signal.message}.`;
  }
  const meta = [
    signal.version ? `v${signal.version}` : null,
    signal.machine ? `хост ${signal.machine}` : null,
  ].filter(Boolean).join(', ');
  return `Повторный всплеск ошибки (#${occurrenceCount}, ${iso}): ${signal.program}${meta ? ` (${meta})` : ''} — ${signal.recentCount} за ${signal.windowMinutes} мин: ${signal.caption}`;
}

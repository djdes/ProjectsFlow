// Статические сайты, app-backend, трафик, file-sync.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { AiConversationEditRunChatSink } from '../application/ai-conversation/AiConversationEditRunChatSink.js';
import { AppAuthService, ManageAppAuthProviders } from '../application/app-backend/AppAuthService.js';
import { DrizzleAppAdminAuditRepository } from '../infrastructure/repositories/DrizzleAppAdminAuditRepository.js';
import { DrizzleAppBackendRepository } from '../infrastructure/repositories/DrizzleAppBackendRepository.js';
import { DrizzleAppDashboardSettingsRepository } from '../infrastructure/repositories/DrizzleAppDashboardSettingsRepository.js';
import { DrizzleAppTrafficRepository } from '../infrastructure/repositories/DrizzleAppTrafficRepository.js';
import { DrizzleFileSyncRepository } from '../infrastructure/repositories/DrizzleFileSyncRepository.js';
import { DrizzleSiteArtifactRepository } from '../infrastructure/repositories/DrizzleSiteArtifactRepository.js';
import { DrizzleSiteEditorRepository } from '../infrastructure/repositories/DrizzleSiteEditorRepository.js';
import { FileSyncService } from '../application/file-sync/FileSyncService.js';
import { FileSystemBlobStorage } from '../infrastructure/storage/FileSystemBlobStorage.js';
import { FileSystemSiteArtifactStorage } from '../infrastructure/storage/FileSystemSiteArtifactStorage.js';
import { GetAppBackendStatus } from '../application/app-backend/GetAppBackendStatus.js';
import { GetAppTraffic } from '../application/app-backend/GetAppTraffic.js';
import { HttpGoogleOAuthProvider } from '../infrastructure/app-backend/GoogleOAuthProvider.js';
import { InMemoryRateLimiter } from '../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { ProvisionAppBackend } from '../application/app-backend/ProvisionAppBackend.js';
import { RecordAppVisit } from '../application/app-backend/RecordAppVisit.js';
import { RunAppQuery } from '../application/app-backend/RunAppQuery.js';
import { SiteEditorService } from '../application/site-editor/SiteEditorService.js';
import { SqliteAppDatabaseStore } from '../infrastructure/app-backend/SqliteAppDatabaseStore.js';
import { appAnalyticsRouter } from '../presentation/app-runtime/appAnalyticsRoutes.js';
import { appRuntimeRouter } from '../presentation/app-runtime/appRuntimeRouter.js';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { resolve as resolvePath } from 'node:path';
import { now, projectMemberRepo, projectRepo } from './core.js';
import { aiConversationService, repoAccessSecret, taskRepo } from './taskServices.js';

// --- Задеплоенные статические сайты проектов (self-serve воркер-раннер, db/098) ---
// SITE_ARTIFACTS_DIR в prod — вне tarball'а деплоя (переживает релизы). Поддомен собранного
// результата: <slug>.<SITE_BASE_DOMAIN>.
export const siteArtifactsDir = resolvePath(process.env['SITE_ARTIFACTS_DIR'] ?? 'site-artifacts');
export const siteArtifactStorage = new FileSystemSiteArtifactStorage(siteArtifactsDir);
export const siteArtifactRepo = new DrizzleSiteArtifactRepository(db);
export const siteEditorRepo = new DrizzleSiteEditorRepository(db);
export const siteEditorService = new SiteEditorService({
  projects: projectRepo,
  members: projectMemberRepo,
  repository: siteEditorRepo,
  sites: siteArtifactRepo,
  idGen: idGenerator,
  // Промпт правки элемента идёт в чат проекта, ответ воркера возвращается в то же
  // сообщение. Связывается только здесь: сам site-editor про чат ничего не знает.
  chat: new AiConversationEditRunChatSink({ conversations: aiConversationService }),
});
export const SITE_BASE_DOMAIN = process.env['SITE_BASE_DOMAIN'] ?? 'projectsflow.ru';
export const MAX_SITE_BYTES = 25 * 1024 * 1024; // 25 MB на файл собранного сайта.
console.log(`[projectsflow] site artifacts dir: ${siteArtifactsDir}`);

// --- App-backend рантайм (SQLite-per-project, db/102) ---
// APPS_DATA_DIR в prod — вне tarball'а деплоя (переживает релизы), как site-artifacts.
// Один SQLite-файл на проект: apps-data/<project_id>.sqlite (квота 100 МБ на проект).
export const appsDataDir = resolvePath(process.env['APPS_DATA_DIR'] ?? 'apps-data');
export const appBackendRepo = new DrizzleAppBackendRepository(db);
// Надёжный журнал административного аудита Data Explorer (db/136): раскрытие секретов и прочие
// действия участников проекта живут в MariaDB, вне вытесняемого трафиком SQLite-буфера.
export const appAdminAuditRepo = new DrizzleAppAdminAuditRepository(db, idGenerator);
export const appDashboardSettingsRepo = new DrizzleAppDashboardSettingsRepository(db);
export const appDatabaseStore = new SqliteAppDatabaseStore(appsDataDir);
// Secrets without their own env value are derived from the repo access secret, which production
// requires at boot, so nothing falls back to a constant from the public sources.
const derivedSecret = (purpose: string): string => createHmac('sha256', repoAccessSecret).update(purpose).digest('base64url');
// Секрет для подписи OAuth-state и шифрования client_secret провайдеров (срез 9).
export const appOauthSecret = process.env['APP_OAUTH_SECRET'] || process.env['SESSION_SECRET'] || derivedSecret('app-oauth');
export const googleOAuthProvider = new HttpGoogleOAuthProvider();
export const appAuthService = new AppAuthService({
  appDb: appDatabaseStore,
  idGen: idGenerator,
  now,
  secret: appOauthSecret,
  // Client secrets saved while no env secret was set were encrypted with these.
  legacySecrets: ['pf-app-oauth', ''],
  google: googleOAuthProvider,
});
export const manageAppAuthProviders = new ManageAppAuthProviders({
  projects: projectRepo,
  members: projectMemberRepo,
  auth: appAuthService,
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
});
export const runAppQuery = new RunAppQuery({ appBackends: appBackendRepo, appDb: appDatabaseStore });
export const appRuntime = appRuntimeRouter({ authService: appAuthService, runQuery: runAppQuery, settings: appDashboardSettingsRepo });
// --- Трафик опубликованного приложения (db/137): приём визитов + чтение агрегатов ---
// session_hash — посоленный, ротируемый по дню SHA-256 (обезличенный подсчёт уникальных сессий;
// не трекинг между днями). IP/raw UA НЕ хранятся.
export const appTrafficRepo = new DrizzleAppTrafficRepository(db);
export const appVisitRateLimiter = new InMemoryRateLimiter();
setInterval(() => appVisitRateLimiter.pruneExpired(), 5 * 60_000).unref();
export const analyticsSalt = process.env['APP_ANALYTICS_SALT'] || process.env['SESSION_SECRET'] || derivedSecret('app-analytics');
export const recordAppVisit = new RecordAppVisit({
  traffic: appTrafficRepo,
  rateLimiter: appVisitRateLimiter,
  hashSession: (raw) => createHash('sha256').update(`${analyticsSalt}:${raw}`).digest('hex'),
  now,
});
export const appAnalyticsRuntime = appAnalyticsRouter({ recordAppVisit });
export const getAppTraffic = new GetAppTraffic({ projects: projectRepo, members: projectMemberRepo, traffic: appTrafficRepo });
// app-ключ: случайный публичный идентификатор приложения; храним только SHA-256 (как agent-токены).
export const provisionAppBackend = new ProvisionAppBackend({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  projects: projectRepo,
  members: projectMemberRepo,
  genKey: () => `pfapp_${randomBytes(24).toString('hex')}`,
  hashKey: (k) => createHash('sha256').update(k).digest('hex'),
});
export const getAppBackendStatus = new GetAppBackendStatus({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  projects: projectRepo,
  members: projectMemberRepo,
});
console.log(`[projectsflow] apps data dir: ${appsDataDir}`);

// --- file-sync (PF Desktop Companion, миграция db/044) ---
export const syncBlobsDir = resolvePath(process.env['SYNC_BLOBS_DIR'] ?? 'sync-blobs');
export const blobStorage = new FileSystemBlobStorage(syncBlobsDir);
export const SYNC_MAX_BLOB_BYTES = Number(process.env['SYNC_MAX_BLOB_BYTES'] ?? 100 * 1024 * 1024); // 100 MB/файл
export const SYNC_DRAFT_PIN_SECONDS = Number(process.env['SYNC_DRAFT_PIN_SECONDS'] ?? 6 * 60 * 60); // 6h
export const SYNC_DRAFT_MAX_AGE_SECONDS = Number(process.env['SYNC_DRAFT_MAX_AGE_SECONDS'] ?? 24 * 60 * 60); // 24h
// Server-authoritative ignore-set (обе стороны тянут и сверяют hash). См. дизайн §5.
export const SYNC_IGNORE_SET = [
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'bin',
  'obj',
  '.idea',
  '.vs',
  '.DS_Store',
  'Thumbs.db',
];
export const fileSyncService = new FileSyncService({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  repo: new DrizzleFileSyncRepository(db),
  storage: blobStorage,
  idGen: idGenerator,
  now,
  serverIgnoreSet: SYNC_IGNORE_SET,
  draftPinTtlSeconds: SYNC_DRAFT_PIN_SECONDS,
  maxBlobBytes: SYNC_MAX_BLOB_BYTES,
});
console.log(`[projectsflow] sync blobs dir: ${syncBlobsDir}`);
// Periodic GC: abort stale draft-снепшоты + удалить осиротевшие непинованные блобы.
setInterval(
  () => {
    void fileSyncService
      .pruneExpired(SYNC_DRAFT_MAX_AGE_SECONDS, 500)
      .then((r) => {
        if (r.abortedDrafts > 0 || r.deletedBlobs > 0) {
          console.log(`[projectsflow] sync-gc: aborted ${r.abortedDrafts} drafts, deleted ${r.deletedBlobs} blobs`);
        }
      })
      .catch((e) => console.error('[projectsflow] sync-gc error:', e));
  },
  10 * 60 * 1000,
).unref();


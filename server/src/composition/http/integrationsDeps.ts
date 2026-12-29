// Зависимости HTTP-слоя для createApp (см. index.ts): integrations, automation, siteEditor, search, telegram, llm, admin, finance, secrets, monitoring, kb.
import { fileURLToPath } from 'node:url';
import { pool } from '../../infrastructure/db/index.js';
import { IndexNowGateway } from '../../infrastructure/seo/IndexNowGateway.js';
import { IndexNotice } from '../../application/seo/IndexNotice.js';
import { SiteCheck } from '../../application/seo/SiteCheck.js';
import { PublicPageProbe } from '../../infrastructure/seo/PublicPageProbe.js';
import { publicAnalytics } from '../../presentation/seo/analytics.js';
import { SeoService } from '../../application/seo/SeoService.js';
import { LocalSeoFiles } from '../../infrastructure/seo/LocalSeoFiles.js';
import { SearchReports } from '../../infrastructure/seo/SearchReports.js';
import { MysqlSeoRepository } from '../../infrastructure/seo/MysqlSeoRepository.js';
import type { AppDeps } from '../../presentation/http.js';
import { BulkCreateCredential } from '../../application/kb/BulkCreateCredential.js';
import { BulkSetPlanAsAdmin } from '../../application/admin/BulkSetPlanAsAdmin.js';
import { ConnectKbRepo } from '../../application/kb/ConnectKbRepo.js';
import { DeleteKbDocument } from '../../application/kb/DeleteKbDocument.js';
import { DeleteSecret } from '../../application/secrets/DeleteSecret.js';
import { DeleteUserAsAdmin, GetUserDeletionPreview } from '../../application/admin/DeleteUserAsAdmin.js';
import { DisconnectKb } from '../../application/kb/DisconnectKb.js';
import { GetAdminUserOverview } from '../../application/admin/GetAdminUserOverview.js';
import { GetKbDocument } from '../../application/kb/GetKbDocument.js';
import { GetPlatformStats } from '../../application/admin/GetPlatformStats.js';
import { GetProjectFinance } from '../../application/finance/GetProjectFinance.js';
import { GetSecret } from '../../application/secrets/GetSecret.js';
import { InitKbRepo } from '../../application/kb/InitKbRepo.js';
import { InitLocalKb } from '../../application/kb/InitLocalKb.js';
import { ListAllProjects } from '../../application/admin/ListAllProjects.js';
import { ListAllSupportTickets } from '../../application/admin/ListAllSupportTickets.js';
import { ListAllUsers } from '../../application/admin/ListAllUsers.js';
import { ListKbDocuments } from '../../application/kb/ListKbDocuments.js';
import { ListSecretKeys } from '../../application/secrets/ListSecretKeys.js';
import { ListUserProjectsWithDispatcher } from '../../application/admin/ListUserProjectsWithDispatcher.js';
import { ListUserProjectsWithFavorites } from '../../application/admin/ListUserProjectsWithFavorites.js';
import { ManageEmployees } from '../../application/finance/ManageEmployees.js';
import { ManageProjectFinance } from '../../application/finance/ManageProjectFinance.js';
import { ManageTimeTracking } from '../../application/time-tracking/ManageTimeTracking.js';
import { PutSecret } from '../../application/secrets/PutSecret.js';
import { SearchTasks } from '../../application/task/SearchTasks.js';
import { IndexProjectDocuments } from '../../application/semantic-search/IndexProjectDocuments.js';
import { SemanticSearchAndAsk } from '../../application/semantic-search/SemanticSearchAndAsk.js';
import { DrizzleSemanticDocumentRepository } from '../../infrastructure/repositories/DrizzleSemanticDocumentRepository.js';
import { db } from '../../infrastructure/db/index.js';
import { SendPasswordResetAsAdmin } from '../../application/admin/SendPasswordResetAsAdmin.js';
import { SetSupportTicketStatus } from '../../application/admin/SetSupportTicketStatus.js';
import { SetUserPlanAsAdmin } from '../../application/admin/SetUserPlanAsAdmin.js';
import { SetUserProjectFavorite } from '../../application/admin/SetUserProjectFavorite.js';
import { SignOutUserEverywhere } from '../../application/admin/SignOutUserEverywhere.js';
import { UpdateUserAsAdmin } from '../../application/admin/UpdateUserAsAdmin.js';
import { WriteKbDocument } from '../../application/kb/WriteKbDocument.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { now, projectMemberRepo, projectRepo, resolveActiveWorkspace, sessionRepo, userRepo } from '../core.js';
import { manageWebhooks, manageWorkflows } from '../notifications.js';
import { adminAuditLog, adminRepo, aiPromptLlm, attachmentStorage, connectTelegramAccount, emailSender, employeeRepo, getTelegramStatus, gitTokenDelegationRepo, githubTokenRepo, kbDocumentRepo, kbRepo, kbStore, llmConnectionService, llmGateway, llmSettingsService, llmTextGenerator, pairTelegramAccount, platformStatsRepo, projectFinanceRepo, secretsRepo, taskCommitRepo, taskRepo, taskSearchRepo, telegramWebhookSecret, timeEntryRepo, visibleTaskIds } from '../taskServices.js';
import { supportTicketRepo } from '../messaging.js';
import { handleTelegramWebhook } from '../telegramComposer.js';
import { siteEditorService } from '../sitesAndApps.js';
import { enqueueMonitoringAnalysisJob, listServerAnalysisHistory, listServersUseCase, manageAlertRules, manageIncidentPolicy, manageServers, monitoringAlertCenter, monitoringOverview, monitoringQueries, waitForMonitoringAnalysisJob } from '../monitoring.js';
import { requestPasswordReset } from '../automationJobs.js';

export const integrationsHttpDeps: AppDeps['integrations'] = {
  webhooks: manageWebhooks,
};

export const automationHttpDeps: AppDeps['automation'] = {
  workflows: manageWorkflows,
};

export const siteEditorHttpDeps: AppDeps['siteEditor'] = {
  service: siteEditorService,
};

export const searchHttpDeps: AppDeps['search'] = {
  // UI-поиск изолирован по активному пространству (agent-инстанс ниже — без резолвера,
  // глобален by-design).
  searchTasks: new SearchTasks({ search: taskSearchRepo, resolveActiveWorkspace, visibleTaskIds }),
};

const semanticDocRepo = new DrizzleSemanticDocumentRepository(db);
const semanticIndexer = new IndexProjectDocuments({
  semanticDocs: semanticDocRepo,
  tasks: taskRepo,
  comments: semanticDocRepo,
  commits: taskCommitRepo,
  kbDocs: kbDocumentRepo,
  idGen: idGenerator,
});

export const semanticSearchHttpDeps: AppDeps['semanticSearch'] = new SemanticSearchAndAsk({
  semanticDocs: semanticDocRepo,
  indexer: semanticIndexer,
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  llm: aiPromptLlm,
  resolveActiveWorkspace,
  visibleTaskIds,
});

export const telegramHttpDeps: AppDeps['telegram'] = {
  pairing: pairTelegramAccount,
  connect: connectTelegramAccount,
  status: getTelegramStatus,
  handler: handleTelegramWebhook,
  webhookSecret: telegramWebhookSecret,
  users: userRepo,
};

export const llmHttpDeps: AppDeps['llm'] = {
  connections: llmConnectionService,
  settings: llmSettingsService,
  gateway: llmGateway,
  text: llmTextGenerator,
};

const seoCache = fileURLToPath(new URL('../../../../.cache/seo/', import.meta.url));
const production = process.env.NODE_ENV === 'production';
const key = process.env.SEO_INDEXNOW_KEY;
const proof = key && /^[a-zA-Z0-9-]{8,128}$/.test(key) && key.toLowerCase() !== 'llms-full' ? key : '';
export const seoService = new SeoService(new MysqlSeoRepository(pool),
  new LocalSeoFiles(fileURLToPath(new URL('../../../../landing/dist/', import.meta.url)), seoCache),
  new SearchReports(process.env), Date.now,
  production ? new SiteCheck(new PublicPageProbe(fetch, { ...publicAnalytics(process.env), proof })) : undefined,
  production && proof
    ? new IndexNotice(IndexNowGateway.production(proof, seoCache)) : undefined);

export const adminHttpDeps: AppDeps['admin'] = {
  seo: seoService,
  getPlatformStats: new GetPlatformStats({ repo: platformStatsRepo, now }),
  listAllProjects: new ListAllProjects(adminRepo),
  listAllUsers: new ListAllUsers(adminRepo, now),
  updateUser: new UpdateUserAsAdmin(adminRepo, adminAuditLog),
  deleteUser: new DeleteUserAsAdmin({ repo: adminRepo, storage: attachmentStorage, audit: adminAuditLog }),
  bulkSetPlan: new BulkSetPlanAsAdmin({ users: userRepo, audit: adminAuditLog, idGen: idGenerator, now }),
  signOutEverywhere: new SignOutUserEverywhere({ repo: adminRepo, sessions: sessionRepo, audit: adminAuditLog }),
  sendPasswordReset: new SendPasswordResetAsAdmin({ repo: adminRepo, requestPasswordReset, audit: adminAuditLog }),
  getUserOverview: new GetAdminUserOverview({ repo: adminRepo, audit: adminAuditLog, now }),
  getUserDeletionPreview: new GetUserDeletionPreview(adminRepo),
  listUserProjectsWithDispatcher: new ListUserProjectsWithDispatcher({
    members: projectMemberRepo,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
  }),
  listUserProjectsWithFavorites: new ListUserProjectsWithFavorites({
    members: projectMemberRepo,
  }),
  setUserProjectFavorite: new SetUserProjectFavorite({
    projects: projectRepo,
    members: projectMemberRepo,
  }),
  listAllSupportTickets: new ListAllSupportTickets(supportTicketRepo),
  setSupportTicketStatus: new SetSupportTicketStatus(supportTicketRepo),
  setUserPlanAsAdmin: new SetUserPlanAsAdmin({ users: userRepo, audit: adminAuditLog, now }),
  emailSender,
};

export const financeHttpDeps: AppDeps['finance'] = {
  manageEmployees: new ManageEmployees({
    employees: employeeRepo,
    finance: projectFinanceRepo,
    idGen: idGenerator,
    now,
  }),
  manageProjectFinance: new ManageProjectFinance({
    projects: projectRepo,
    members: projectMemberRepo,
    employees: employeeRepo,
    finance: projectFinanceRepo,
    idGen: idGenerator,
    now,
  }),
  getProjectFinance: new GetProjectFinance({
    projects: projectRepo,
    members: projectMemberRepo,
    employees: employeeRepo,
    finance: projectFinanceRepo,
    now,
  }),
};

const envUsdToRub = Number(process.env['TIME_TRACKING_USD_TO_RUB_RATE'] ?? '');
export const timeTrackingHttpDeps: AppDeps['timeTracking'] = {
  manage: new ManageTimeTracking({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    users: userRepo,
    employees: employeeRepo,
    finance: projectFinanceRepo,
    timeEntries: timeEntryRepo,
    aiCosts: timeEntryRepo,
    idGen: idGenerator,
    now,
    usdToRubRate: Number.isFinite(envUsdToRub) && envUsdToRub > 0 ? envUsdToRub : undefined,
  }),
};

export const secretsHttpDeps: AppDeps['secrets'] = {
  putSecret: new PutSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
  getSecret: new GetSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
  deleteSecret: new DeleteSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
  listSecretKeys: new ListSecretKeys({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
};

export const monitoringHttpDeps: AppDeps['monitoring'] = {
  listServers: listServersUseCase,
  manageServers,
  queries: monitoringQueries,
  manageAlertRules,
  overview: monitoringOverview,
  alertCenter: monitoringAlertCenter,
  analysisEnqueue: enqueueMonitoringAnalysisJob,
  analysisWaitFor: waitForMonitoringAnalysisJob,
  analysisHistory: listServerAnalysisHistory,
};

export const incidentsHttpDeps: NonNullable<AppDeps['incidents']> = {
  manage: manageIncidentPolicy,
};

export const kbHttpDeps: AppDeps['kb'] = {
  initKbRepo: new InitKbRepo({
    projects: projectRepo,
    members: projectMemberRepo,
    tokens: githubTokenRepo,
    kb: kbRepo,
  }),
  connectKbRepo: new ConnectKbRepo({
    projects: projectRepo,
    members: projectMemberRepo,
    tokens: githubTokenRepo,
    kb: kbRepo,
  }),
  disconnectKb: new DisconnectKb({ projects: projectRepo, members: projectMemberRepo }),
  initLocalKb: new InitLocalKb({ projects: projectRepo, members: projectMemberRepo }),
  listKbDocuments: new ListKbDocuments({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  getKbDocument: new GetKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  writeKbDocument: new WriteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  deleteKbDocument: new DeleteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  bulkCreateCredential: new BulkCreateCredential({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
    secrets: secretsRepo,
  }),
};

import type { ResolveActiveWorkspace } from '../workspace/activeWorkspace.js';
import type { AiPromptJob, AiPromptJobMode } from '../../domain/ai-prompt/AiPromptJob.js';
import {
  AiPromptDispatcherNotConfiguredError,
  AiPromptProjectHasNoDispatcherError,
} from '../../domain/ai-prompt/errors.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { RateLimiter } from '../ports/RateLimiter.js';
import type { ListKbDocuments } from '../kb/ListKbDocuments.js';
import type { GetKbDocument } from '../kb/GetKbDocument.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { AiPromptJobRepository } from './AiPromptJobRepository.js';
import { prepareKbContext } from './prepareKbContext.js';
import { prepareComposeContext, type ComposeProjectScope } from './prepareComposeContext.js';

const RATE_LIMIT_PER_HOUR = 60;
// compose тяжелее (2 прохода opus + KB многих проектов) — отдельный, более строгий лимит.
const RATE_LIMIT_COMPOSE_PER_HOUR = 30;
// assistant — машинная очередь продуктов (DocsFlow/ScanFlow), а не кнопка в UI: лимит щедрый,
// он тут страховка от runaway-цикла продукта, а не защита от живого пользователя.
const RATE_LIMIT_ASSISTANT_PER_HOUR = 300;
// text — текстовый шлюз Codex для других проектов (POST /api/ai/text-jobs). Тоже машинный
// клиент: лимит — страховка от зацикленного скрипта, а не от живого пользователя.
const RATE_LIMIT_TEXT_PER_HOUR = 300;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export class AiPromptRateLimitedError extends Error {
  constructor() {
    super('Превышен лимит AI-запросов (60 в час). Попробуй позже.');
    this.name = 'AiPromptRateLimitedError';
  }
}

type Deps = {
  readonly resolveActiveWorkspace?: ResolveActiveWorkspace;
  // Подписи пространств у проектов-кандидатов compose при projectScope='all'.
  readonly listWorkspacesForUser?: (
    userId: string,
  ) => Promise<readonly { readonly id: string; readonly name: string }[]>;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly aiPromptJobs: AiPromptJobRepository;
  readonly onQueued?: (dispatcher: string) => void;
  readonly listKbDocuments: ListKbDocuments;
  readonly getKbDocument: GetKbDocument;
  // Открытые задачи проектов-кандидатов для compose-контекста (см. prepareComposeContext).
  // Опционально: без него модель не увидит существующие задачи и всегда создаст новые.
  readonly tasks?: Pick<TaskRepository, 'listByProjects'>;
  readonly rateLimiter: RateLimiter;
  /**
   * Резолвер дефолтного диспетчера для Inbox-задач (без projectId).
   * Возвращает userId или null если не сконфигурирован
   * (env AI_PROMPT_DEFAULT_DISPATCHER_EMAIL не задан или юзера нет).
   */
  readonly resolveDefaultDispatcherUserId: () => Promise<string | null>;
  /**
   * Исполняет ли этот режим сам сервер (подписка ChatGPT, см. ServerExecutionPolicy). Тогда
   * назначенный диспетчер не обязателен: job всё равно возьмёт сервер, а dispatcher_user_id
   * (NOT NULL) заполняется дефолтным диспетчером или автором.
   */
  readonly serverHandlesMode?: (mode: AiPromptJobMode) => Promise<boolean>;
};

export type EnqueueAiPromptJobInput = {
  readonly userId: string;
  // Для 'compose-advanced' — это JSON-строка сегментов из pass-1, а не свободный текст.
  readonly text: string;
  readonly projectId: string | null;
  // 'improve' (legacy, default) | 'compose' (pass-1) | 'compose-advanced' (ленивый pass-2)
  // | 'assistant' (очередь ИИ-ассистентов продуктов, только agent-API)
  // | 'text' (текстовый шлюз Codex, только POST /api/ai/text-jobs).
  readonly sourceId?: string | null;
  readonly operation?: string | null;
  readonly mode?: AiPromptJobMode;
  // compose: проекты-кандидаты активного пространства (по умолчанию, веб) или всех
  // пространств пользователя ('all' — Telegram-бот). См. ComposeProjectScope.
  readonly projectScope?: ComposeProjectScope;
};

export class EnqueueAiPromptJob {
  constructor(private readonly deps: Deps) {}

  async execute(input: EnqueueAiPromptJobInput): Promise<AiPromptJob> {
    const mode: AiPromptJobMode = input.mode ?? 'improve';
    // pass-1 и ленивый pass-2 — оба opus-тяжёлые и кросс-проектные: общий лимит и общая
    // логика резолва диспетчера. advanced отличается лишь тем, что НЕ собирает контекст
    // кандидатов (полную KB воркер берёт сам по projectId'ам из сегментов через /kb-bundle).
    const isComposeLike = mode === 'compose' || mode === 'compose-advanced';
    // assistant: payload самодостаточен (frontmatter + шаги) — KB не собираем вовсе,
    // диспетчер резолвится с fallback'ом на дефолтного (как у compose), чтобы очередь
    // продукта не падала 503, если у его проекта диспетчер не назначен.
    const isAssistant = mode === 'assistant';
    // text: конверт { v, instructions, input } самодостаточен — KB не собираем, диспетчер
    // резолвится с fallback'ом на дефолтного, как у assistant.
    const isText = mode === 'text';

    // Rate-limit (per userId). Ставим bucket до permission-checks, чтобы подбор валидных
    // projectId'ов не обходил лимит. compose, assistant и text — отдельные bucket'ы.
    const bucket = isText
      ? `ai-text:${input.userId}`
      : isAssistant
        ? `ai-assistant:${input.userId}`
        : isComposeLike
          ? `ai-compose:${input.userId}`
          : `ai-prompt:${input.userId}`;
    const perHour = isText
      ? RATE_LIMIT_TEXT_PER_HOUR
      : isAssistant
        ? RATE_LIMIT_ASSISTANT_PER_HOUR
        : isComposeLike
          ? RATE_LIMIT_COMPOSE_PER_HOUR
          : RATE_LIMIT_PER_HOUR;
    if (!this.deps.rateLimiter.hit(bucket, perHour, RATE_LIMIT_WINDOW_MS)) {
      throw new AiPromptRateLimitedError();
    }

    // AI-переработка/compose доступна ВСЕМ тарифам бесплатно и без списания лимитов
    // (сознательное решение): гейта плана/бюджета тут нет. От злоупотребления защищает
    // rate-limit выше (improve 60/час, compose 30/час на пользователя).

    let dispatcherUserId: string;
    let kbContext: string | null = null;

    if (input.projectId !== null) {
      // Permission на проект + резолв dispatcher'а проекта.
      const { project } = await requireProjectAccess(
        this.deps,
        input.projectId,
        input.userId,
        'read_project',
      );
      if (project.dispatcherUserId) {
        dispatcherUserId = project.dispatcherUserId;
      } else if (await this.serverHandles(mode)) {
        dispatcherUserId = (await this.deps.resolveDefaultDispatcherUserId()) ?? input.userId;
      } else if (isComposeLike || isAssistant || isText) {
        // compose кросс-проектный: если у текущего проекта нет диспетчера — отдаём
        // дефолтному (он лишь гоняет Claude, не обязан быть диспетчером всех кандидатов).
        // assistant — по той же причине: очередь продукта не должна вставать из-за
        // неназначенного диспетчера у его проекта.
        const fallback = await this.deps.resolveDefaultDispatcherUserId();
        if (!fallback) throw new AiPromptProjectHasNoDispatcherError(input.projectId);
        dispatcherUserId = fallback;
      } else {
        throw new AiPromptProjectHasNoDispatcherError(input.projectId);
      }
      // improve: KB одного (текущего) проекта. compose: KB-контекст собирается ниже
      // из ВСЕХ проектов-кандидатов, поэтому одиночный KB здесь не нужен.
      if (mode === 'improve') {
        kbContext = await prepareKbContext(project, input.userId, this.deps);
      }
    } else {
      const defaultDispatcher = await this.deps.resolveDefaultDispatcherUserId();
      if (defaultDispatcher) {
        dispatcherUserId = defaultDispatcher;
      } else if (await this.serverHandles(mode)) {
        dispatcherUserId = input.userId;
      } else {
        throw new AiPromptDispatcherNotConfiguredError();
      }
    }

    if (mode === 'compose') {
      // Дайджесты всех проектов-кандидатов пользователя (для разбивки + классификации).
      // Best-effort: если KB/проектов нет — compose всё равно отработает (без заземления).
      const ctx = await prepareComposeContext(
        input.userId,
        this.deps,
        input.text,
        input.projectScope ?? 'active',
      );
      kbContext = ctx?.block ?? null;
    }

    const created = await this.deps.aiPromptJobs.create({
      createdBy: input.userId,
      projectId: input.projectId,
      dispatcherUserId,
      mode,
      inputText: input.text,
      ...(isText && input.sourceId ? { sourceId: input.sourceId, operation: input.operation } : {}),
      kbContext,
    });
    if (mode !== 'assistant' && mode !== 'merge') {
      try { this.deps.onQueued?.(dispatcherUserId); } catch { /* a wakeup cannot roll back a write */ }
    }
    return created;
  }

  private async serverHandles(mode: AiPromptJobMode): Promise<boolean> {
    if (!this.deps.serverHandlesMode) return false;
    return this.deps.serverHandlesMode(mode).catch(() => false);
  }
}

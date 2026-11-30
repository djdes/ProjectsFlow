import type { Deps } from './composerTypes.js';

// Состояние сервиса композитора. Бывшие приватные поля TelegramComposerService живут здесь;
// функции модулей composer/ получают его первым аргументом `c` вместо `this`.
export type ComposerCtx = {
  readonly deps: Deps;
  readonly activeSpinners: Map<string, () => Promise<void>>;
  readonly callbackLocks: Map<string, Promise<void>>;
  // sourceKey черновика → Telegram id автора без аккаунта (смешанная группа, actAsUserId).
  readonly actAsAuthors: Map<string, number>;
  // Разборы с ai_started_at раньше этого момента начаты прошлым процессом (см. resumeOrphanedCompose).
  bootedAt: Date;
  orphansChecked: boolean;
};

export function createComposerContext(deps: Deps): ComposerCtx {
  const c: ComposerCtx = {
    deps,
    activeSpinners: new Map(),
    callbackLocks: new Map(),
    actAsAuthors: new Map(),
    bootedAt: new Date(0),
    orphansChecked: false,
  };
  c.bootedAt = composerNow(c);
  return c;
}

export function composerNow(c: ComposerCtx): Date {
  return c.deps.now ? c.deps.now() : new Date();
}

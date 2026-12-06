// Ссылки вперёд внутри composition root: замыкания ранних модулей вызывают объекты, которые
// собираются в более поздних (раньше это был один файл index.ts, и замыкания видели их напрямую).
// Поздний модуль регистрирует объект сразу после создания; замыкания вызываются только после
// полной инициализации, как и прежде.
import type { taskRepo as taskRepoValue } from './taskServices.js';
import type { hiddenTaskIds as hiddenTaskIdsValue } from './taskServices.js';
import type { telegramGroupOnboarding as telegramGroupOnboardingValue } from './telegramComposer.js';
import type { sendWorkspacePersonalDigest as sendWorkspacePersonalDigestValue } from './digests.js';

type Late = {
  taskRepo?: typeof taskRepoValue;
  hiddenTaskIds?: typeof hiddenTaskIdsValue;
  telegramGroupOnboarding?: typeof telegramGroupOnboardingValue;
  sendWorkspacePersonalDigest?: typeof sendWorkspacePersonalDigestValue;
};

export const late: Late = {};

export function requireLate<K extends keyof Late>(key: K): NonNullable<Late[K]> {
  const value = late[key];
  if (value === undefined) throw new Error(`composition: ${key} ещё не создан`);
  return value as NonNullable<Late[K]>;
}

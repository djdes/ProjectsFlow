import type {
  TelegramNotificationPrefs,
} from '../../../domain/telegram/TelegramNotificationPrefs.js';
import { buildAssigneeMenu } from '../assigneeBrowse.js';
import { BROWSE_LIMIT } from './constants.js';
import type { Ctx } from './context.js';
import { chunk2, escapeHtml } from './format.js';
import { assigneeDeps, sendReply, visibleTasks } from './shared.js';

export async function handleStart(
  c: Ctx,
  tgUserId: number,
  chatId: number,
  firstName: string | undefined,
): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    const profileUrl = `${c.deps.appUrl.replace(/\/$/, '')}/profile`;
    await sendReply(c, 
      chatId,
      `👋 Привет! Чтобы получать уведомления, открой <a href="${profileUrl}">профиль ProjectsFlow</a>, нажми «Подключить Telegram» и перейди по ссылке к боту.`,
    );
    return;
  }
  await c.deps.users.markTelegramStarted(userId, chatId);
  const name = firstName ? `, ${firstName}` : '';
  await sendReply(c, 
    chatId,
    `✅ Готово${name}! Бот подключён ко всему твоему аккаунту — доступны все проекты.\n\n` +
      `📝 Чтобы создать задачу, просто напиши мне текст — она уйдёт во «Входящие». ` +
      `Для конкретного проекта: <code>+Проект текст</code>.\n\n` +
      `Все возможности — /help`,
  );
}

export async function handleChatId(c: Ctx, chatId: number, isGroup: boolean, title: string | null): Promise<void> {
  if (isGroup) {
    await sendReply(c, 
      chatId,
      `🆔 ID группы${title ? ` «${escapeHtml(title)}»` : ''}: <code>${chatId}</code>\n\n` +
        'Вставьте его в «Настройки пространства» → «Telegram-группы» → «Добавить по ID». ' +
        'Проще — кнопка «Подключить группу» там же: id подставится сам.',
    );
    return;
  }
  await sendReply(c, 
    chatId,
    `🆔 Это личный чат, ваш Telegram ID: <code>${chatId}</code>.\n` +
      'Чтобы узнать ID группы, добавьте меня в группу и напишите там /id.',
  );
}

// /start в группе → привязка чата к аккаунту отправителя (first-writer-wins). НЕ трогаем
// личный DM-чат владельца (markTelegramStarted): это ЛС-функция, увела бы уведомления в группу.
export async function handleGroupStart(c: Ctx, tgUserId: number, chatId: number): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    const profileUrl = `${c.deps.appUrl.replace(/\/$/, '')}/profile`;
    await sendReply(c, 
      chatId,
      `👋 Сначала привяжи Telegram: на <a href="${profileUrl}">${profileUrl}</a> нажми «Login with Telegram», затем снова отправь /start здесь.`,
    );
    return;
  }
  const { ownerUserId, created } = await c.deps.groupOwners.bindIfAbsent(chatId, userId);
  // Привязка нужна ТОЛЬКО чтобы ловить сообщения от участников без аккаунта: у каждого
  // привязанного задачи и так создаются в ЕГО проектах. Владелец группы — «корзина» для
  // непривязанных.
  if (created) {
    await sendReply(c, 
      chatId,
      `✅ Готово. Каждый участник с аккаунтом создаёт задачи в СВОИХ проектах — просто пишет мне текст.\n\n` +
        `Сообщения от участников <b>без аккаунта</b> ProjectsFlow будут падать в твои «Входящие».`,
    );
    return;
  }
  if (ownerUserId === userId) {
    await sendReply(c, 
      chatId,
      'ℹ️ Уже настроено на тебя. Каждый участник с аккаунтом пишет задачи в свои проекты; сообщения без аккаунта — в твои «Входящие».',
    );
    return;
  }
  const owner = await c.deps.users.getById(ownerUserId).catch(() => null);
  const name = owner?.displayName ?? 'другого участника';
  await sendReply(c, 
    chatId,
    `ℹ️ У тебя есть аккаунт — просто пиши мне текст, задачи создаются в ТВОИХ проектах.\n\n` +
      `(Сообщения от участников без аккаунта ловит «Входящие» ${escapeHtml(name)}.)`,
  );
}

export async function handlePause(c: Ctx, tgUserId: number, chatId: number): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    await sendReply(c, chatId, '⚠️ Сначала привяжи Telegram через /profile.');
    return;
  }
  const allOff: TelegramNotificationPrefs = {
    commentOnMyTask: false,
    mention: false,
    statusChange: false,
    ralphQuestion: false,
    ralphAnswer: false,
    taskDone: false,
  };
  await c.deps.users.updateTelegramPrefs(userId, allOff);
  const profileUrl = `${c.deps.appUrl.replace(/\/$/, '')}/profile`;
  await sendReply(c, 
    chatId,
    `⏸️ Уведомления приостановлены. Включить отдельные типы — на <a href="${profileUrl}">${profileUrl}</a>.`,
  );
}

export async function handlePending(c: Ctx, tgUserId: number, chatId: number): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    await sendReply(c, chatId, '⚠️ Сначала привяжи Telegram через /profile.');
    return;
  }
  const projects = await c.deps.members.listProjectsForUser(userId);
  const pending: {
    projectId: string;
    projectName: string;
    taskId: string;
    description: string | null;
  }[] = [];
  for (const p of projects) {
    const list = await visibleTasks(c, userId, await c.deps.tasks.listByProject(p.id));
    for (const t of list) {
      if (t.status === 'awaiting_clarification') {
        pending.push({
          projectId: p.id,
          projectName: p.name,
          taskId: t.id,
          description: t.description,
        });
      }
    }
  }
  if (pending.length === 0) {
    await sendReply(c, chatId, '✨ Нет открытых уточнений.');
    return;
  }
  const base = c.deps.appUrl.replace(/\/$/, '');
  const lines = pending
    .slice(0, 20)
    .map((p) => {
      // ?task= deep-link открывает диалог задачи на board (см. KanbanBoard).
      const url = `${base}/projects/${p.projectId}?task=${p.taskId}`;
      const excerpt = (p.description ?? '').slice(0, 80) || '(без описания)';
      return `• <b>${escapeHtml(p.projectName)}</b>: <a href="${url}">${escapeHtml(excerpt)}</a>`;
    })
    .join('\n');
  await sendReply(c, 
    chatId,
    `🤔 <b>Открытые уточнения (${pending.length}):</b>\n\n${lines}`,
  );
}

export async function handleHelp(c: Ctx, chatId: number): Promise<void> {
  const bot = c.deps.botUsername ? `@${c.deps.botUsername}` : '@бот';
  await sendReply(c, 
    chatId,
    `🤖 <b>ProjectsFlow-бот</b>\n\n` +
      `<b>Создавай задачи прямо отсюда — заходить в проекты не нужно:</b>\n\n` +
      `📥 <b>Во «Входящие»</b> — просто напиши текст:\n` +
      `   <code>Купить домен для лендинга</code>\n\n` +
      `📁 <b>В конкретный проект</b> — добавь <code>+Проект</code> в начало:\n` +
      `   <code>+ScanFlow поправить парсинг чеков</code>\n` +
      `   <i>имя подскажу кнопками, если совпадёт несколько</i>\n\n` +
      `👤 <b>Назначить ответственного</b> — добавь <code>@Имя</code> в конец:\n` +
      `   <code>+DocsFlow обновить шаблон @Олег</code>\n` +
      `   <i>задача сразу появится у коллеги; он сможет выполнить её или сменить ответственного</i>\n\n` +
      `👥 <b>Совместная задача</b> — назови двух и больше: <code>${bot} собрать отчёт @Олег @Ира</code>\n` +
      `   <i>каждый получит такую же задачу, в описании будут перечислены все исполнители</i>\n\n` +
      `⚡ <b>Из любого чата</b> — набери <code>${bot} текст задачи</code> и выбери проект из списка.\n\n` +
      `💬 <b>Комментарий</b> — ответь (reply) на карточку задачи от бота. Участники получат уведомление.\n` +
      `   <i>В сводке выдели название задачи и ответь с цитатой — комментарий попадёт к ней; без цитаты бот спросит, к какой задаче.</i>\n\n` +
      `<b>Команды:</b>\n` +
      `/tasks — задачи по ответственным\n` +
      `/pending — задачи «На уточнении»\n` +
      `/pause — выключить уведомления\n` +
      `/start — переподключить бота\n` +
      `/id — ID группы для настроек пространства\n` +
      `/help — эта справка\n\n` +
      `🔗 <i>Telegram привязан ко всему аккаунту сразу — доступны все твои проекты.</i>`,
  );
}

// --- /tasks: экран 1 «по ответственным» → карточки задач; «📁 По проектам» (bt:root)
//     ведёт на старый браузер проект → задачи → карточка. ---
export async function handleTasks(c: Ctx, tgUserId: number, chatId: number): Promise<void> {
  const userId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    await sendReply(c, chatId, '⚠️ Сначала привяжи Telegram через /profile.');
    return;
  }
  await sendAssigneeMenu(c, chatId, userId);
}

// Меню «по ответственным». ownerUserId — чей охват проектов показываем (в личке —
// сам вызывающий; в группе — владелец привязки, см. handleGroupAssigneeMenu).
export async function sendAssigneeMenu(c: Ctx, chatId: number, ownerUserId: string): Promise<void> {
  const menu = await buildAssigneeMenu(assigneeDeps(c), ownerUserId);
  if (!menu) {
    await sendReply(c, chatId, '📭 У тебя пока нет проектов. Напиши текст — создам задачу во «Входящие».');
    return;
  }
  await sendReply(c, chatId, menu.text, menu.keyboard);
}

// Пустое @упоминание в группе: меню по ответственным от имени владельца привязки.
// Не привязано → подсказка /start (та же привязка, что ловит задачи непривязанных).
export async function handleGroupAssigneeMenu(c: Ctx, chatId: number): Promise<void> {
  const ownerUserId = await c.deps.groupOwners.getOwnerUserId(chatId);
  if (!ownerUserId) {
    await sendReply(c, 
      chatId,
      '⚠️ Группа не привязана к аккаунту. Отправь /start, чтобы привязать её к себе, — и вызывай меню задач пустым упоминанием.',
    );
    return;
  }
  await sendAssigneeMenu(c, chatId, ownerUserId);
}

// Экран «По проектам» (бывший корень /tasks) — вторичная навигация с кнопки bt:root.
export async function sendProjectList(c: Ctx, chatId: number, userId: string): Promise<void> {
  const projects = await c.deps.members.listProjectsForUser(userId);
  if (projects.length === 0) {
    await sendReply(c, chatId, '📭 У тебя пока нет проектов. Напиши текст — создам задачу во «Входящие».');
    return;
  }
  const shown = projects.slice(0, BROWSE_LIMIT);
  const rows = chunk2(
    shown.map((p) => ({ text: p.name.slice(0, 40), callback_data: `bt:p:${p.id}` })),
  );
  const note =
    projects.length > BROWSE_LIMIT
      ? `\n\n<i>Показаны первые ${BROWSE_LIMIT} из ${projects.length} — остальные в интерфейсе.</i>`
      : '';
  await sendReply(c, chatId, `📂 <b>Выбери проект:</b>${note}`, { inline_keyboard: rows });
}

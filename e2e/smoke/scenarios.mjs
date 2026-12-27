// Smoke scenarios. Each entry runs once per [viewport, theme] pair of its `matrix`, every
// time in a fresh browser context with a fresh fixture state (see fixtures.mjs).
//
// A scenario gets `t` (CaseRun from run.mjs):
//   t.page, t.state (fixture data), t.journal (mutations / unknown endpoints),
//   t.isMobile, t.theme ('light' | 'dark'),
//   t.goto(path, { ready })  — hard step: navigation + a locator that must become visible,
//   t.step(name, fn)         — hard check (failure stops the scenario),
//   t.check(name, fn)        — soft check (failure is recorded, the scenario goes on);
//                              resolves to true/false so dependent checks can be skipped,
//   t.skip(name, reason)     — a dependent check that was not run,
//   t.expected(name, reason) — a check waiting for the app (shown, does not fail the run),
//   t.pageChecks(label)      — no error screen, no horizontal overflow, phone bottom nav,
//   t.boxFitsCheck(label, selector) — a dialog/sheet fits the screen horizontally,
//   t.visible / t.hidden / t.waitFor / t.assert / t.waitForMutation — helpers.

import { languageScenarios } from './language.mjs';
import { BOARD_PROJECT_ID, COLLEAGUES, INBOX_ID, ME, SMOKE_PNG_BASE64, WORKSPACE_ID, firstLine, moscowDate } from './fixtures.mjs';
import { workspaceIsolationScenarios } from './workspace-isolation.mjs';
import { telegramConnectScenarios } from './telegram-connect.mjs';
import { taskCreationDefaultsScenarios } from './task-creation-defaults.mjs';
import { quickTaskSettingsScenarios } from './quick-task-settings.mjs';
import { liveChatScenarios, liveRolesScenarios } from './live-chat.mjs';
import { adminMailingScenarios } from './admin-mailing.mjs';
import { seoScenarios } from './admin-seo.mjs';
import { adminUsersScenarios } from './admin-users.mjs';

// Left-edge swipe (iOS «back»): starts inside the 22px edge zone of useEdgeSwipe.
async function touchEdgeSwipe(t, distance = 120) {
  const y = (t.page.viewportSize()?.height ?? 640) / 2;
  const cdp = await t.page.context().newCDPSession(t.page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 8, y }] });
    for (let step = 1; step <= 12; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8 + (distance * step) / 12, y }] });
      await t.page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// Phone folds task properties after the first three rows (TaskProperties.tsx).
async function expandTaskProperties(t, properties) {
  const toggle = properties.getByRole('button', { name: /^Все свойства/ });
  if (!(await toggle.isVisible())) return;
  await toggle.tap();
  await t.visible(properties.getByRole('button', { name: 'Свернуть свойства', exact: true }), 'свойства развёрнуты');
}

export const VIEWPORTS = {
  desktop: { label: 'десктоп 1440×900', viewport: { width: 1440, height: 900 } },
  phone: {
    label: 'телефон 390×844',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  narrow: {
    label: 'узкий телефон 320×640',
    viewport: { width: 320, height: 640 },
    isMobile: true,
    hasTouch: true,
  },
};

export const THEMES = {
  light: { label: 'светлая тема', colorScheme: 'light', storedTheme: 'system' },
  dark: { label: 'тёмная тема', colorScheme: 'dark', storedTheme: 'system' },
};

// The mobile «Входящие» section switch (buttons [data-pf-inbox-section-switch]) is part of the
// app: a missing switch is a failure. Set to false to report its checks as «ожидает
// доработки» instead (e.g. while running the smoke against an older build).
const INBOX_SECTION_SWITCH_REQUIRED = true;

// ---------------------------------------------------------------- helpers ----

const NOW = 'section[aria-label="В работе"]';
const QUEUE = 'section[aria-label="Очередь"]';
const card = (id) => `[data-pf-task-id="${id}"]`;

// Tasks of the «Очередь» of my inbox: mine (projects + personal), without the two shelves
// and without finished ones — «Входящие» hide done tasks by default (lib/inboxDonePreference).
const myQueueTasks = (state) =>
  state.tasks.filter(
    (task) =>
      task.assignee.userId === ME.id &&
      task.status !== 'manual' &&
      task.status !== 'pending_approval' &&
      task.status !== 'done',
  );
const approvalTasks = (state) => state.tasks.filter((task) => task.status === 'pending_approval');
const manualTasks = (state) =>
  state.tasks.filter((task) => task.status === 'manual' && task.assignee.userId === ME.id);
const queueColumnLabels = (state) => {
  const labels = new Set();
  for (const task of myQueueTasks(state)) {
    const project = state.projects.find((p) => p.id === task.projectId);
    labels.add(project?.isInbox ? 'Личные' : project?.name);
  }
  return [...labels];
};
const taskTitle = (state, id) => firstLine(state.tasks.find((task) => task.id === id));

// Ids of task cards rendered (with a non-empty box) inside `scope`.
function renderedCardIds(page, scope) {
  return page.locator(`${scope} [data-pf-task-id]`).evaluateAll((els) => [
    ...new Set(
      els
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .map((el) => el.getAttribute('data-pf-task-id')),
    ),
  ]);
}

async function expectCards(t, scope, expectedIds, what) {
  const expected = [...expectedIds].sort();
  await t.waitFor(async () => {
    const actual = (await renderedCardIds(t.page, scope)).sort();
    const ok = actual.length === expected.length && actual.every((id, i) => id === expected[i]);
    return ok || { ok: false, detail: `видно: ${actual.join(', ') || 'ничего'}; ждали: ${expected.join(', ')}` };
  }, `${what}: не тот набор карточек`);
}

async function expectGone(t, selector, what) {
  await t.waitFor(async () => (await t.page.locator(selector).count()) === 0, what);
}

async function checkDarkTheme(t) {
  if (t.theme !== 'dark') return;
  await t.check('тёмная тема применилась (html.dark)', async () => {
    const dark = await t.page.evaluate(() => document.documentElement.classList.contains('dark'));
    t.assert(dark, 'у <html> нет класса dark');
  });
}

// The project title is an input (EditableProjectTitle), not a heading.
async function checkProjectTitle(t, name) {
  await t.check(`название проекта «${name}»`, async () => {
    const title = t.page.getByRole('textbox', { name: 'Название проекта' });
    await t.visible(title, 'поле «Название проекта»');
    await t.waitFor(async () => (await title.first().inputValue()) === name, `в заголовке не «${name}»`);
  });
}

// Touch gestures through CDP: Playwright has tap() but no swipe or long press. The pauses
// between moves are part of the gesture (the app reads speed and hold time), not waits for
// a condition. Aim at the title row: touches on the phone row of quick actions do not start
// a gesture.
async function touchPoint(locator) {
  const box = await locator.first().boundingBox();
  if (!box) throw new Error('карточка вне экрана');
  return { x: box.x + Math.min(40, box.width / 2), y: box.y + Math.min(20, box.height / 2) };
}

async function touchSwipeRight(t, locator, distance = 150) {
  await locator.first().scrollIntoViewIfNeeded();
  const { x, y } = await touchPoint(locator);
  const cdp = await t.page.context().newCDPSession(t.page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 15; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (distance * step) / 15, y }] });
      await t.page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// Swipe left starts near the card's right edge so the finger stays on screen.
async function touchSwipeLeft(t, locator, distance = 150) {
  await locator.first().scrollIntoViewIfNeeded();
  const box = await locator.first().boundingBox();
  if (!box) throw new Error('карточка вне экрана');
  const x = box.x + box.width - 24;
  const y = box.y + Math.min(20, box.height / 2);
  const cdp = await t.page.context().newCDPSession(t.page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let step = 1; step <= 15; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - (distance * step) / 15, y }] });
      await t.page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

// Long press (longer than the TouchSensor delay of 220ms), then a drag onto `target`, which
// appears only once the drag has started (the dock of drop targets).
async function touchLongDrag(t, locator, target) {
  await locator.first().scrollIntoViewIfNeeded();
  // CDP touch events skip Playwright's actionability checks. A sheet that has just
  // closed can still block pointer events until its exit transition finishes.
  await locator.first().tap({ trial: true });
  const from = await touchPoint(locator);
  const cdp = await t.page.context().newCDPSession(t.page);
  const move = (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await t.page.waitForTimeout(400);
    for (let step = 1; step <= 6; step += 1) {
      await move(from.x, from.y + step * 4);
      await t.page.waitForTimeout(30);
    }
    await t.visible(target, 'цель броска в доке');
    const box = await target.first().boundingBox();
    if (!box) throw new Error('цель броска вне экрана');
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const start = { x: from.x, y: from.y + 24 };
    for (let step = 1; step <= 12; step += 1) {
      await move(start.x + ((to.x - start.x) * step) / 12, start.y + ((to.y - start.y) * step) / 12);
      await t.page.waitForTimeout(30);
    }
    await t.page.waitForTimeout(150);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // dnd-kit keeps its click guard for 50ms after release. A new human tap happens
    // after that guard; fast CI must not send the next gesture into it.
    await t.page.waitForTimeout(100);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function showSection(t, value) {
  const button = t.page.locator(`[data-pf-inbox-section-switch="${value}"]`).first();
  await button.tap();
  await t.waitFor(async () => (await button.getAttribute('aria-pressed')) === 'true', `раздел ${value} не выбран`);
}

// Opens a task card (click on desktop, tap on phones) and checks the task window. Aims at
// the title text: the middle of a phone card is its row of quick actions («выполнено»…).
async function openAndCloseTask(t, cardLocator, title) {
  const dialog = t.page.getByRole('dialog');
  const opened = await t.check(`${t.isMobile ? 'тап' : 'клик'} по карточке «${title}» открывает окно задачи`, async () => {
    await t.visible(cardLocator, `карточка «${title}»`);
    const target = cardLocator.first().getByText(title, { exact: true }).first();
    await target.scrollIntoViewIfNeeded();
    if (t.isMobile) await target.tap();
    else await target.click();
    await t.visible(dialog.getByText(title, { exact: false }), `окно задачи с заголовком «${title}»`);
  });
  if (!opened) {
    t.skip('Escape закрывает окно задачи', 'окно не открылось');
    return;
  }
  if (t.isMobile) await t.boxFitsCheck('окно задачи', '[role="dialog"]');
  await t.check('Escape закрывает окно задачи', async () => {
    await t.page.keyboard.press('Escape');
    await t.hidden(dialog, 'окно задачи после Escape');
  });
}

// ------------------------------------------------------------- scenarios ----

export const scenarios = [
  ...liveChatScenarios,
  ...liveRolesScenarios,
  ...adminMailingScenarios,
  ...seoScenarios,
  ...adminUsersScenarios,
  ...telegramConnectScenarios,
  ...taskCreationDefaultsScenarios,
  ...quickTaskSettingsScenarios,
  ...workspaceIsolationScenarios,
  ...languageScenarios,
  {
    id: 'loading-skeleton',
    title: 'Загрузка «Входящих» и доски: один скелетон на местах итоговой страницы',
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page } = t;
      // Every frame until the first task card: which skeleton is shown, and where the first
      // board column (skeleton or real) and the first sidebar project row are.
      await page.addInitScript(() => {
        const at = (e) => {
          const r = e.getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.top)];
        };
        window.__pfMeasure = () => {
          const panel = [...document.querySelectorAll('[data-pf-main] .bg-panel, .pf-loading-shell .bg-panel')]
            .find((e) => !e.closest('aside') && e.getBoundingClientRect().width > 200 && e.getBoundingClientRect().height > 40);
          const side = document.querySelector('aside [data-pf-loading] .pf-skeleton.size-5, aside nav a .size-5');
          return {
            panel: panel ? at(panel) : null,
            side: side && side.getBoundingClientRect().width > 0 ? at(side) : null,
            boot: Boolean(panel?.closest('#pf-boot')),
            page: panel?.closest('[data-pf-page-skeleton]')?.getAttribute('data-pf-page-skeleton') ?? null,
            shell: Boolean(document.querySelector('[data-pf-shell-skeleton], [data-pf-main]')),
          };
        };
        const frames = [];
        window.__pfSkeletonFrames = frames;
        const sample = () => {
          if (document.querySelector('[data-pf-task-id]')) return;
          const frame = window.__pfMeasure();
          if (frame.panel) frames.push(frame);
          requestAnimationFrame(sample);
        };
        new MutationObserver(sample).observe(document, { childList: true, subtree: true });
        requestAnimationFrame(sample);
      });
      // Slow answers keep every loading stage on screen: sign-in check, workspace, data.
      const delays = { 'ws-team:/auth/me': 300, 'ws-team:/workspaces': 300, 'ws-team:/assignees/overview': 500, 'ws-team:/projects/p-site': 400 };
      // The first visit remembers the sizes of data-dependent rows; the second one is measured.
      const load = async (path, name) => {
        t.state.delays = {};
        await t.goto(path, { ready: () => page.locator('[data-pf-task-id]'), readyName: `${name}: первый визит` });
        await page.waitForTimeout(300);
        t.state.delays = delays;
        await t.goto(path, { ready: () => page.locator('[data-pf-task-id]'), readyName: `${name}: повторный визит с задержками` });
        await page.waitForTimeout(300);
        return { frames: await page.evaluate(() => window.__pfSkeletonFrames), final: await page.evaluate(() => window.__pfMeasure()) };
      };
      const near = (a, b) => a && b && Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1;
      const stable = (frames, final, key, what) => {
        const moved = frames.find((f) => !near(f[key], final[key]));
        t.assert(!moved, `${what}: в скелетоне ${JSON.stringify(moved?.[key])}, на странице ${JSON.stringify(final[key])}`);
      };

      const inbox = await load('/', '«Входящие»');
      await t.check('первый кадр — готовый скелетон «Входящих» из index.html', async () => {
        t.assert(inbox.frames.length > 0, 'скелетон не появлялся');
        t.assert(inbox.frames[0].boot && inbox.frames[0].page === 'inbox', `первый скелетон: ${JSON.stringify(inbox.frames[0])}`);
      });
      await t.check('скелетон всё время внутри оболочки (сайдбар или шапка с нижней навигацией)', async () => {
        const bare = inbox.frames.find((f) => !f.shell);
        t.assert(!bare, `кадр без оболочки: ${JSON.stringify(bare)}`);
      });
      await t.check('«Входящие»: колонка скелетона на месте колонки страницы', async () => {
        stable(inbox.frames, inbox.final, 'panel', 'первая колонка');
      });
      if (!t.isMobile) {
        await t.check('сайдбар: строки проектов скелетона на местах настоящих', async () => {
          stable(inbox.frames.filter((f) => f.side), inbox.final, 'side', 'первая строка проекта');
        });
      }
      const board = await load(`/projects/${BOARD_PROJECT_ID}`, 'доска проекта');
      await t.check('доска: скелетон колонок на месте доски, плашки и описание не сдвигают её', async () => {
        t.assert(board.frames.length > 0, 'скелетон доски не появлялся');
        stable(board.frames, board.final, 'panel', 'доска');
      });
    },
  },

  {
    id: 'auth',
    title: 'Вход, регистрация, сброс пароля',
    auth: false,
    matrix: [
      ['desktop', 'light'],
      ['desktop', 'dark'],
      ['phone', 'light'],
      ['phone', 'dark'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      await t.goto('/', {
        ready: () => page.getByRole('heading', { name: 'Вход', level: 1 }),
        readyName: 'без входа открывается форма входа',
      });
      await t.check('без входа «/» уводит на /login', async () => {
        t.assert(new URL(page.url()).pathname === '/login', `адрес: ${page.url()}`);
      });
      await checkDarkTheme(t);
      await t.check('/login: поля Email и Пароль, кнопка «Войти»', async () => {
        await t.visible(page.getByLabel('Email', { exact: true }), 'поле Email');
        await t.visible(page.getByLabel('Пароль', { exact: true }), 'поле Пароль');
        await t.visible(page.getByRole('button', { name: 'Войти', exact: true }), 'кнопка «Войти»');
      });
      await t.pageChecks('/login');

      await t.step('/login → «Зарегистрироваться» открывает /register', async () => {
        await page.getByRole('link', { name: 'Зарегистрироваться' }).click();
        await t.visible(page.getByRole('heading', { name: 'Регистрация', level: 1 }), 'заголовок «Регистрация»');
      });
      await t.check('/register: поля Имя, Email, Пароль и кнопка «Создать аккаунт»', async () => {
        await t.visible(page.getByLabel('Имя', { exact: true }), 'поле Имя');
        await t.visible(page.getByLabel('Email', { exact: true }), 'поле Email');
        await t.visible(page.getByLabel('Пароль', { exact: true }), 'поле Пароль');
        await t.visible(page.getByRole('button', { name: 'Создать аккаунт' }), 'кнопка «Создать аккаунт»');
      });
      await t.pageChecks('/register');

      await t.goto('/forgot-password', {
        ready: () => page.getByRole('heading', { name: 'Сброс пароля', level: 1 }),
        readyName: 'форма сброса пароля',
      });
      await t.check('/forgot-password: поле Email и кнопка «Отправить ссылку»', async () => {
        await t.visible(page.getByLabel('Email', { exact: true }), 'поле Email');
        await t.visible(page.getByRole('button', { name: 'Отправить ссылку' }), 'кнопка «Отправить ссылку»');
      });
      await t.pageChecks('/forgot-password');
    },
  },

  {
    id: 'inbox',
    title: 'Входящие: «Сейчас» и «Очередь»',
    matrix: [
      ['desktop', 'light'],
      ['desktop', 'dark'],
    ],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', { ready: () => page.locator(QUEUE), readyName: 'доска «Входящих» загрузилась' });
      await checkDarkTheme(t);
      await t.check('заголовок «Задачи пространства»', () =>
        t.visible(page.getByRole('heading', { name: 'Задачи пространства', level: 1 }), 'h1 «Задачи пространства»'),
      );
      await t.check('«Сейчас»: полки «На утверждении» и «В работе» с карточками', async () => {
        const now = page.locator(NOW);
        await t.visible(now, 'колонка «Сейчас»');
        await t.visible(now.getByText('На утверждении', { exact: true }), 'полка «На утверждении»');
        await t.visible(now.getByText('В работе', { exact: true }), 'полка «В работе»');
        await expectCards(t, NOW, [...approvalTasks(state), ...manualTasks(state)].map((x) => x.id), '«Сейчас»');
      });
      await t.check('«Очередь»: колонки проектов и все мои задачи', async () => {
        const queue = page.locator(QUEUE);
        for (const label of queueColumnLabels(state)) {
          await t.visible(queue.getByText(label, { exact: true }), `колонка «${label}»`);
        }
        await expectCards(t, QUEUE, myQueueTasks(state).map((x) => x.id), '«Очередь»');
      });
      await t.check('вкладка «Все» показывает и мои задачи, и задачи коллег', async () => {
        await page.getByRole('group', { name: 'Чьи задачи', exact: true }).getByRole('button', { name: /^Все/ }).click();
        for (const id of ['t-home', 't-prices']) {
          await t.waitFor(async () => (await page.locator(`${QUEUE} ${card(id)}`).count()) > 0, `на «Все» нет карточки ${id}`);
        }
        await page.getByRole('group', { name: 'Чьи задачи', exact: true }).getByRole('button', { name: /^Мои/ }).click();
      });
      await t.check('нижняя полоса прокрутки доводит ряд колонок до последней', async () => {
        const bar = page.locator('[data-pf-sticky-hscroll]');
        await t.visible(bar, 'полоса прокрутки под колонками');
        await bar.evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
        });
        const rowEnd = () =>
          page.locator(QUEUE).evaluate((queue) => {
            const row = [...queue.querySelectorAll('*')].find(
              (el) => getComputedStyle(el).overflowX === 'auto' && el.scrollWidth > el.clientWidth + 1,
            );
            return row ? row.scrollWidth - row.clientWidth - row.scrollLeft : null;
          });
        await t.waitFor(async () => {
          const left = await rowEnd();
          return left !== null && left <= 2;
        }, 'полоса упёрлась в край, а ряд колонок не долистан до конца');
      });
      await t.pageChecks('Входящие');
    },
  },

  {
    id: 'inbox-reply',
    title: 'Входящие: «Ответить» — вопросы мне в чужих задачах',
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      // Вера спросила меня в своей задаче — её нет в моих лентах «Мои».
      state.awaitingReply = [{ taskId: 't-prices', authorUserId: 'u-vera', excerpt: 'Какие цены ставить на услуги?' }];
      // На телефоне сначала открыт раздел «Сейчас», очереди на экране ещё нет.
      await t.goto('/', {
        ready: () => page.locator(t.isMobile ? '[data-pf-inbox-section-switch]' : QUEUE),
        readyName: 'доска «Входящих» загрузилась',
      });
      const filter = page.getByRole('button', { name: 'Требуют моего ответа: 1', exact: true });
      const todayChip = page.getByRole('group', { name: 'Срок' }).getByRole('button', { name: /^Сегодня/ });
      await t.visible(filter, 'кнопка @ справа от сроков');
      await t.check('выбран срок «Сегодня», вопрос в просроченной задаче им скрыт', async () => {
        if (t.isMobile) await todayChip.tap();
        else await todayChip.click();
        await t.waitFor(async () => (await todayChip.getAttribute('aria-pressed')) === 'true', '«Сегодня» не выбран');
      });
      await t.check('фильтр «Требуют ответа» показывает число вопросов и сбрасывает срок', async () => {
        await filter.click();
        await t.waitFor(async () => (await filter.getAttribute('aria-pressed')) === 'true', 'фильтр не нажат');
        await t.waitFor(async () => (await todayChip.getAttribute('aria-pressed')) === 'false', '«Сегодня» остался выбран вместе с «Ответить»');
        await expectCards(t, QUEUE, ['t-prices'], 'очередь с чипом «Ответить»');
        await t.visible(page.locator(`${QUEUE} [data-pf-awaiting-reply]`).filter({ visible: true }).first(), 'бейдж «Ответить» на карточке');
      });
      await t.pageChecks('Входящие с фильтром «Ответить»');
    },
  },

  {
    id: 'inbox-filters',
    title: 'Входящие: поиск, «/», Escape, срок, сброс',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page, state } = t;
      state.comments = { 't-pay': [{ attachments: [{ id: 'a-payment' }] }] };
      await t.goto('/', { ready: () => page.locator(QUEUE), readyName: 'доска «Входящих» загрузилась' });
      const all = myQueueTasks(state).map((x) => x.id);
      const search = page.getByRole('searchbox', { name: 'Поиск по проектам и задачам' });

      await t.check('«/» ставит курсор в поиск', async () => {
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        await page.keyboard.press('/');
        await t.waitFor(() => search.evaluate((el) => el === document.activeElement), 'фокус не в поле поиска');
        t.assert((await search.inputValue()) === '', 'в поле напечатался «/»');
      });
      await t.check('поиск «оплату» оставляет одну задачу, счётчик «1 из N»', async () => {
        await page.keyboard.type('оплату');
        await expectCards(t, QUEUE, ['t-pay'], 'очередь после поиска');
        await t.waitFor(
          async () => (await page.locator(QUEUE).innerText()).includes(`1 из ${all.length}`),
          `у очереди нет счётчика «1 из ${all.length}»`,
        );
      });
      await t.check('Escape очищает поиск', async () => {
        await search.press('Escape');
        t.assert((await search.inputValue()) === '', 'поле не очистилось');
        await expectCards(t, QUEUE, all, 'очередь после Escape');
      });

      const chip = page.getByRole('group', { name: 'Срок' }).getByRole('button', { name: /^Просрочено/ });
      await t.check('все три невыбранных срока одного цвета', async () => {
        const styles = await page.getByRole('group', { name: 'Срок' }).getByRole('button').evaluateAll((els) =>
          els.map((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color].join(' ')),
        );
        t.assert(styles.length === 3 && new Set(styles).size === 1, 'стили чипов различаются');
      });
      await t.check('чип «Просрочено» оставляет только просроченные', async () => {
        await chip.click();
        await t.waitFor(async () => (await chip.getAttribute('aria-pressed')) === 'true', 'чип не нажат');
        await t.visible(chip.locator('svg'), 'крестик на выбранном сроке');
        const overdue = myQueueTasks(state).filter((x) => x.deadline && x.deadline < state.today);
        t.assert(overdue.length > 0, 'в фикстуре нет просроченных задач');
        await expectCards(t, QUEUE, overdue.map((x) => x.id), 'очередь с чипом «Просрочено»');
      });
      await t.check('«Сбросить фильтры» возвращает все задачи', async () => {
        await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
        await expectCards(t, QUEUE, all, 'очередь после сброса');
        t.assert((await chip.getAttribute('aria-pressed')) === 'false', 'чип остался нажатым');
      });
      await t.check('фильтр «С файлами» учитывает вложения обсуждения', async () => {
        const filters = page.getByRole('button', { name: 'Фильтры', exact: true });
        await filters.click();
        await page.getByRole('checkbox', { name: 'С файлами', exact: true }).check();
        await page.keyboard.press('Escape');
        await expectCards(t, QUEUE, ['t-pay'], 'задачи с файлами');
      });
      await t.pageChecks('Входящие с фильтрами');
    },
  },

  {
    id: 'inbox-approval-return',
    title: 'Возврат с утверждения из списка и из обсуждения',
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      const at = new Date().toISOString();
      state.comments = { 't-doctors': [{
        id: 'c-review', taskId: 't-doctors', ownerUserId: 'u-boris', body: 'Карточки готовы к проверке.',
        actorKind: 'user', agentName: null, notifyMode: 'all', replyToCommentId: null, quotedText: null,
        createdAt: at, updatedAt: at, attachments: [], acknowledgements: [],
      }] };
      const task = state.tasks.find((item) => item.id === 't-doctors');
      const otherTask = state.tasks.find((item) => item.id === 't-brands');
      task.statusBeforeDone = 'backlog';
      otherTask.statusBeforeDone = 'backlog';
      const approvalCard = page.locator(`${NOW} ${card(task.id)}`);
      await t.goto('/', { ready: () => approvalCard });
      await t.check('диалог показывает переписку и сохраняет сообщение о возврате как ответ', async () => {
        await approvalCard.getByRole('button', { name: 'Вернуть', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Вернуть в работу' });
        await t.visible(dialog.getByText('Карточки готовы к проверке.', { exact: true }), 'последний комментарий');
        await dialog.getByRole('textbox', { name: 'Сообщение о возврате' }).fill('Добавьте фотографии.');
        await dialog.getByRole('button', { name: 'Вернуть в работу', exact: true }).click();
        await t.waitForMutation(
          (m) => m.path.endsWith('/t-doctors/approval/reject') && m.body?.replyToCommentId === 'c-review',
          'возврат не ссылается на комментарий',
        );
        await expectGone(t, `${NOW} ${card(task.id)}`, 'задача осталась на утверждении');
        t.assert(task.status === 'backlog', 'задача не вернулась в черновики');
      });
      const composer = page.locator('[data-pf-comment-composer]:visible');
      await t.goto(`/projects/${otherTask.projectId}/tasks/${otherTask.id}`, { ready: () => composer });
      const toggle = composer.getByRole('checkbox', { name: 'Вернуть исполнителю' });
      const editor = composer.locator('[contenteditable="true"]');
      const send = composer.getByRole('button', { name: /^Отправить/ }).first();
      await t.check('галочка включена по умолчанию, снятая галочка сохраняет утверждение', async () => {
        t.assert(await toggle.isChecked(), 'галочка выключена по умолчанию');
        await toggle.uncheck();
        await editor.fill('Проверяю фильтр.');
        await send.click();
        await t.waitForMutation(
          (m) => m.path.endsWith('/t-brands/comments') && m.body?.body?.includes('Проверяю фильтр.'),
          'обычный комментарий не отправлен',
        );
        t.assert(otherTask.status === 'pending_approval', 'статус изменился без галочки');
      });
      await t.check('галочка отправляет сообщение с вложением и возвращает в прежнюю колонку', async () => {
        await toggle.check();
        await editor.fill('Проверьте пустой результат.');
        await composer.locator('input[type="file"]').setInputFiles({
          name: 'screenshot.png', mimeType: 'image/png', buffer: Buffer.from(SMOKE_PNG_BASE64, 'base64'),
        });
        await send.click();
        await t.waitForMutation(
          (m) => m.path.endsWith('/t-brands/approval/reject') && m.body?.comment?.includes('Проверьте пустой результат.'),
          'комментарий не отправлен через возврат',
        );
        await t.waitForMutation((m) => /\/t-brands\/comments\/[^/]+\/attachments$/.test(m.path), 'файл не добавлен к комментарию');
        await t.waitFor(async () => await toggle.count() === 0, 'окно всё ещё показывает статус утверждения');
        t.assert(otherTask.status === 'backlog', 'задача не вернулась в черновики');
        t.assert(state.comments[otherTask.id].length === 2, 'число комментариев отличается от числа отправок');
      });
      await t.pageChecks('задача после возврата');
    },
  },

  {
    id: 'inbox-actions',
    title: 'Входящие: «Взять в работу» и «Принять»',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', { ready: () => page.locator(QUEUE), readyName: 'доска «Входящих» загрузилась' });

      await t.check('«Взять в работу»: POST move → manual, карточка в «В работе»', async () => {
        const queueCard = page.locator(`${QUEUE} ${card('t-pay')}`);
        await t.visible(queueCard, `карточка «${taskTitle(state, 't-pay')}» в очереди`);
        await queueCard.hover();
        await queueCard.locator('button[aria-label="Взять в работу"]:visible').click();
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-shop/tasks/t-pay/move' && m.body?.targetStatus === 'manual',
          'нет POST /api/projects/p-shop/tasks/t-pay/move с targetStatus "manual"',
        );
        const nowCard = page.locator(`${NOW} ${card('t-pay')}`);
        await t.visible(nowCard, 'карточка в «Сейчас»');
        await t.waitFor(
          async () => (await nowCard.locator('button[aria-label="Вернуть в очередь"]').count()) > 0,
          'у карточки нет действия «Вернуть в очередь» — она не на полке «В работе»',
        );
        await expectGone(t, `${QUEUE} ${card('t-pay')}`, 'карточка осталась в очереди');
      });

      await t.check('«Принять» на полке «На утверждении»: POST move → done, карточка уходит', async () => {
        const approvalCard = page.locator(`${NOW} ${card('t-doctors')}`);
        await t.visible(approvalCard, `карточка «${taskTitle(state, 't-doctors')}» на утверждении`);
        await approvalCard.getByRole('button', { name: 'Принять' }).click();
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-site/tasks/t-doctors/move' && m.body?.targetStatus === 'done',
          'нет POST /api/projects/p-site/tasks/t-doctors/move с targetStatus "done"',
        );
        await expectGone(t, `${NOW} ${card('t-doctors')}`, 'карточка осталась на полке «На утверждении»');
      });

      await t.check('«Передать воркеру»: только в колонке проекта, POST move → todo', async () => {
        const handoff = 'button[aria-label="Передать воркеру"]';
        const manualCard = page.locator(`${NOW} ${card('t-form')}`);
        await t.visible(manualCard, `карточка «${taskTitle(state, 't-form')}» в «В работе»`);
        await manualCard.hover();
        t.assert((await manualCard.locator(handoff).count()) === 0, '«Передать воркеру» на полке «В работе»');
        t.assert(
          (await page.locator(`${QUEUE} ${card('t-domain')} ${handoff}`).count()) === 0,
          '«Передать воркеру» у личной задачи',
        );
        const queueCard = page.locator(`${QUEUE} ${card('t-home')}`);
        await t.visible(queueCard, `карточка «${taskTitle(state, 't-home')}» в очереди`);
        await queueCard.hover();
        await queueCard.locator(`${handoff}:visible`).click();
        // Передача спрашивает режим запуска: выбранный сохраняется ДО постановки в очередь.
        await page.locator('[role="menuitem"][data-run-mode="full"]').click();
        await t.waitForMutation(
          (m) => m.method === 'PATCH' && m.path === '/projects/p-site/tasks/t-home' && m.body?.runMode === 'full',
          'нет PATCH /api/projects/p-site/tasks/t-home с runMode "full"',
        );
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-site/tasks/t-home/move' && m.body?.targetStatus === 'todo',
          'нет POST /api/projects/p-site/tasks/t-home/move с targetStatus "todo"',
        );
      });
    },
  },

  {
    id: 'inbox-approval-queue',
    title: 'Полка «На утверждении»: личная задача сотрудника, которую руководитель не ставил',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page, state } = t;
      // Инцидент 14.10.2026: задачу во «Входящие» сотрудника поставил не руководитель, сотрудник
      // её сдал — у руководителя полка была пустой: ни «Мне», ни «Другим», ни личные коллег её
      // не отдают. Теперь её приносит очередь приёмки (/assignees/approvals).
      const boris = COLLEAGUES.find((c) => c.id === 'u-boris');
      const ref = { userId: boris.id, displayName: boris.displayName, avatarUrl: null };
      const inbox = state.projects.find((p) => p.id === INBOX_ID);
      state.projects.push({ ...inbox, id: 'p-inbox-boris', ownerId: boris.id });
      const template = state.tasks.find((x) => x.id === 't-vera-report');
      state.tasks.push({
        ...template,
        id: 't-boris-personal',
        projectId: 'p-inbox-boris',
        description: 'Добавить поля КБЖУ в каталог',
        status: 'pending_approval',
        assignee: ref,
        creator: ref,
      });
      await t.goto('/', { ready: () => page.locator(QUEUE), readyName: 'доска «Входящих» загрузилась' });
      await t.check('задача сотрудника на полке и принимается', async () => {
        const approvalCard = page.locator(`${NOW} ${card('t-boris-personal')}`);
        await t.visible(approvalCard, 'личная задача Бориса на полке «На утверждении»');
        await approvalCard.getByRole('button', { name: 'Принять' }).click();
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-inbox-boris/tasks/t-boris-personal/move' && m.body?.targetStatus === 'done',
          'нет POST move → done для личной задачи сотрудника',
        );
        await expectGone(t, `${NOW} ${card('t-boris-personal')}`, 'принятая задача осталась на полке');
      });
      await t.pageChecks('Входящие: очередь приёмки');
    },
  },

  {
    id: 'inbox-approval-summary',
    title: 'Полка «На утверждении»: сводка ИИ на карточке и «Принять все»',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', { ready: () => page.locator(QUEUE), readyName: 'доска «Входящих» загрузилась' });
      await t.check('сводка ИИ на карточке задачи на утверждении', async () => {
        const summary = page.locator(`${NOW} ${card('t-doctors')} [data-pf-approval-summary="ready"]`);
        await t.visible(summary, 'сводка на карточке «Сверстать страницу врачей»');
        const text = await summary.innerText();
        t.assert(text.includes(`Сделано по задаче «${taskTitle(state, 't-doctors')}»`), `неожиданный текст сводки: ${text}`);
      });
      const dialog = page.getByRole('dialog', { name: 'Принять все задачи на утверждении' });
      await t.check('«Принять все» открывает окно со всеми задачами полки', async () => {
        await page.locator(NOW).getByRole('button', { name: 'Принять все', exact: true }).click();
        await t.visible(dialog, 'окно «Принять все»');
        for (const task of approvalTasks(state)) {
          await t.visible(dialog.locator(`[data-pf-accept-all-item="${task.id}"]`), `задача «${taskTitle(state, task.id)}» в окне`);
        }
        await t.visible(
          dialog.locator(`[data-pf-accept-all-item="t-brands"] [data-pf-approval-summary="ready"]`),
          'сводка ИИ у задачи в окне',
        );
        await dialog.getByRole('button', { name: 'Отмена' }).click();
        await t.waitFor(async () => (await dialog.count()) === 0, 'окно не закрылось по «Отмена»');
      });
      await t.check('«Принять все (N)» принимает задачи по одной и закрывает окно', async () => {
        const ids = approvalTasks(state).map((task) => ({ id: task.id, projectId: task.projectId }));
        await page.locator(NOW).getByRole('button', { name: 'Принять все', exact: true }).click();
        await dialog.getByRole('button', { name: `Принять все (${ids.length})` }).click();
        for (const { id, projectId } of ids) {
          await t.waitForMutation(
            (m) => m.method === 'POST' && m.path === `/projects/${projectId}/tasks/${id}/move` && m.body?.targetStatus === 'done',
            `нет POST move → done для ${id}`,
          );
        }
        await t.waitFor(async () => (await dialog.count()) === 0, 'окно не закрылось после приёмки');
        for (const { id } of ids) await expectGone(t, `${NOW} ${card(id)}`, `принятая задача ${id} осталась на полке`);
      });
      await t.pageChecks('Входящие: сводка и «Принять все»');
    },
  },

  {
    // A team that does not fit the phone: a fade alone did not read as «swipe for more», so
    // the cut edge carries «+N ›» (N — people cut off) that pages the ribbon, and «‹» back.
    id: 'inbox-people-ribbon',
    title: 'Входящие на телефоне: лента людей листается кнопкой «+N»',
    matrix: [
      ['phone', 'light'],
      ['narrow', 'dark'],
    ],
    async run(t) {
      const { page, state } = t;
      const extra = ['Денис Волков', 'Ирина Петрова', 'Максим Дронов', 'Олег Боев', 'Сергей Ким'].map((displayName, i) => ({
        id: `u-extra-${i}`,
        email: `extra${i}@smoke.test`,
        displayName,
        avatarUrl: null,
      }));
      state.membersByWorkspace = { ...(state.membersByWorkspace ?? {}), [WORKSPACE_ID]: [...COLLEAGUES, ...extra] };
      await t.goto('/', {
        ready: () => page.locator('[data-pf-task-id]:visible'),
        readyName: 'карточки «Входящих» видны',
      });
      await t.pageChecks('Входящие с большой командой');
      await t.check('над аватаром видна общая нагрузка участника', async () => {
        const vera = page.getByRole('button', { name: 'Вера Лебедева', exact: true });
        const total = state.tasks.filter((task) =>
          task.assignee.userId === 'u-vera' && task.status !== 'done' && task.status !== 'pending_approval',
        ).length;
        t.assert(total > 0, 'в фикстуре нет задач Веры');
        const badge = vera.locator('[data-pf-who-load]');
        await t.visible(badge, 'счётчик задач Веры');
        t.assert(Number(await badge.textContent()) === total, 'счётчик отличается от общей нагрузки');
      });
      const forward = page.getByRole('button', { name: /листать вперёд/ });
      const back = page.getByRole('button', { name: 'Листать назад' });
      // People whose chip reaches under the «+N ›» button or past the ribbon's edge.
      const cutOff = () =>
        page.evaluate(() => {
          const button = [...document.querySelectorAll('button')].find((b) => /листать вперёд/.test(b.getAttribute('aria-label') ?? ''));
          if (!button) return { hidden: 0, label: null };
          const edge = button.getBoundingClientRect().left;
          const people = [...document.querySelectorAll('[role="group"][aria-label="Люди"] > *')];
          return { hidden: people.filter((el) => el.getBoundingClientRect().right > edge + 1).length, label: button.textContent.trim() };
        });
      await t.step('у обрезанного края — «+N ›», N = сколько людей не видно', async () => {
        await t.visible(forward, 'кнопка «+N ›» у края ленты людей');
        await t.waitFor(async () => {
          const { hidden, label } = await cutOff();
          return { ok: hidden > 0 && label === `+${hidden}`, hidden, label };
        }, 'число на кнопке не совпадает с числом обрезанных людей');
        t.assert((await back.count()) === 0, 'у начала ленты не должно быть «‹»');
      });
      // On a phone the ribbon is swiped back; «‹» appears only in mouse layouts (from 768px):
      // on 320–393px it left no room for a whole person between the two buttons.
      await t.step('«+N ›» листает ленту до последнего человека; назад — свайпом, без «‹»', async () => {
        for (let i = 0; i < 12 && (await forward.count()) > 0; i += 1) {
          await forward.first().click();
          await page.waitForTimeout(150);
        }
        t.assert((await forward.count()) === 0, 'после листания до конца кнопка «+N ›» осталась');
        t.assert(!(await back.first().isVisible().catch(() => false)), 'на телефоне видна кнопка «‹»');
        const last = await page.evaluate(() => {
          const people = [...document.querySelectorAll('[role="group"][aria-label="Люди"] > *')];
          const box = people.at(-1).getBoundingClientRect();
          return { right: Math.round(box.right), viewport: document.documentElement.clientWidth };
        });
        t.assert(last.right <= last.viewport, `последний человек за краем экрана: ${last.right} > ${last.viewport}`);
        await page.evaluate(() => {
          const row = document.querySelector('[role="group"][aria-label="Люди"]');
          row?.parentElement?.scrollTo({ left: 0 });
        });
        await t.visible(forward, 'кнопка «+N ›» снова у края после возврата к началу');
      });
    },
  },
  {
    id: 'inbox-mobile',
    title: 'Входящие на телефоне',
    matrix: [
      ['phone', 'light'],
      ['phone', 'dark'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', {
        ready: () => page.locator('[data-pf-task-id]:visible'),
        readyName: 'карточки «Входящих» видны',
      });
      await checkDarkTheme(t);
      // Phone: no title row — the app header names the workspace, the bottom nav the section;
      // the h1 stays for screen readers, «Фильтры» sit next to the section switch.
      await t.check('заголовок «Задачи пространства» — только для скринридеров, «Фильтры» у «Сейчас / Очередь»', async () => {
        const heading = page.getByRole('heading', { name: 'Задачи пространства', level: 1 });
        t.assert((await heading.count()) === 1, 'нет h1 «Задачи пространства»');
        t.assert(await heading.evaluate((el) => Boolean(el.closest('.sr-only'))), 'строка заголовка видна на телефоне');
        const filtersNearSwitch = await page.evaluate(() => {
          const row = document.querySelector('[data-pf-inbox-section-switch]')?.closest('[role="group"]')?.parentElement;
          return Boolean(row?.querySelector('button[aria-label="Фильтры"]'));
        });
        t.assert(filtersNearSwitch, 'кнопки «Фильтры» нет рядом с «Сейчас / Очередь»');
      });
      await t.pageChecks('Входящие');
      // The «who» ribbon: «Мои / Все» and the people's avatars sit on one line at one height;
      // each person's name hangs under the avatar (initials alone did not say who is who).
      await t.check('лента «кто»: «Мои / Все» и аватары — в одну строку одной высоты, под аватарами имена', async () => {
        const boxes = await page.evaluate(() => {
          const rect = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), height: Math.round(r.height) }; };
          // Phone: «Мои / Все» are tiles like avatars — compare the square, not the label under it.
          const scope = [...document.querySelectorAll('[role="group"][aria-label="Чьи задачи"] button')]
            .map((el) => el.querySelector('[data-pf-who-tile]') ?? el)
            .map(rect);
          const people = [...document.querySelectorAll('[role="group"][aria-label="Люди"] > *')];
          const avatars = people.map((el) => el.querySelector('[data-pf-who-avatar]')).filter(Boolean).map(rect);
          const names = people.map((el) => {
            const name = el.querySelector('[data-pf-who-name]');
            const r = name?.getBoundingClientRect();
            return name && r && r.height > 0 ? name.textContent.trim() : '';
          });
          return { scope, people: people.length, avatars, names };
        });
        t.assert(boxes.scope.length === 2, `чипов «Мои / Все»: ${boxes.scope.length}`);
        t.assert(boxes.people > 0, 'людей в ленте нет');
        t.assert(boxes.avatars.length === boxes.people, `аватаров ${boxes.avatars.length} из ${boxes.people} людей`);
        const all = [...boxes.scope, ...boxes.avatars];
        const tops = new Set(all.map((b) => b.top));
        t.assert(Math.max(...tops) - Math.min(...tops) <= 1, `чипы и аватары на разной высоте: ${[...tops].join(', ')}`);
        const heights = new Set(all.map((b) => b.height));
        t.assert(heights.size === 1, `чипы и аватары разной высоты: ${[...heights].join(', ')}`);
        t.assert(all[0].height >= 44, `высота чипа ${all[0].height}px меньше 44px`);
        const unnamed = boxes.names.filter((n) => !n).length;
        t.assert(unnamed === 0, `без имени под аватаром: ${unnamed} из ${boxes.names.length}`);
      });
      // Variant A (22.11): «Мои / Все / люди» are folder tabs — the selected one has the colour
      // of the grey folder under the ribbon and stands right on it.
      await t.check('лента «кто» — вкладки-папки: выбранная одного цвета с серой панелью и стоит на ней', async () => {
        const r = await page.evaluate(() => {
          const active = document.querySelector('[role="group"][aria-label="Чьи задачи"] .pf-folder-tab[data-active]');
          const folder = document.querySelector('.pf-folder');
          if (!active || !folder) return null;
          const a = active.getBoundingClientRect();
          const f = folder.getBoundingClientRect();
          return {
            tabBg: getComputedStyle(active).backgroundColor,
            folderBg: getComputedStyle(folder).backgroundColor,
            pageBg: getComputedStyle(document.body).backgroundColor,
            gap: Math.round(f.top - a.bottom),
          };
        });
        t.assert(r, 'нет выбранной вкладки .pf-folder-tab[data-active] или папки .pf-folder');
        t.assert(r.tabBg === r.folderBg, `вкладка ${r.tabBg}, папка ${r.folderBg}`);
        t.assert(r.folderBg !== r.pageBg, `папка не отличается от листа: ${r.folderBg}`);
        t.assert(Math.abs(r.gap) <= 1, `между вкладкой и папкой ${r.gap}px`);
      });

      const nowIds = [...approvalTasks(state), ...manualTasks(state)].map((x) => x.id);
      const queueIds = myQueueTasks(state).map((x) => x.id);
      const switches = page.locator('[data-pf-inbox-section-switch]');
      if (!INBOX_SECTION_SWITCH_REQUIRED && (await switches.count()) === 0) {
        const why = 'в вёрстке ещё нет кнопок [data-pf-inbox-section-switch] — их добавляет мобильная доработка «Входящих»';
        t.expected('переключатель «Сейчас»/«Очередь»: кнопки now и queue, выбрана одна (aria-pressed)', why);
        t.expected('«Сейчас» и «Очередь» показываются по одному', why);
        await t.check('карточки «Сейчас» и «Очередь» видны', async () => {
          await expectCards(t, NOW, nowIds, '«Сейчас»');
          await expectCards(t, QUEUE, queueIds, '«Очередь»');
        });
      } else {
        await t.check('переключатель «Сейчас»/«Очередь»: кнопки now и queue, выбрана одна (aria-pressed)', async () => {
          const found = await switches.evaluateAll((els) =>
            els.map((el) => ({
              value: el.getAttribute('data-pf-inbox-section-switch'),
              pressed: el.getAttribute('aria-pressed'),
            })),
          );
          const values = found.map((x) => x.value);
          t.assert(values.includes('now') && values.includes('queue'), `значения кнопок: ${values.join(', ') || 'нет'}`);
          const pressed = found.filter((x) => x.pressed === 'true').map((x) => x.value);
          t.assert(pressed.length === 1, `aria-pressed="true" у: ${pressed.join(', ') || 'ни одной'}`);
        });
        for (const [value, shown, other, label, ids] of [
          ['now', NOW, QUEUE, 'Сейчас', nowIds],
          ['queue', QUEUE, NOW, 'Очередь', queueIds],
        ]) {
          await t.check(`переключатель → «${label}»: виден только этот раздел, все его карточки`, async () => {
            const button = page.locator(`[data-pf-inbox-section-switch="${value}"]`);
            await button.first().tap();
            await t.waitFor(async () => (await button.first().getAttribute('aria-pressed')) === 'true', 'кнопка не выбрана');
            await t.visible(page.locator(shown), `раздел «${label}»`);
            await t.hidden(page.locator(other), 'второй раздел');
            await expectCards(t, shown, ids, `«${label}»`);
          });
          await t.pageChecks(`Входящие, раздел «${label}»`, { bottomNav: false });
        }
      }

      // Quick actions of a card (delete, take, worker, done): one 40px box and one glyph size
      // for every button in the row — a filled triangle next to a thin check and a bigger trash
      // read as three different icon sets.
      await t.check('кнопки действий карточки — одной коробки 40px и с одним размером иконки', async () => {
        const sizes = await page.evaluate(() => {
          const out = [];
          for (const btn of document.querySelectorAll('[data-pf-task-id] .pf-task-action')) {
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const icon = btn.querySelector('svg')?.getBoundingClientRect();
            out.push({ box: `${Math.round(r.width)}×${Math.round(r.height)}`, icon: icon ? Math.round(icon.width) : 0 });
          }
          return out;
        });
        t.assert(sizes.length >= 3, `видимых кнопок действий на карточках: ${sizes.length}`);
        const boxes = [...new Set(sizes.map((s) => s.box))];
        t.assert(boxes.length === 1 && boxes[0] === '40×40', `размеры кнопок: ${boxes.join(', ')}`);
        const icons = [...new Set(sizes.map((s) => s.icon))];
        t.assert(icons.length === 1, `размеры иконок: ${icons.join(', ')}`);
      });

      await openAndCloseTask(t, page.locator(`${QUEUE} ${card('t-home')}`), taskTitle(state, 't-home'));
    },
  },

  {
    id: 'inbox-gestures',
    title: 'Входящие на телефоне: свайп, перетаскивание, поиск',
    matrix: [['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', {
        ready: () => page.locator('[data-pf-inbox-section-switch]'),
        readyName: 'переключатель разделов «Входящих»',
      });
      await t.step('переключатель → «Очередь»', () => showSection(t, 'queue'));

      const swiped = await t.check('свайп вправо по карточке очереди берёт её в работу (POST move → manual)', async () => {
        const queueCard = page.locator(`${QUEUE} ${card('t-home')}`);
        await t.visible(queueCard, `карточка «${taskTitle(state, 't-home')}» в очереди`);
        await touchSwipeRight(t, queueCard);
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-site/tasks/t-home/move' && m.body?.targetStatus === 'manual',
          'нет POST /api/projects/p-site/tasks/t-home/move с targetStatus "manual"',
        );
        await expectGone(t, `${QUEUE} ${card('t-home')}`, 'карточка осталась в очереди');
      });
      if (swiped) {
        await t.check('взятая задача — в разделе «Сейчас»', async () => {
          await showSection(t, 'now');
          await t.visible(page.locator(`${NOW} ${card('t-home')}`), 'карточка в «Сейчас»');
        });
      } else {
        t.skip('взятая задача — в разделе «Сейчас»', 'свайп не сработал');
      }

      // Swipe left = «Отложить»: pick a new deadline, the card moves, the toast offers undo.
      await t.check('свайп влево по карточке очереди — «Отложить до» → «Завтра» (PATCH deadline)', async () => {
        await showSection(t, 'queue');
        const queueCard = page.locator(`${QUEUE} ${card('t-domain')}`);
        await t.visible(queueCard, `карточка «${taskTitle(state, 't-domain')}» в очереди`);
        await touchSwipeLeft(t, queueCard);
        const dialog = page.getByRole('dialog', { name: 'Отложить до' });
        await t.visible(dialog, 'окно «Отложить до»');
        await dialog.getByRole('button', { name: 'Завтра' }).tap();
        await t.waitForMutation(
          (m) => m.method === 'PATCH' && m.path === `/projects/${INBOX_ID}/tasks/t-domain` && m.body?.deadline === moscowDate(1),
          `нет PATCH срока ${moscowDate(1)} для t-domain`,
        );
        await t.visible(page.getByText(/^Отложено до /), 'тост «Отложено до …»');
      });

      await t.check('долгий тап и бросок на «Готово» в доке закрывает задачу (POST move → done)', async () => {
        await showSection(t, 'queue');
        const queueCard = page.locator(`${QUEUE} ${card('t-pay')}`);
        await t.visible(queueCard, `карточка «${taskTitle(state, 't-pay')}» в очереди`);
        await touchLongDrag(t, queueCard, page.locator('[data-pf-dock-target="done-bar"]'));
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-shop/tasks/t-pay/move' && m.body?.targetStatus === 'done',
          'нет POST /api/projects/p-shop/tasks/t-pay/move с targetStatus "done"',
        );
        await t.hidden(page.locator('[data-pf-dock-target]'), 'док целей после броска');
        // Выполненные во «Входящих» скрыты по умолчанию — закрытая задача уходит из очереди.
        await t.hidden(queueCard, 'выполненная задача осталась в очереди');
      });

      await t.check('лупа раскрывает поиск, «домен» оставляет одну задачу, крестик закрывает', async () => {
        await showSection(t, 'queue');
        await page.getByRole('button', { name: 'Поиск по проектам и задачам' }).tap();
        const search = page.getByRole('searchbox', { name: 'Поиск по проектам и задачам' });
        await t.waitFor(() => search.evaluate((el) => el === document.activeElement), 'фокус не в поле поиска');
        await search.fill('домен');
        await expectCards(t, QUEUE, ['t-domain'], 'очередь после поиска');
        await page.getByRole('button', { name: 'Закрыть поиск' }).tap();
        await t.hidden(search, 'поле поиска после закрытия');
        await t.waitFor(
          async () => (await renderedCardIds(page, QUEUE)).length > 1,
          'после закрытия поиска очередь не вернулась',
        );
      });
      await t.pageChecks('Входящие после жестов', { bottomNav: false });
    },
  },

  {
    id: 'inbox-create',
    title: 'Входящие: создание в черновиках при активных фильтрах',
    matrix: [['desktop', 'light'], ['phone', 'light'], ['narrow', 'dark']],
    async run(t) {
      const { page, state } = t;
      await t.goto('/', { ready: () => page.locator('[data-pf-task-id]:visible') });
      if (t.isMobile) await showSection(t, 'queue');
      const searchLabel = 'Поиск по проектам и задачам';
      if (t.isMobile) {
        const toggle = page.getByRole('button', { name: searchLabel });
        const switchBox = await page.getByRole('group', { name: 'Раздел', exact: true }).boundingBox();
        const searchBox = await toggle.boundingBox();
        t.assert(switchBox && searchBox && searchBox.x >= switchBox.x + switchBox.width, 'поиск не справа от разделов');
        await toggle.click();
      }
      const search = page.getByRole('searchbox', { name: searchLabel });
      await t.check('название проекта фильтрует его задачи', async () => {
        await search.fill('Сайт клиники');
        await expectCards(t, QUEUE, myQueueTasks(state).filter((task) => task.projectId === BOARD_PROJECT_ID).map((task) => task.id), 'поиск проекта');
      });
      await search.fill('блок акций');
      await expectCards(t, QUEUE, ['t-home'], 'поиск по содержанию');
      await page.getByRole('group', { name: 'Срок', exact: true }).getByRole('button', { name: /^Просрочено/ }).click();
      const create = page.locator(QUEUE).getByRole('button', { name: 'Создать задачу в проекте' }).first();
      await create.click();
      const field = page.getByRole('textbox', { name: 'Название задачи', exact: true });
      await field.fill('Новая задача из входящих');
      if (t.isMobile) {
        t.assert(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16), 'поле запускает автозум');
        t.assert(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16), 'поиск запускает автозум');
      }
      await t.check('Enter создаёт один черновик в выбранном проекте и оставляет карточку', async () => {
        await field.press('Enter');
        await t.waitForMutation((m) => m.method === 'POST' && m.path === `/projects/${BOARD_PROJECT_ID}/tasks` && m.body?.status === 'backlog', 'создание не в черновиках проекта');
        const saved = state.tasks.find((task) => task.description === 'Новая задача из входящих');
        t.assert(saved?.assignee.userId === ME.id, 'неверный ответственный');
        await t.visible(page.locator(`${QUEUE} ${card(saved.id)}`), 'сохранённая карточка');
        t.assert((await search.inputValue()) === '', 'скрывающий фильтр не сброшен');
        t.assert(t.journal.mutations.filter((m) => m.method === 'POST' && m.path === `/projects/${BOARD_PROJECT_ID}/tasks`).length === 1, 'дубликат создания');
      });
      await t.pageChecks('Входящие после создания');
    },
  },

  {
    id: 'board',
    title: 'Доска проекта и окно задачи',
    matrix: [
      ['desktop', 'light'],
      ['desktop', 'dark'],
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page, state } = t;
      const project = state.projects.find((p) => p.id === BOARD_PROJECT_ID);
      const tasks = state.tasks.filter((x) => x.projectId === BOARD_PROJECT_ID && x.status !== 'done');
      await t.goto(`/projects/${BOARD_PROJECT_ID}`, {
        ready: () => page.locator('[data-pf-task-id]'),
        readyName: 'карточки доски видны',
      });
      await checkDarkTheme(t);
      await checkProjectTitle(t, project.name);
      await t.check('карточки задач проекта на доске', async () => {
        for (const task of tasks) {
          await t.waitFor(
            async () => (await page.locator(card(task.id)).count()) > 0,
            `нет карточки «${firstLine(task)}»`,
          );
        }
      });
      await t.check('повторяющаяся задача отмечена значком повтора', async () => {
        const badge = page.locator(card('t-form')).first().locator('[data-pf-recurrence-badge]');
        await t.visible(badge, 'значок повтора на карточке');
        t.assert((await badge.getAttribute('aria-label')) === 'Повторяется: по будням', 'нет подписи правила у значка повтора');
      });
      await t.check('задача из рабочей группы помечена «из группы «Скрипты»»', async () => {
        const badge = page.locator(card('t-prices')).first().locator('[data-testid="task-group-origin"]');
        await t.visible(badge, 'пометка группы на карточке');
        t.assert(/из группы «Скрипты»/.test((await badge.textContent()) ?? ''), 'нет названия группы в пометке');
        t.assert(/Автор: Вера/.test((await badge.getAttribute('title')) ?? ''), 'нет автора в подсказке пометки');
      });
      await t.pageChecks('доска проекта');
      await openAndCloseTask(t, page.locator(card('t-home')), taskTitle(state, 't-home'));
      await t.check('кнопка «Взять в работу» на черновике переносит его в «В работе»', async () => {
        const draft = page.locator(card('t-prices')).first();
        if (!t.isMobile) await draft.hover();
        const take = draft.getByRole('button', { name: 'Взять в работу' }).filter({ visible: true }).first();
        await t.visible(take, 'кнопка «Взять в работу»');
        if (t.isMobile) await take.tap();
        else await take.click();
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === `/projects/${BOARD_PROJECT_ID}/tasks/t-prices/move` && m.body?.targetStatus === 'manual',
          'нет переноса черновика в «В работе»',
        );
      });
    },
  },

  {
    id: 'task-notifications',
    title: 'Уведомление об изменении срока и переход в задачу',
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      const task = state.tasks.find((item) => item.id === 't-home');
      const createdAt = new Date().toISOString();
      state.feed = [{ type: 'notification', createdAt, notification: {
        id: 'deadline-notification', userId: ME.id, createdAt, readAt: null, taskDeleted: false,
        payload: { type: 'task_changed', action: 'updated', title: 'Задача изменена',
          taskId: task.id, projectId: task.projectId, projectName: 'Сайт компании',
          taskExcerpt: firstLine(task), actorUserId: 'lead', actorDisplayName: 'Руководитель',
          detail: 'Срок до: 12.10.2026 → 20.10.2026', taskAvailable: true },
      } }];
      await page.addInitScript(() => {
        localStorage.setItem('pf_sidebar_rail', 'chat');
        localStorage.setItem('pf_comm_tab', 'all');
      });
      await t.goto('/', { ready: () => page.locator(NOW) });
      if (t.isMobile) await page.getByRole('button', { name: 'Открыть меню', exact: true }).tap();
      await t.step('уведомление показывает событие коротко, без дат', async () => {
        // 16.10.2026: «не показывай в уведомлениях сроки, нужно меньше инфы».
        await t.visible(page.getByText('Изменение', { exact: true }), 'метка вида уведомления');
        await t.visible(page.getByText('Изменён срок', { exact: true }), 'факт смены срока');
        if (await page.getByText('Срок до: 12.10.2026 → 20.10.2026', { exact: true }).count()) throw new Error('в уведомлении остались даты срока');
      });
      await t.step('клик помечает прочитанным и открывает конкретную задачу', async () => {
        const notice = page.getByText('Изменение', { exact: true });
        if (t.isMobile) await notice.tap(); else await notice.click();
        await t.waitForMutation((m) => m.path === '/notifications/deadline-notification/read', 'уведомление не прочитано');
        await t.waitFor(() => page.url().includes(`/tasks/${task.id}`), 'нет перехода к задаче');
        await t.visible(page.locator('[data-pf-task-properties]'), 'открытая задача');
      });
      await t.pageChecks('задача из уведомления');
    },
  },

  {
    id: 'task-notification-private',
    title: 'Личная задача из уведомления: доступ только к карточке',
    matrix: [['phone', 'light']],
    async run(t) {
      const task = t.state.tasks.find((item) => item.id === 't-home');
      task.projectId = 'private-inbox';
      task.assignee = { userId: 'worker-personal', displayName: 'Исполнитель', avatarUrl: null };
      task.canEdit = true;
      task.context = { projectName: 'Личные задачи исполнителя', workspaceId: WORKSPACE_ID, isInbox: true, canReadProject: false };
      await t.goto('/projects/private-inbox/tasks/t-home', { ready: () => t.page.locator('[data-pf-task-properties]') });
      await t.check('задача редактируется без открытия приватного проекта', async () => {
        const status = t.page.getByRole('button', { name: 'Сменить статус', exact: true });
        t.assert(await status.isEnabled(), 'у принимающего нет действия смены статуса');
        await t.visible(t.page.getByText('Личные задачи', { exact: true }), 'личная задача');
        await status.tap();
        await t.page.getByRole('menuitemradio', { name: 'Готово', exact: true }).tap();
        await t.waitForMutation((m) => m.path === '/projects/private-inbox/tasks/t-home/move' && m.body?.targetStatus === 'done', 'принятие задачи не сохранено');
      });
      await t.pageChecks('личная задача по прямой ссылке');
      await t.check('руководитель переносит личную задачу в проект через шторку', async () => {
        await t.page.getByRole('button', { name: 'Сменить проект', exact: true }).tap();
        const sheet = t.page.getByRole('dialog', { name: 'Выбор проекта' });
        t.assert(await sheet.getAttribute('data-pf-mobile-sheet') === 'true', 'выбор проекта открылся не шторкой');
        const project = t.state.projects.find(item => item.id === BOARD_PROJECT_ID);
        await sheet.getByRole('option', { name: project.name, exact: true }).tap();
        await t.waitForMutation(m => m.path === '/projects/private-inbox/tasks/t-home/assign-to-project' && m.body?.targetProjectId === BOARD_PROJECT_ID, 'перенос личной задачи не сохранён');
        await t.waitFor(() => new URL(t.page.url()).pathname === `/projects/${BOARD_PROJECT_ID}/tasks/t-home`, 'новая карточка не открылась');
        await t.waitFor(async () => (await t.page.getByRole('button', { name: 'Сменить проект', exact: true }).innerText()).includes(project.name), 'название проекта не обновилось');
      });
      await t.pageChecks('перенесённая личная задача');
    },
  },

  {
    id: 'task-personal-project',
    title: 'Личная задача: перенос в проект и обратно',
    matrix: [['desktop', 'light'], ['phone', 'light'], ['narrow', 'dark']],
    async run(t) {
      const { page } = t;
      const press = locator => t.isMobile ? locator.tap() : locator.click();
      const task = t.state.tasks.find(item => item.id === 't-domain');
      const inboxId = task.projectId;
      const project = t.state.projects.find(item => item.id === BOARD_PROJECT_ID);
      await t.goto('/', { ready: () => page.locator('[data-pf-task-id]:visible') });
      if (t.isMobile) await press(page.locator('[data-pf-inbox-section-switch="queue"]').first());
      await press(page.locator(card(task.id)).getByText(taskTitle(t.state, task.id), { exact: true }));
      await t.visible(page.locator('[data-pf-task-properties]'), 'карточка личной задачи');
      await t.check('из личных задач доступен выбор проекта', async () => {
        await press(page.getByRole('button', { name: 'Сменить проект', exact: true }));
        const sheet = page.getByRole('dialog', { name: 'Выбор проекта' });
        if (t.isMobile) t.assert(await sheet.getAttribute('data-pf-mobile-sheet') === 'true', 'выбор открылся не шторкой');
        await press(sheet.getByRole('option', { name: project.name, exact: true }));
        await t.waitForMutation(m => m.path === `/projects/${inboxId}/tasks/${task.id}/assign-to-project` && m.body?.targetProjectId === BOARD_PROJECT_ID, 'проект не сохранён');
        await t.hidden(page.locator('[data-pf-task-properties]'), 'окно закрылось после переноса');
      });
      await t.check('проект сохраняется после повторного открытия; можно вернуть в личные', async () => {
        await t.goto(`/projects/${BOARD_PROJECT_ID}/tasks/${task.id}`, { ready: () => page.locator('[data-pf-task-properties]') });
        await page.reload();
        const picker = page.getByRole('button', { name: 'Сменить проект', exact: true });
        await t.waitFor(async () => (await picker.innerText()).includes(project.name), 'проект потерялся после обновления');
        await press(picker);
        await press(page.getByRole('dialog', { name: 'Выбор проекта' }).getByRole('option', { name: 'Личные задачи', exact: true }));
        await t.waitForMutation(m => m.path === `/projects/${BOARD_PROJECT_ID}/tasks/${task.id}/assign-to-project` && m.body?.targetProjectId === inboxId, 'возврат в личные задачи не сохранён');
        await t.waitFor(() => new URL(page.url()).pathname === `/projects/${inboxId}/tasks/${task.id}`, 'адрес личной задачи не открыт');
      });
      await t.pageChecks('смена проекта у личной задачи');
    },
  },

  {
    id: 'task-properties',
    title: 'Свойства задачи: шторки, статус, проект и порядок строк',
    matrix: [['desktop', 'light'], ['phone', 'light'], ['narrow', 'dark']],
    async run(t) {
      const { page } = t;
      const properties = page.locator('[data-pf-task-properties]');
      const press = (locator) => t.isMobile ? locator.tap() : locator.click();
      await t.goto(`/projects/${BOARD_PROJECT_ID}/tasks/t-home`, { ready: () => properties });
      if (t.isMobile) {
        await t.check('на телефоне свойства свёрнуты до трёх строк', async () => {
          await t.visible(properties.getByText('Статус', { exact: true }), 'Статус');
          await t.hidden(properties.getByText('Повтор', { exact: true }), 'Повтор под «Все свойства»');
          await expandTaskProperties(t, properties);
        });
      }
      await t.check('подписи свойств и «Создано» в меню', async () => {
        for (const label of ['Статус', 'Проект', 'Исполнитель', 'Срок до', 'Повтор', 'Кто утверждает']) {
          await t.visible(properties.getByText(label, { exact: true }), label);
        }
        t.assert(await properties.getByText('Создано', { exact: true }).count() === 0, 'метаданные остались среди свойств');
        await press(page.getByRole('button', { name: 'Ещё', exact: true }));
        await t.visible(page.getByRole('menu').getByText('Создано', { exact: true }), 'дата создания в меню');
        await page.keyboard.press('Escape');
      });
      await t.check('«Сохранить как шаблон» отправляет текст, приоритет и тип в шаблоны пространства', async () => {
        await press(page.getByRole('button', { name: 'Ещё', exact: true }));
        await press(page.getByRole('menuitem', { name: 'Сохранить как шаблон', exact: true }));
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === `/workspaces/${WORKSPACE_ID}/task-templates`
            && String(m.body?.description ?? '').startsWith('Обновить главную страницу клиники') && m.body?.priority === 2,
          'шаблон не сохранён',
        );
        await t.visible(page.getByText('Шаблон «Обновить главную страницу клиники» сохранён', { exact: true }), 'тост о сохранении шаблона');
      });
      await t.check('выбор статуса сохраняет ручную работу', async () => {
        await press(page.getByRole('button', { name: 'Сменить статус', exact: true }));
        const menu = page.getByRole('menu');
        await t.visible(menu.getByText('Статус задачи', { exact: true }), 'заголовок выбора статуса');
        if (t.isMobile) t.assert(await menu.getAttribute('data-pf-mobile-sheet') === 'true', 'статус открылся не нижней шторкой');
        await press(menu.getByRole('menuitemradio', { name: 'В работе', exact: true }));
        await t.waitForMutation((m) => m.path.endsWith('/t-home/move') && m.body?.targetStatus === 'manual', 'статус не сохранён');
        await t.waitFor(async () => (await page.getByRole('button', { name: 'Сменить статус', exact: true }).innerText()).includes('В работе'), 'статус не обновился');
      });
      await t.check('повтор: «Каждую неделю» сохраняется, дни недели выбираются в том же меню', async () => {
        await press(properties.getByRole('button', { name: 'Повтор задачи', exact: true }));
        // Имя меню Radix берёт у кнопки, а та после выбора называет правило — ищем без имени.
        const menu = page.getByRole('menu');
        await t.visible(menu.getByText('Не повторять', { exact: true }), 'пункт «Не повторять»');
        if (t.isMobile) t.assert(await menu.getAttribute('data-pf-mobile-sheet') === 'true', 'повтор открылся не нижней шторкой');
        await press(menu.getByRole('menuitem', { name: 'Каждую неделю', exact: true }));
        await t.waitForMutation(
          (m) => m.method === 'PATCH' && m.path.endsWith('/t-home') && m.body?.recurrence?.kind === 'weekly' && m.body.recurrence.days.length === 1,
          'недельный повтор не сохранён',
        );
        await t.visible(menu.getByText('Дни недели', { exact: true }), 'выбор дней недели');
        await press(menu.getByRole('menuitemcheckbox', { checked: false }).first());
        await t.waitForMutation(
          (m) => m.method === 'PATCH' && m.path.endsWith('/t-home') && m.body?.recurrence?.days?.length === 2,
          'второй день недели не сохранён',
        );
        await page.keyboard.press('Escape');
        await t.hidden(menu, 'меню повтора закрылось');
        await t.waitFor(
          async () => (await properties.locator('[data-pf-task-property="recurrence"]').innerText()).includes('Каждую неделю'),
          'правило повтора не показано в строке',
        );
      });
      await t.check('список утверждающих открывается с полными именами', async () => {
        await press(properties.getByRole('button', { name: 'Кто утверждает', exact: true }));
        const sheet = page.getByRole('dialog', { name: 'Кто утверждает' });
        await t.visible(sheet.getByText('Анна Смирнова', { exact: true }), 'имя владельца');
        await t.visible(sheet.getByText('Борис Котов', { exact: true }), 'имя руководителя');
        if (t.isMobile) t.assert(await sheet.getAttribute('data-pf-mobile-sheet') === 'true', 'утверждающие открылись не нижней шторкой');
        await page.keyboard.press('Escape');
      });
      if (t.isMobile) await t.check('долгий тап переставляет строку и сохраняет порядок аккаунта', async () => {
        await touchLongDrag(t, properties.locator('[data-pf-task-property="status"]'), properties.locator('[data-pf-task-property="assignee"]'));
        await t.waitForMutation((m) => m.path === '/me/ui-prefs' && Array.isArray(m.body?.prefs?.taskPropertyOrder), 'порядок не сохранён');
      });
      await t.check('смена проекта переносит задачу и открывает её новый адрес', async () => {
        await press(page.getByRole('button', { name: 'Сменить проект', exact: true }));
        const sheet = page.getByRole('dialog', { name: 'Выбор проекта' });
        await t.visible(sheet, 'выбор проекта');
        if (t.isMobile) t.assert(await sheet.getAttribute('data-pf-mobile-sheet') === 'true', 'проекты открылись не нижней шторкой');
        await press(sheet.getByRole('option', { name: 'Личные задачи', exact: true }));
        await t.waitForMutation((m) => m.path.endsWith('/t-home/assign-to-project'), 'перенос не отправлен');
        await t.waitFor(() => new URL(page.url()).pathname.endsWith('/p-inbox-anna/tasks/t-home'), 'не открыт новый адрес задачи');
      });
      await t.pageChecks('обновлённые свойства задачи');
    },
  },

  {
    id: 'task-drawer-pickers',
    title: 'Окно задачи: вложенные шторки, порядок строк и перенос',
    matrix: [['phone', 'light'], ['narrow', 'dark']],
    async run(t) {
      const { page, state } = t;
      await t.goto(`/projects/${BOARD_PROJECT_ID}`, { ready: () => page.locator(card('t-home')) });
      await page.locator(card('t-home')).getByText(taskTitle(state, 't-home'), { exact: true }).tap();
      const properties = page.locator('[data-pf-task-properties]');
      await t.visible(properties, 'свойства в окне задачи');
      await expandTaskProperties(t, properties);
      await t.step('закрытие вложенной шторки сохраняет окно задачи', async () => {
        await properties.getByRole('button', { name: 'Кто утверждает', exact: true }).tap();
        const picker = page.getByRole('dialog', { name: 'Кто утверждает' });
        await t.visible(picker.getByText('Анна Смирнова', { exact: true }), 'имя утверждающего');
        await page.keyboard.press('Escape');
        await t.hidden(picker, 'закрытая шторка утверждающих');
        await t.visible(properties, 'окно задачи после закрытия шторки');
      });
      await t.step('свайп от левого края закрывает верхнюю шторку, окно задачи остаётся', async () => {
        await properties.getByRole('button', { name: 'Кто утверждает', exact: true }).tap();
        const picker = page.getByRole('dialog', { name: 'Кто утверждает' });
        await t.visible(picker, 'шторка утверждающих');
        await touchEdgeSwipe(t);
        await t.hidden(picker, 'шторка закрылась свайпом от края');
        await t.visible(properties, 'окно задачи после свайпа');
        await t.hidden(page.getByRole('navigation', { name: 'Проекты' }), 'панель не открылась вместо «назад»');
      });
      await t.step('долгий тап меняет порядок внутри окна, не закрывая его', async () => {
        await touchLongDrag(t, properties.locator('[data-pf-task-property="status"]'), properties.locator('[data-pf-task-property="assignee"]'));
        await t.waitForMutation((m) => m.path === '/me/ui-prefs', 'порядок не сохранён');
        await t.visible(properties, 'окно задачи после перестановки');
      });
      await t.step('перенос через вложенную шторку убирает задачу из исходной доски', async () => {
        await properties.getByRole('button', { name: 'Сменить проект', exact: true }).tap();
        await page.getByRole('dialog', { name: 'Выбор проекта' }).getByRole('option', { name: 'Личные задачи', exact: true }).tap();
        await t.waitForMutation((m) => m.path.endsWith('/t-home/assign-to-project'), 'перенос не отправлен');
        await t.hidden(properties, 'окно закрылось после переноса');
        await expectGone(t, card('t-home'), 'задача осталась на исходной доске');
      });
      await t.pageChecks('доска после переноса');
    },
  },

  {
    id: 'task-comment-composer',
    title: 'Комментарий: картинка без текста и уведомление руководителя по умолчанию',
    matrix: [['desktop', 'dark'], ['phone', 'light']],
    async run(t) {
      const { page } = t;
      const press = (locator) => t.isMobile ? locator.tap() : locator.click();
      const commentsPath = `/projects/${BOARD_PROJECT_ID}/tasks/t-home/comments`;
      const shots = process.env.SMOKE_SHOTS_DIR;
      const shot = async (name) => {
        if (shots) await page.screenshot({ path: `${shots}/${name}-${t.isMobile ? 'phone' : 'desktop'}.png`, animations: 'disabled' });
      };
      await t.goto(`/projects/${BOARD_PROJECT_ID}/tasks/t-home`, { ready: () => page.locator('[data-pf-comment-composer]:visible') });
      const composer = page.locator('[data-pf-comment-composer]:visible');
      const audience = composer.getByTitle('Кого уведомить');
      await t.step('по умолчанию уведомляется руководитель', async () => {
        await t.waitFor(async () => (await audience.innerText()).includes('Борис Котов'), 'по умолчанию выбран не руководитель');
      });
      await t.check('в «Выбрать» можно отметить любого участника', async () => {
        await press(audience);
        for (const name of ['Борис Котов', 'Вера Лебедева', 'Глеб Орлов']) {
          await t.visible(page.getByRole('menuitemcheckbox', { name: new RegExp(name) }), name);
        }
        await t.visible(page.getByRole('menuitemcheckbox', { name: /Руководитель/ }), 'метка руководителя');
        await shot('comment-notify-menu');
        await page.keyboard.press('Escape');
      });
      await t.step('комментарий из одной картинки отправляется без текста', async () => {
        await composer.locator('input[type="file"]').setInputFiles({
          name: 'screenshot.png', mimeType: 'image/png', buffer: Buffer.from(SMOKE_PNG_BASE64, 'base64'),
        });
        await t.visible(composer.getByRole('button', { name: 'Открыть screenshot.png' }), 'превью картинки в композере');
        await shot('comment-composer');
        const send = composer.getByRole('button', { name: /^Отправить/ }).first();
        await t.waitFor(() => send.isEnabled(), 'кнопка отправки неактивна без текста');
        await press(send);
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === commentsPath && m.body?.body === '' && m.body?.attachmentCount === 1 &&
            m.body?.notify?.mode === 'selected' && m.body.notify.userIds?.join() === 'u-boris',
          'комментарий без текста не отправлен руководителю',
        );
        await t.waitForMutation((m) => m.method === 'POST' && m.path.startsWith(`${commentsPath}/`) && m.path.endsWith('/attachments'), 'картинка не загружена');
        await t.visible(page.locator('img[alt="screenshot.png"]'), 'картинка в ленте комментариев');
        t.assert(
          !t.journal.mutations.some((m) => m.method === 'DELETE' && m.path.startsWith(`${commentsPath}/`)),
          'комментарий удалён после загрузки',
        );
      });
      await shot('comment-sent');
      await t.pageChecks('окно задачи после комментария с картинкой');
    },
  },

  {
    id: 'task-comment-reveal',
    title: 'Комментарий: свой виден над полем ввода, ссылка с «/» не открывает меню',
    matrix: [['phone', 'light']],
    async run(t) {
      const { page } = t;
      await t.goto(`/projects/${BOARD_PROJECT_ID}/tasks/t-home`, { ready: () => page.locator('[data-pf-comment-composer]:visible') });
      const composer = page.locator('[data-pf-comment-composer]:visible');
      const editor = composer.locator('.ProseMirror').first();
      const menus = () => page.evaluate(() => [...document.querySelectorAll('.shadow-menu')].map((m) => m.textContent ?? ''));
      // 22.11: the «/» menu fired on any «/», a link «…/download/MagChef.apk» in a description
      // showed «Ничего не найдено» when the task opened. Now «/» works at a line start only.
      await t.check('ссылка с «/» в поле не открывает меню, «/» в начале строки — открывает', async () => {
        await editor.tap();
        await page.keyboard.type('Сборка https://example.com/latest/download/App.apk');
        await page.waitForTimeout(250);
        const afterUrl = await menus();
        t.assert(!afterUrl.some((m) => m.includes('Ничего не найдено')), `меню на ссылке: ${afterUrl.join(' | ')}`);
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await page.keyboard.type('/');
        await t.waitFor(async () => (await menus()).some((m) => m.includes('Заголовок')), 'меню «/» не открылось в начале строки');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Backspace');
      });
      // 22.11: after sending, the new comment was left under the composer — the phone scrolls
      // the whole window, not the task body that used to be scrolled.
      await t.check('после отправки свой комментарий целиком виден над полем ввода', async () => {
        for (let i = 1; i <= 5; i += 1) {
          await editor.tap();
          await page.keyboard.type(`Проверка прокрутки ${i}: комментарий должен остаться на виду`);
          await composer.getByRole('button', { name: /^Отправить/ }).first().tap();
          await t.waitFor(() => page.getByText(`Проверка прокрутки ${i}:`).isVisible(), `комментарий ${i} не появился`);
          await page.waitForTimeout(400);
          const box = await page.evaluate((n) => {
            const items = [...document.querySelectorAll('[id^="comment-"]')];
            const last = items[items.length - 1];
            const comp = [...document.querySelectorAll('[data-pf-comment-composer]')].map((e) => e.getBoundingClientRect()).find((r) => r.height > 0);
            return last && comp ? { text: last.textContent ?? '', bottom: Math.round(last.getBoundingClientRect().bottom), top: Math.round(last.getBoundingClientRect().top), composerTop: Math.round(comp.top) } : null;
          }, i);
          t.assert(box, 'нет комментария или поля ввода');
          t.assert(box.text.includes(`Проверка прокрутки ${i}:`), `последний в ленте — не новый комментарий ${i}`);
          t.assert(box.bottom <= box.composerTop + 1, `комментарий ${i} под полем ввода: низ ${box.bottom}, поле с ${box.composerTop}`);
          t.assert(box.top >= 0, `комментарий ${i} ушёл вверх за край: ${box.top}`);
        }
      });
      await t.pageChecks('окно задачи после пяти комментариев');
    },
  },

  {
    id: 'visual-rules',
    title: 'Вид: мало цветов рамок, шапка и нижняя навигация без линий',
    matrix: [['phone', 'light'], ['phone', 'dark']],
    async run(t) {
      const { page } = t;
      // Distinct visible border colours on the page: one line per theme plus a few meaning
      // colours (accent, status, drop zone). Growth past this means borders went «dirty» again.
      const borderColors = () => page.evaluate(() => {
        const colors = new Set();
        for (const el of document.querySelectorAll('body *')) {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden') continue;
          for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
            if (parseFloat(cs[`border${side}Width`]) === 0 || cs[`border${side}Style`] === 'none') continue;
            const color = cs[`border${side}Color`];
            if (/\/ 0\)$|transparent|rgba\(0, 0, 0, 0\)/.test(color)) continue;
            colors.add(color);
          }
        }
        return [...colors];
      });
      const pages = [
        ['Входящие', '/', () => page.locator(NOW)],
        ['доска', `/projects/${BOARD_PROJECT_ID}`, () => page.locator(card('t-home'))],
        ['задача', `/projects/${BOARD_PROJECT_ID}/tasks/t-home`, () => page.locator('[data-pf-comment-composer]:visible')],
        ['профиль', '/profile', () => page.getByRole('heading', { name: 'Профиль' })],
      ];
      for (const [name, path, ready] of pages) {
        await t.goto(path, { ready });
        await t.check(`${name}: не больше 6 цветов рамок`, async () => {
          const colors = await borderColors();
          t.assert(colors.length <= 6, `цветов рамок ${colors.length}: ${colors.join(', ')}`);
        });
      }
      await t.check('шапка и нижняя навигация без линий', async () => {
        const header = await page.locator('[data-pf-mobile-app-header]').evaluate((el) => getComputedStyle(el).borderBottomWidth);
        const nav = await page.locator('[data-pf-bottom-nav]').evaluate((el) => getComputedStyle(el).borderTopWidth);
        t.assert(header === '0px' && nav === '0px', `линия у шапки ${header}, у навигации ${nav}`);
      });
    },
  },

  {
    id: 'offline-reads',
    title: 'Без сети: доска открывается из последней сохранённой копии',
    matrix: [['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      await t.goto(`/projects/${BOARD_PROJECT_ID}`, { ready: () => page.locator(card('t-home')) });
      // Saved copies are written right after the reads finish.
      await page.waitForTimeout(800);
      await page.getByRole('navigation', { name: 'Основная навигация' }).getByRole('button', { name: 'Профиль' }).tap();
      await t.visible(page.getByRole('heading', { name: 'Профиль' }), 'профиль');
      await t.step('сеть пропала — назад на доску', async () => {
        t.offlineSimulated = true;
        await page.context().route(
          (url) => url.pathname === '/api' || url.pathname.startsWith('/api/'),
          (route) => route.abort('internetdisconnected'),
        );
        await page.goBack();
        await t.visible(page.locator(card('t-home')).getByText(taskTitle(state, 't-home'), { exact: true }).first(), 'карточка из сохранённой копии');
      });
    },
  },

  {
    id: 'board-card-menu',
    title: 'Доска на телефоне: долгое нажатие на карточку без переноса открывает меню',
    matrix: [['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      await t.goto(`/projects/${BOARD_PROJECT_ID}`, { ready: () => page.locator(card('t-home')) });
      const target = page.locator(card('t-home')).getByText(taskTitle(state, 't-home'), { exact: true }).first();
      await t.step('долгое нажатие и отпускание на месте', async () => {
        await target.scrollIntoViewIfNeeded();
        await target.tap({ trial: true });
        const { x, y } = await touchPoint(target);
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await page.waitForTimeout(500);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } finally {
          await cdp.detach().catch(() => {});
        }
        const sheet = page.getByRole('dialog', { name: taskTitle(state, 't-home') });
        await t.visible(sheet, 'меню карточки');
        await t.visible(sheet.getByRole('button', { name: 'Открыть', exact: true }), 'пункт «Открыть»');
        await t.visible(sheet.getByRole('button', { name: 'Удалить', exact: true }), 'пункт «Удалить»');
        t.assert(!t.journal.mutations.some((m) => m.path.endsWith('/t-home/move')), 'долгое нажатие без переноса сдвинуло карточку');
        await sheet.getByRole('button', { name: 'Открыть', exact: true }).tap();
        await t.visible(page.locator('[data-pf-task-properties]:visible'), 'задача открылась из меню');
      });
      await t.pageChecks('доска после меню карточки');
    },
  },

  {
    id: 'comment-gestures',
    title: 'Комментарий на телефоне: свайп — ответ, долгое нажатие — меню, без рамок',
    matrix: [['phone', 'light'], ['narrow', 'dark']],
    async run(t) {
      const { page, state } = t;
      const at = new Date(Date.now() - 3_600_000).toISOString();
      state.comments = { 't-home': [{
        id: 'c-gesture', taskId: 't-home', ownerUserId: 'u-boris', body: 'Проверьте, пожалуйста, первый экран.',
        actorKind: 'user', agentName: null, notifyMode: 'all', replyToCommentId: null, quotedText: null,
        createdAt: at, updatedAt: at, attachments: [], acknowledgements: [],
      }] };
      await t.goto(`/projects/${BOARD_PROJECT_ID}/tasks/t-home`, { ready: () => page.locator('[data-pf-comment-composer]:visible') });
      const item = page.locator('#comment-c-gesture:visible');
      const body = item.getByText('Проверьте, пожалуйста, первый экран.', { exact: true });
      await t.visible(body, 'комментарий в ленте');
      await t.check('на тач-экране у комментария нет ряда кнопок и рамок', async () => {
        await t.hidden(item.getByRole('button', { name: 'Ответить', exact: true }), 'кнопка «Ответить» у имени');
        const card = page.locator('[data-pf-comment-composer]:visible .pf-comment-composer-card');
        const borders = await card.evaluate((el) => getComputedStyle(el).borderTopWidth);
        t.assert(borders === '0px', `у поля комментария рамка ${borders}`);
        const itemBorder = await item.evaluate((el) => getComputedStyle(el).borderTopWidth);
        t.assert(itemBorder === '0px', `у комментария рамка ${itemBorder}`);
      });
      await t.step('долгое нажатие открывает меню с «Ответить»', async () => {
        await item.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const { x, y } = await touchPoint(body);
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await page.waitForTimeout(650);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } finally {
          await cdp.detach().catch(() => {});
        }
        await t.visible(page.getByRole('menuitem', { name: 'Ответить', exact: true }), 'пункт «Ответить» в меню');
        await t.visible(page.getByRole('menuitem', { name: 'Кто уведомлён', exact: true }), 'пункт «Кто уведомлён»');
        await page.keyboard.press('Escape');
        await t.hidden(page.getByRole('menu'), 'меню закрылось');
        // The menu opens on release: lifting the finger must not pick an item (it once hit «Изменить»).
        await t.hidden(item.locator('[contenteditable="true"]'), 'комментарий не перешёл в правку после долгого нажатия');
        // Radix keeps body pointer-events off until the menu's exit finishes; a finger lands later.
        await t.waitFor(() => page.evaluate(() => document.body.style.pointerEvents !== 'none'), 'страница не приняла касания после меню');
      });
      await t.step('свайп вправо отвечает на комментарий', async () => {
        // The sticky composer overlaps the end of the list: bring the comment to the middle first.
        await item.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await touchSwipeRight(t, body, 110);
        await t.visible(page.locator('[data-pf-comment-composer]:visible .pf-comment-reply-strip'), 'плашка «В ответ» в поле комментария');
      });
      await t.pageChecks('лента после жестов');
    },
  },

  {
    id: 'notifications-bell',
    title: 'Колокольчик: приглашение в чужое пространство и лента уведомлений',
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page, state } = t;
      // 16.10.2026: колокольчика не было, а приглашение в чужое пространство не показывалось
      // нигде — лента скоупилась активным пространством.
      const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
      state.notifications = [
        { id: 'n-invite', userId: ME.id, createdAt: ago(5), readAt: null, taskDeleted: false,
          payload: { type: 'workspace_invite', workspaceId: 'ws-foreign', workspaceName: 'Студия Север',
            role: 'editor', inviteId: 'inv-1', actorUserId: 'u-ext', actorDisplayName: 'Игорь Петров' } },
        { id: 'n-change', userId: ME.id, createdAt: ago(60), readAt: null, taskDeleted: false,
          payload: { type: 'task_changed', action: 'updated', title: 'Срок изменён', taskId: 't-x', projectId: BOARD_PROJECT_ID,
            projectName: 'Сайт клиники', taskExcerpt: 'Обновить прайс', actorUserId: 'u-boris',
            actorDisplayName: 'Борис', detail: 'Срок до: 12.10.2026 → 20.10.2026', taskAvailable: true } },
        { id: 'n-created', userId: ME.id, createdAt: ago(30), readAt: null, taskDeleted: false, forMe: true,
          payload: { type: 'task_changed', action: 'created', title: 'Создана задача', taskId: 't-y', projectId: 'p-inbox-anna',
            projectName: 'inbox:65db53ef-b4e7-46f0-bd0b-6a3083292aed', taskExcerpt: 'Повтор заказа нужен', actorUserId: 'u-boris',
            actorDisplayName: 'Борис', detail: 'Исполнитель: Анна Смирнова\nСрок до: 16.10.2026', taskAvailable: true } },
        // Запрос доступа к удалённому проекту: сервер отдаёт actionState=expired — кнопок нет.
        { id: 'n-stale-join', userId: ME.id, createdAt: ago(90), readAt: ago(80), taskDeleted: false, actionState: 'expired',
          payload: { type: 'join_request', projectId: 'p-gone', projectName: 'Старый проект', joinRequestId: 'jr-gone',
            requesterUserId: 'u-den', requesterDisplayName: 'Денис', actorUserId: 'u-den', actorDisplayName: 'Денис' } },
      ];
      await t.goto('/', { ready: () => page.locator(NOW) });
      if (t.isMobile) await page.getByRole('button', { name: 'Открыть меню', exact: true }).tap();
      const bell = page.getByRole('button', { name: /^Уведомления/ }).first();
      await t.check('бейдж колокольчика — неотвеченное приглашение', async () => {
        await t.visible(page.getByRole('button', { name: 'Уведомления: 1 новых' }), 'колокольчик с бейджем 1');
      });
      await t.check('колокольчик открывает приглашение и ленту', async () => {
        if (t.isMobile) await bell.tap(); else await bell.click();
        const pending = page.getByRole('region', { name: 'Ждут ответа' });
        await t.visible(pending.getByText('Студия Север', { exact: true }), 'приглашение в «Ждут ответа»');
        await t.visible(page.getByText('Запрос больше не актуален', { exact: true }), 'устаревший запрос доступа — итог вместо кнопок');
        await t.visible(page.getByText('Новая задача', { exact: true }), 'метка «Новая задача»');
        const panel = page.locator('[data-pf-motion-surface="popover"]');
        await t.visible(panel.getByText('Входящие', { exact: true }), '«Входящие» вместо служебного inbox:<id>');
        if (await panel.getByText(/inbox:/).count()) throw new Error('в колокольчике осталось служебное имя inbox:<id>');
        if (await page.getByRole('button', { name: 'Отклонить' }).count()) throw new Error('у устаревшего запроса остались кнопки');
      });
      await t.check('уведомление гасится кнопкой, без перехода', async () => {
        // 16.10.2026: «нужна возможность отметить уведомление прочитанным, без открытия».
        const row = page.locator('[data-pf-motion-surface="popover"] li').filter({ hasText: 'Повтор заказа нужен' });
        const mark = row.getByRole('button', { name: 'Отметить прочитанным' });
        if (t.isMobile) await mark.tap(); else await mark.click();
        await t.waitForMutation((m) => m.method === 'POST' && m.path === '/notifications/n-created/read', 'уведомление не отмечено прочитанным');
        await t.visible(page.locator('[data-pf-motion-surface="popover"]'), 'окно уведомлений осталось открытым');
        if (new URL(page.url()).pathname !== '/') throw new Error('отметка прочитанным открыла задачу');
      });
      await t.check('«Для меня» прячет чужие задачи, «Все» показывает', async () => {
        // 16.10.2026: лиду приходят изменения всех задач проектов — нужен режим «только мои».
        const change = page.locator('[data-pf-motion-surface="popover"]').getByText('Обновить прайс', { exact: true });
        if (await change.count()) throw new Error('в «Для меня» видно изменение чужой задачи');
        const all = page.locator('[data-pf-motion-surface="popover"]').getByRole('tab', { name: 'Все', exact: true });
        if (t.isMobile) await all.tap(); else await all.click();
        await t.visible(change, 'изменение чужой задачи во «Все»');
      });
      await t.pageChecks('Колокольчик открыт', { bottomNav: false });
      await t.check('приглашение принимается по ссылке из письма, без кнопки', async () => {
        const pending = page.getByRole('region', { name: 'Ждут ответа' });
        await t.visible(pending.getByText('Принять — по ссылке из письма', { exact: true }), 'подсказка про письмо');
        if (await pending.getByRole('button', { name: 'Принять' }).count()) throw new Error('у приглашения осталась кнопка «Принять»');
      });
    },
  },

  {
    id: 'task-merge',
    title: 'Слияние задач: удержание карточки над другой в том же столбце',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page } = t;
      // 30.11.2026: внутри одного столбца слияние не включалось, а после первого слияния
      // выбиралась верхняя карточка — точка «старт + delta» dnd-kit уезжала при автопрокрутке.
      await t.goto(`/projects/${BOARD_PROJECT_ID}`, {
        ready: () => page.locator('[data-merge-task-id="t-prices"]'),
        readyName: 'карточки доски готовы к слиянию',
      });
      const holdOver = async (fromId, toId) => {
        const from = await page.locator(`[data-merge-task-id="${fromId}"]`).boundingBox();
        const sx = from.x + from.width / 2;
        const sy = from.y + from.height / 2;
        await page.mouse.move(sx, sy);
        await page.mouse.down();
        await page.mouse.move(sx + 10, sy + 10);
        await page.waitForTimeout(50);
        // Контейнер доски прокручивается во время перетаскивания (как автопрокрутка столбца
        // у края): delta dnd-kit сдвигается на прокрутку, а курсор — нет.
        await page.evaluate((id) => {
          let el = document.querySelector(`[data-merge-task-id="${id}"]`);
          while (el && !(el.scrollWidth > el.clientWidth && /(auto|scroll)/.test(getComputedStyle(el).overflowX))) el = el.parentElement;
          if (el) el.scrollLeft += 80;
        }, fromId);
        await page.waitForTimeout(100);
        const to = await page.locator(`[data-merge-task-id="${toId}"]`).boundingBox();
        // У правого края цели: сдвиг на прокрутку (80px) вывел бы точку за карточку.
        const tx = to.x + to.width - 24;
        const ty = to.y + to.height / 2;
        for (let i = 1; i <= 12; i += 1) {
          await page.mouse.move(sx + 10 + ((tx - sx - 10) * i) / 12, sy + 10 + ((ty - sy - 10) * i) / 12);
          await page.waitForTimeout(16);
        }
        // Держим неподвижно: событий движения нет, цель обязана раскрыться по таймеру.
        await page.waitForTimeout(800);
      };
      await t.check('удержание над карточкой того же столбца раскрывает именно её', async () => {
        await holdOver('t-home', 't-prices');
        const armedEl = page.locator('.pf-merge-armed[data-merge-task-id]');
        const armed = (await armedEl.count()) ? await armedEl.getAttribute('data-merge-task-id') : null;
        if (armed !== 't-prices') throw new Error(`раскрылась «${armed}» вместо t-prices`);
        await page.mouse.up();
      });
      await t.check('бросок открывает окно, «Объединить» отправляет prepare и commit', async () => {
        const dialog = page.getByRole('dialog');
        await t.visible(dialog.getByText('Объединить задачи?'), 'окно подтверждения');
        await dialog.getByRole('button', { name: 'Объединить' }).click();
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-site/tasks/t-prices/merge/prepare' && m.body?.sourceTaskId === 't-home',
          'нет POST prepare для пары t-home → t-prices',
        );
        await t.waitForMutation(
          (m) => m.method === 'POST' && m.path === '/projects/p-site/tasks/t-prices/merge/commit' && m.body?.jobId === 'job-merge-t-prices',
          'нет POST commit',
        );
      });
      await t.check('быстрый пролёт над карточкой — обычная перестановка, без окна', async () => {
        const from = await page.locator('[data-merge-task-id="t-form"]').boundingBox();
        const to = await page.locator('[data-merge-task-id="t-prices"]').boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        for (let i = 1; i <= 6; i += 1) {
          await page.mouse.move(
            from.x + from.width / 2 + ((to.x - from.x) * i) / 6,
            from.y + from.height / 2 + ((to.y + to.height / 2 - from.y - from.height / 2) * i) / 6,
          );
          await page.waitForTimeout(16);
        }
        await page.mouse.up();
        await page.waitForTimeout(300);
        if (await page.getByRole('dialog').getByText('Объединить задачи?').count()) throw new Error('окно слияния открылось после быстрого пролёта');
      });
    },
  },

  {
    id: 'sidebar-project-reorder',
    title: 'Сайдбар: перетаскивание проекта не перезагружает приложение',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page } = t;
      // 16.10.2026: после броска проекта браузер переходил по ссылке строки — всё приложение
      // перезагружалось в этот проект («фризы, когда передвигаю проекты»).
      await t.goto('/', { ready: () => page.locator(NOW) });
      await page.evaluate(() => { window.__pfSameDocument = true; });
      const aside = page.locator('aside').first();
      const from = await aside.getByText('CRM-интеграция', { exact: true }).boundingBox();
      const to = await aside.getByText('Сайт клиники', { exact: true }).boundingBox();
      await t.check('бросок меняет порядок без перезагрузки и перехода', async () => {
        await page.mouse.move(from.x + 20, from.y + from.height / 2);
        await page.mouse.down();
        for (let i = 1; i <= 12; i += 1) {
          await page.mouse.move(from.x + 20, from.y + from.height / 2 + ((to.y - from.y) * i) / 12);
          await page.waitForTimeout(16);
        }
        await page.mouse.up();
        await t.waitForMutation((m) => m.method === 'PUT' && m.path === '/projects/reorder', 'нет PUT нового порядка');
        await page.waitForTimeout(500);
        const same = await page.evaluate(() => window.__pfSameDocument === true);
        if (!same) throw new Error('после броска приложение перезагрузилось');
        const path = new URL(page.url()).pathname;
        if (path !== '/') throw new Error(`после броска открылся ${path} вместо «Входящих»`);
      });
      await t.check('меню проекта: «Настройки» и переключатель избранного', async () => {
        // 27.10.2026: в меню проекта (правая кнопка и «⋯») не было настроек и избранного.
        const menu = page.getByRole('menu');
        await aside.getByText('CRM-интеграция', { exact: true }).click({ button: 'right' });
        await t.visible(menu.getByRole('menuitem', { name: 'Настройки' }), 'пункт «Настройки»');
        await menu.getByRole('menuitem', { name: 'Добавить в избранное' }).click();
        await t.waitForMutation(
          (m) => m.method === 'PUT' && m.path === '/projects/p-crm/favorite' && m.body?.favorite === true,
          'нет PUT избранного',
        );
        await t.visible(aside.getByRole('button', { name: 'Избранное' }), 'секция «Избранное»');
        await aside.getByRole('button', { name: 'Действия проекта «CRM-интеграция»' }).first().click();
        await t.visible(menu.getByRole('menuitem', { name: 'Убрать из избранного' }), 'пункт «Убрать из избранного»');
        await menu.getByRole('menuitem', { name: 'Настройки' }).click();
        await t.waitFor(() => new URL(page.url()).pathname === '/projects/p-crm/overview', 'адрес не настроек проекта');
      });
    },
  },

  {
    id: 'mobile-nav',
    title: 'Телефон: нижняя навигация и меню',
    matrix: [
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      const nav = page.locator('nav[aria-label="Основная навигация"]');
      await t.goto('/', { ready: () => nav, readyName: 'нижняя навигация' });
      for (const [label, path, ready] of [
        ['ИИ', '/ai', () => page.getByRole('heading', { name: 'ProjectsFlow ИИ', level: 1 })],
        ['Профиль', '/profile', () => page.getByText('Личные данные', { exact: true })],
        // Phone: the inbox has no visible title row — its section switch is the content.
        ['Входящие', '/', () => page.locator('[data-pf-inbox-section-switch="now"]')],
      ]) {
        await t.check(`нижняя панель: «${label}» открывает ${path}`, async () => {
          const button = nav.getByRole('button', { name: label, exact: true });
          await button.tap();
          await t.waitFor(() => new URL(page.url()).pathname === path, `адрес не ${path}`);
          await t.visible(ready(), `содержимое ${path}`);
          t.assert((await button.getAttribute('aria-current')) === 'page', 'кнопка не отмечена текущей (aria-current)');
        });
      }

      const menu = page.locator('[data-pf-drawer-content]');
      const projectLink = menu.locator(`a[href="/projects/${BOARD_PROJECT_ID}"]`);
      const opened = await t.check('«Открыть меню» показывает меню с проектами', async () => {
        await page.getByRole('button', { name: 'Открыть меню' }).tap();
        await t.visible(projectLink, 'проект «Сайт клиники» в меню');
      });
      if (!opened) {
        t.skip('проект из меню открывает доску', 'меню не открылось');
        return;
      }
      await t.boxFitsCheck('меню', '[data-pf-drawer-content]');
      await t.check('проект из меню открывает доску, меню закрывается', async () => {
        await projectLink.tap();
        await t.waitFor(() => new URL(page.url()).pathname === `/projects/${BOARD_PROJECT_ID}`, 'адрес не доски проекта');
        await t.hidden(menu, 'меню после перехода');
        await t.visible(page.locator('[data-pf-task-id]'), 'карточки доски');
      });
    },
  },

  {
    id: 'overview',
    title: 'Обзор проекта',
    matrix: [
      ['desktop', 'light'],
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page, state } = t;
      const project = state.projects.find((p) => p.id === BOARD_PROJECT_ID);
      await t.goto(`/projects/${BOARD_PROJECT_ID}/overview`, {
        ready: () => page.getByRole('link', { name: 'Доска задач' }),
        readyName: 'обзор проекта загрузился',
      });
      await checkProjectTitle(t, project.name);
      await t.check('команда проекта', () => t.visible(page.getByText('Борис Котов'), 'участник «Борис Котов»'));
      await t.pageChecks('обзор проекта');
    },
  },

  {
    id: 'profile',
    title: 'Профиль',
    matrix: [
      ['desktop', 'light'],
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      await t.goto('/profile', {
        ready: () => page.getByText('Личные данные', { exact: true }),
        readyName: 'карточка «Личные данные»',
      });
      await t.check('имя и email пользователя в форме', async () => {
        const name = page.locator('input#displayName');
        await t.visible(name, 'поле Имя');
        await t.waitFor(async () => (await name.inputValue()) === ME.displayName, `в поле Имя не «${ME.displayName}»`);
        t.assert((await page.locator('input#email').inputValue()) === ME.email, 'email не совпадает');
      });
      await t.pageChecks('профиль');
    },
  },

  {
    id: 'workspace-settings',
    title: 'Настройки пространства',
    matrix: [
      ['desktop', 'light'],
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      await t.goto(`/workspaces/${WORKSPACE_ID}/settings`, {
        ready: () => page.getByText('Участники', { exact: true }),
        readyName: 'карточка «Участники»',
      });
      await t.check('название пространства и участники', async () => {
        await t.visible(page.getByRole('heading', { name: 'Команда «Смоук»' }), 'заголовок «Команда «Смоук»»');
        await t.visible(page.getByText('Вера Лебедева').first(), 'участник «Вера Лебедева»');
      });
      await t.check('рабочие Telegram-группы и «Из соседних пространств»', async () => {
        await t.visible(page.getByText('Рабочие Telegram-группы', { exact: true }), 'карточка «Рабочие Telegram-группы»');
        await t.visible(page.getByText('Команда · задачи'), 'рабочая группа из фикстуры');
        await t.visible(page.getByText('Новая группа «Поддержка клиентов» ждёт подтверждения'), 'черновик группы');
        await t.visible(page.getByRole('button', { name: 'Подключить «Поддержка клиентов»' }), 'кнопка «Подключить» черновика');
        await t.visible(page.getByRole('button', { name: 'Добавить проект' }).first(), 'кнопка «Добавить проект»');
        await t.visible(page.getByRole('group', { name: 'Режим группы' }).first(), 'переключатель режима группы');
        await t.visible(page.getByRole('button', { name: 'Инциденты', pressed: true }).first(), 'режим «Инциденты» у группы из фикстуры');
        await t.visible(page.getByRole('button', { name: 'Смешанная', pressed: false }).first(), 'режим «Смешанная» в переключателе');
        await t.visible(page.getByText('Пространство «Офис» просит перенести группу', { exact: false }), 'запрос на перенос группы');
        await t.visible(page.getByText('Участники: 5 в Telegram, 1 связаны с PF'), 'участники рабочей группы');
        await t.visible(page.getByText('Бот не администратор группы', { exact: false }), 'подсказка «сделайте бота администратором»');
        await t.visible(page.getByRole('button', { name: 'Из соседних пространств' }), 'кнопка «Из соседних пространств»');
      });
      await t.check('включатель напоминаний о срочных задачах', async () => {
        const urgent = page.getByRole('switch', { name: 'Напоминания о срочных задачах' });
        await t.visible(urgent, 'переключатель «Срочные задачи»');
        if ((await urgent.getAttribute('aria-checked')) !== 'true') {
          throw new Error('напоминания о срочных задачах должны быть включены по умолчанию');
        }
      });
      await t.pageChecks('настройки пространства');
    },
  },

  {
    id: 'ai',
    title: 'ИИ',
    matrix: [
      ['desktop', 'light'],
      ['phone', 'light'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      await t.goto('/ai', {
        ready: () => page.getByRole('heading', { name: 'ProjectsFlow ИИ', level: 1 }),
        readyName: 'заголовок «ProjectsFlow ИИ»',
      });
      await t.check('поле ввода и «Открыть пустой чат»', async () => {
        await t.visible(page.getByRole('button', { name: 'Открыть пустой чат' }), 'кнопка «Открыть пустой чат»');
        await t.visible(page.locator('[contenteditable="true"], textarea').first(), 'поле ввода запроса');
      });
      await t.check('подсказка «Генерация фото» переносится внутри поля', async () => {
        await page.getByRole('button', { name: 'Генерация фото', exact: true }).click();
        const hint = page.getByText('Опишите фотографию, которую хотите создать', { exact: true });
        await t.visible(hint, 'подсказка генерации фото');
        const box = await hint.evaluate((el) => {
          const own = el.getBoundingClientRect();
          const field = el.parentElement.getBoundingClientRect();
          return { overflow: el.scrollWidth - el.clientWidth, right: own.right, fieldRight: field.right };
        });
        t.assert(box.overflow <= 0 && box.right <= box.fieldRight + 0.5, `подсказка вылезает из поля: ${JSON.stringify(box)}`);
      });
      await t.pageChecks('ИИ');
    },
  },

  {
    id: 'human-check',
    title: 'Подтверждение по коду при подозрительной активности',
    matrix: [
      ['desktop', 'light'],
      ['desktop', 'dark'],
      ['phone', 'light'],
      ['phone', 'dark'],
      ['narrow', 'light'],
    ],
    async run(t) {
      const { page } = t;
      const blocked = { error: 'human_check_required', code: 'human_check_required', channel: 'email', hint: 'a***@example.com' };
      t.state.failReads = { [`${WORKSPACE_ID}:/assignees/overview`]: { status: 403, error: blocked.error, body: blocked } };
      const dialog = () => page.getByRole('dialog', { name: 'Подтвердите, что это вы' });
      await t.goto('/', { ready: dialog, readyName: 'окно подтверждения' });
      await t.check('текст с адресом почты и три действия', async () => {
        await t.visible(dialog().getByText('отправили код на a***@example.com'), 'адрес почты');
        for (const name of ['Подтвердить', 'Отправить ещё раз', 'Выйти']) {
          await t.visible(dialog().getByRole('button', { name, exact: true }), `кнопка «${name}»`);
        }
        await t.waitForMutation((m) => m.path === '/security/check/send', 'код запрошен');
      });
      await t.boxFitsCheck('окно подтверждения', '[role="dialog"]');
      await t.check('Escape окно не закрывает', async () => {
        await page.keyboard.press('Escape');
        await t.visible(dialog(), 'окно на месте');
      });
      await t.check('неверный код: сообщение, окно остаётся', async () => {
        await dialog().getByLabel('Код подтверждения').fill('000000');
        await dialog().getByRole('button', { name: 'Подтвердить', exact: true }).click();
        await t.visible(dialog().getByText('Неверный код.'), 'сообщение о неверном коде');
      });
      await t.step('верный код: окно уходит, страница перечитывается', async () => {
        await dialog().getByLabel('Код подтверждения').fill('123456');
        await dialog().getByRole('button', { name: 'Подтвердить', exact: true }).click();
        await t.hidden(dialog(), 'окно подтверждения');
      });
      await t.check('скрытая ссылка есть в разметке и не видна', async () => {
        const link = page.locator('a[href="/api/security/full-export"]');
        await t.waitFor(async () => (await link.count()) === 1, 'ссылка отрисована один раз');
        const box = await link.boundingBox();
        t.assert(!box || box.x + box.width <= 0, `ссылка видна: ${JSON.stringify(box)}`);
      });
      await t.pageChecks('/ после подтверждения');
    },
  },

  {
    id: 'not-found',
    title: 'Несуществующий адрес → 404',
    matrix: [
      ['desktop', 'light'],
      ['phone', 'light'],
    ],
    async run(t) {
      const { page } = t;
      await t.goto('/no-such-page/at-all', {
        ready: () => page.getByRole('heading', { name: /Страница не\s+найдена/ }),
        readyName: 'страница «Страница не найдена»',
      });
      await t.check('метка 404 и ссылка «На главную»', async () => {
        await t.visible(page.getByText('404', { exact: true }), 'метка 404');
        await t.visible(page.getByRole('link', { name: /На\s+главную/ }), 'ссылка «На главную»');
      });
      await t.pageChecks('404');
    },
  },
];

// The interface in another language: the catalog is applied before the app starts, and no Russian
// text of the interface is left on the main pages. Names from the fixtures stay as they are.
import { readFileSync } from 'node:fs';
import { BOARD_PROJECT_ID, ME } from './fixtures.mjs';

const FIXTURE_WORDS = new Set(readFileSync(new URL('./fixtures.mjs', import.meta.url), 'utf8').toLowerCase().match(/[а-яё]+/g));

const PAGES = ['/', '/tasks', `/projects/${BOARD_PROJECT_ID}`, '/profile', '/ai'];

/** Russian texts and labels on the screen that did not come from the fixture data. */
async function russianLeftovers(page) {
  const seen = await page.evaluate(() => {
    const found = new Set();
    const add = (text) => { if (text && /[а-яё]{2}/i.test(text)) found.add(text.replace(/\s+/g, ' ').trim()); };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest('script,style,template,option')) add(walker.currentNode.data);
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]')) for (const name of ['aria-label', 'title', 'placeholder']) add(el.getAttribute(name));
    return [...found];
  });
  // «АС» — initials on an avatar.
  return seen.filter((text) => !/^[А-ЯЁ]{2}$/.test(text) && text.toLowerCase().match(/[а-яё]+/g).some((word) => !FIXTURE_WORDS.has(word)));
}

/** The account of the fixtures with a chosen language. */
async function withAccountLanguage(page, locale) {
  await page.route('**/api/auth/me', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({ json: { user: { ...ME, locale }, impersonatedBy: null } });
  });
}

export const languageScenarios = [
  {
    id: 'language-account',
    title: 'Язык интерфейса: язык аккаунта приходит на новое устройство',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page } = t;
      await withAccountLanguage(page, 'en');
      await t.goto('/profile', { ready: () => page.getByRole('combobox', { name: 'Interface language' }), readyName: 'профиль сам открылся на английском' });
      await t.check('в списке выбран English', async () => {
        t.assert((await page.getByRole('combobox', { name: 'Interface language' }).inputValue()) === 'en', 'выбран другой язык');
      });
    },
  },
  {
    id: 'language-catalog-missing',
    title: 'Язык интерфейса: словарь не загрузился — русский текст без бесконечной перезагрузки',
    matrix: [['desktop', 'light']],
    async run(t) {
      const { page } = t;
      let loads = 0;
      page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads += 1; });
      await withAccountLanguage(page, 'en');
      await page.route('**/assets/i18n-*', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
      await t.goto('/profile', { ready: () => page.getByRole('combobox', { name: 'Язык интерфейса' }), readyName: 'профиль открылся на русском' });
      await t.check('страница перезагрузилась не больше одного раза', async () => {
        await page.waitForTimeout(2500);
        t.assert(loads <= 2, `загрузок страницы: ${loads}`);
        await t.visible(page.getByRole('combobox', { name: 'Язык интерфейса' }), 'профиль на месте');
      });
    },
  },
  {
    id: 'language-login',
    title: 'Язык интерфейса: английский на странице входа',
    auth: false,
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page } = t;
      await t.goto('/login', { ready: () => page.getByRole('combobox', { name: 'Язык интерфейса' }), readyName: 'вход с выбором языка' });
      await t.step('выбор English перезагружает страницу на английском', async () => {
        await page.getByRole('combobox', { name: 'Язык интерфейса' }).selectOption('en');
        await t.visible(page.getByRole('heading', { name: 'Sign in', level: 1 }), 'заголовок Sign in');
        t.assert((await page.locator('html').getAttribute('lang')) === 'en', 'html lang');
      });
      await t.pageChecks('/login на английском');
    },
  },
  ...PAGES.map((path) => ({
    id: `language-page-${path}`,
    title: `Язык интерфейса: на странице ${path} не осталось русского`,
    matrix: [['desktop', 'light'], ['phone', 'light']],
    async run(t) {
      const { page } = t;
      await page.addInitScript(() => localStorage.setItem('pf-locale', 'en'));
      await t.goto(path, { ready: () => page.locator('[data-pf-main]'), readyName: 'страница открылась' });
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await t.check('нет русских текстов интерфейса', async () => {
        const left = await russianLeftovers(page);
        t.assert(left.length === 0, `осталось: ${left.join(' | ')}`);
      });
      await t.pageChecks(`${path} на английском`, { bottomNav: false });
    },
  })),
];

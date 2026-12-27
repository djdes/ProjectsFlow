export const seoScenarios = [{
  id: 'admin-seo',
  title: 'SEO — фильтр замечаний, редактор и отчёты без подключения',
  matrix: [['desktop', 'light'], ['narrow', 'dark']],
  async run(t) {
    const p = t.page;
    const byName = name => p.getByRole('button', { name, exact:true });
    await t.goto('/admin/seo', { ready: () => p.getByText('Только с замечаниями'), readyName: 'отчёт SEO' });
    await t.screenshot('admin-seo-health');
    await t.step('отбор страниц', async () => {
      await p.getByLabel('Только с замечаниями').check();
      await t.visible(p.getByText('Повтор описания'), 'дубль');
      t.assert(await p.locator('summary').filter({ hasText:'Возможности ProjectsFlow' }).count() === 0, 'остались страницы без замечаний');
    });
    await t.step('редактор сохраняет черновик', async () => {
      await p.getByRole('tab', {name:'Публикации',exact:true}).click();
      await p.getByPlaceholder('pervaya-zadacha').fill('smoke-post');
      await p.getByLabel('Заголовок', { exact:true }).fill('Материал для проверки');
      t.assert(await byName('Опубликовать').isDisabled(), 'разрешена публикация пустой статьи');
      await byName('Сохранить черновик').click();
      await t.visible(p.getByText('Черновик сохранён'), 'сохранение');
      await t.screenshot('admin-seo-editor');
      await t.waitForMutation(m => m.method === 'POST' && m.path === '/admin/seo/articles' && m.body?.action === 'draft', 'черновик не отправлен');
    });
    await t.step('падение и смена страницы', async () => {
      await p.getByRole('tab', {name:'Позиции',exact:true}).click();
      await t.visible(p.getByText('↓ 9 · вне топ-10'), 'динамика фразы');
      await t.visible(p.getByText('Раньше · /features/'), 'старая страница');
      await t.screenshot('admin-seo-positions');
    });
    await t.step('слот календаря открывает запись с выбранной датой', async () => {
      await p.getByRole('tab', {name:'Ссылки',exact:true}).click();
      await p.getByText('План размещений на 30 дней').click();
      await p.getByLabel('Начало периода').fill('2026-12-29');
      await byName('Добавить размещение на 2027-01-01').click();
      t.assert(await p.locator('form input[type=date]').first().inputValue() === '2027-01-01', 'дата не заполнена');
      await t.screenshot('admin-seo-plan');
    });
    await t.step('нет отчётов без данных', async () => {
      await p.getByRole('tab', {name:'Запросы',exact:true}).click();
      await t.visible(p.getByText('Google Search Console · нет подключения'), 'источник выключен');
      t.assert(await byName('Скачать отчёт').isDisabled(), 'пустой отчёт доступен');
    });
  },
}];

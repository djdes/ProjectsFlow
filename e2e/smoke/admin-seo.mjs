export const seoScenarios = [{
  id: 'admin-seo',
  title: 'SEO — фильтр замечаний, редактор и отчёты без подключения',
  matrix: [['desktop', 'light'], ['narrow', 'dark']],
  async run(t) {
    const p = t.page;
    const byName = name => p.getByRole('button', { name, exact:true });
    await t.goto('/admin/seo', { ready: () => p.getByText('Только с замечаниями'), readyName: 'отчёт SEO' });
    await t.screenshot('admin-seo-health');
    await t.step('проверка доступа и целевых страниц', async () => {
      await p.getByText('Счётчики и поисковые системы', {exact:true}).click();
      await t.visible(p.getByText('Аналитика по согласию · Метрика 12345', {exact:false}), 'метка счётчика');
      await byName('Проверить подключения').click();
      await t.visible(p.getByText('Доступ подтверждён для 2 из 3 источников.'), 'частичный доступ');
      await t.visible(p.getByText('Подтвердите права на сайт в Вебмастере.'), 'ошибка доступа');
      await p.getByText('Целевые страницы · фраз 2 · требуют сверки 1').click();
      await t.visible(p.getByText('Нет в каталоге · /missing/'), 'снятая страница');
      t.assert(!(await p.locator('a[href="/missing/"]').count()), 'получилась битая ссылка');
      await t.screenshot('admin-seo-connections');
      await p.getByText('Загрузить локальный отчёт',{exact:true}).click();
      const choose = host => p.getByLabel('Локальный отчёт SEO').setInputFiles({
        name:'sample.pfseo', mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({format:'projectsflow-seo-1',host,capturedAt:'2026-11-28T15:00:00.000Z',
          from:'2026-11-01', to:'2026-11-27', sources:[
            {provider:'metrika', detail:'Сводка с компьютера'},
            {provider:'webmaster',detail:'https://projectsflow.ru/',metrics:[
              {label:'Страниц в поиске Яндекса',value:17},{label:'Исключено из поиска',value:0},
            ]},
          ],rows:[]})),
      });
      await choose('example.org');
      await byName('Импортировать отчёт').click();
      await t.visible(p.getByText('Ожидается выгрузка отчётов projectsflow.ru.'),'ошибка домена');
      await choose('projectsflow.ru');
      await byName('Импортировать отчёт').click();
      await t.visible(p.getByText(/Из файла .*Сводка с компьютера/),'локальная сводка');
      for (const [label, value] of [['Страниц в поиске Яндекса','17'],['Исключено из поиска','0']]) {
        const metric = p.getByText(label,{exact:true}).locator('..');
        await t.visible(metric.getByText(value,{exact:true}),label);
      }
      t.assert(!(await p.getByRole('button',{name:/Отправить карту сайта/}).count()),'импорт не даёт прав на отправку карты');
      await p.getByText('Счётчики и поисковые системы', {exact:true}).click();
    });
    await t.step('отбор страниц', async () => {
      const weak = p.getByLabel('Мало ссылок или нет пути с главной · 1');
      await weak.check();
      t.assert(await p.locator('summary').filter({ hasText:'Возможности ProjectsFlow' }).count() === 0, 'остались страницы с двумя источниками');
      await p.locator('summary').filter({ hasText:'Журнал ProjectsFlow' }).click();
      await t.visible(p.getByText('Переходов с главной — 1'), 'глубина журнала');
      await p.getByText('Ссылаются страницы · 1').click();
      await t.visible(p.getByRole('link',{name:'/ ↗',exact:true}), 'источник перехода');
      await weak.uncheck();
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

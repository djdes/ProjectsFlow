// Locale-keyed bundle for all landing Astro components (ru default, en mirror).
import { FAQ as FAQ_RU, type FaqItem } from './faq';
import {
  BIG_FEATURES as BIG_FEATURES_RU,
  DETAILS as DETAILS_RU,
  FACTS as FACTS_RU,
  FINAL as FINAL_RU,
  GUARANTEES as GUARANTEES_RU,
  HERO as HERO_RU,
  PLATFORMS as PLATFORMS_RU,
  STATEMENT as STATEMENT_RU,
  STEPS as STEPS_RU,
} from './home';
import { PLANS as PLANS_RU, formatRub, type Plan } from './pricing';
import { SITE_DESCRIPTION as SITE_DESCRIPTION_RU } from './site';

import { FAQ as FAQ_EN } from './en/faq';
import {
  BIG_FEATURES as BIG_FEATURES_EN,
  DETAILS as DETAILS_EN,
  FACTS as FACTS_EN,
  FINAL as FINAL_EN,
  GUARANTEES as GUARANTEES_EN,
  HERO as HERO_EN,
  PLATFORMS as PLATFORMS_EN,
  STATEMENT as STATEMENT_EN,
  STEPS as STEPS_EN,
} from './en/home';
import { PLANS as PLANS_EN, formatRubEn } from './en/pricing';
import { SITE_DESCRIPTION as SITE_DESCRIPTION_EN, SITE_TITLE as SITE_TITLE_EN } from './en/site';

export type LandingLocale = 'ru' | 'en';

export interface HomeUiCopy {
  readonly homeHref: string;
  readonly blogHref: string;
  readonly nav: {
    readonly brandAria: string;
    readonly sectionsAria: string;
    readonly features: string;
    readonly howLong: string;
    readonly howShort: string;
    readonly pricing: string;
    readonly faq: string;
    readonly blog: string;
    readonly login: string;
    readonly startFree: string;
    readonly openAppAria: string;
    readonly openAppFirst: string;
    readonly openAppMore: string;
    readonly langSwitchAria: string;
  };
  readonly hero: {
    readonly startFree: string;
    readonly openApp: string;
    readonly howItWorks: string;
    readonly boardAria: string;
    readonly projectTitle: string;
    readonly boardCrumb: string;
    readonly workersActive: string;
    readonly colAi: string;
    readonly colApproval: string;
    readonly card1: string;
    readonly card1Time: string;
    readonly card2: string;
    readonly card3: string;
    readonly card3Chip: string;
    readonly card3Time: string;
    readonly liveEvents: readonly [string, string, string, string, string, string];
    readonly livePlaceholder: string;
    readonly stageCaption: string;
  };
  readonly statement: {
    readonly sectionAria: string;
    readonly eyebrow: string;
  };
  readonly features: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly liveYou: string;
    readonly liveUserMsg: string;
    readonly liveEv1: string;
    readonly liveEv2Prefix: string;
    readonly liveEv2Suffix: string;
    readonly liveEv3: string;
    readonly liveWorker: string;
    readonly liveBotMsg: string;
    readonly autoGoalLabel: string;
    readonly autoGoalText: string;
    readonly autoToggleLabel: string;
    readonly autoSteps: readonly [string, string, string, string];
  };
  readonly steps: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly sub: string;
    readonly tryFree: string;
    readonly openApp: string;
    readonly prompt: string;
    readonly tags: readonly [string, string, string, string];
    readonly workerRows: readonly [readonly [string, string], readonly [string, string]];
    readonly checks: readonly [string, string, string, string];
    readonly standReady: string;
    readonly standOpen: string;
    readonly approveBtn: string;
    readonly reworkBtn: string;
  };
  readonly details: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly trackAria: string;
    readonly avatars: readonly [string, string, string];
    readonly roleOwner: string;
    readonly roleMember: string;
    readonly tgBody: string;
    readonly commits: readonly [readonly [string, string], readonly [string, string], readonly [string, string]];
    readonly serversOk: string;
    readonly stackNotes: string;
    readonly stackAccess: string;
    readonly stackHistory: string;
    readonly boardLink: string;
    readonly copyKbd: string;
    readonly searchPlaceholder: string;
  };
  readonly platforms: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly sub: string;
    readonly listAria: string;
  };
  readonly pricing: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly sub: string;
    readonly requestOnlyBadge: string;
    readonly openApp: string;
    readonly guaranteesAria: string;
  };
  readonly faq: {
    readonly eyebrow: string;
    readonly headingA: string;
    readonly headingB: string;
    readonly sub: string;
  };
  readonly final: {
    readonly startFree: string;
    readonly login: string;
    readonly openApp: string;
  };
  readonly footer: {
    readonly brandAria: string;
    readonly tagline: string;
    readonly productCol: string;
    readonly blogCol: string;
    readonly accountCol: string;
    readonly features: string;
    readonly how: string;
    readonly platforms: string;
    readonly pricing: string;
    readonly faq: string;
    readonly allPosts: string;
    readonly login: string;
    readonly register: string;
    readonly openApp: string;
    readonly terms: string;
    readonly privacy: string;
    readonly currencyNote: string;
  };
}

const UI_RU: HomeUiCopy = {
  homeHref: '/',
  blogHref: '/blog/',
  nav: {
    brandAria: 'ProjectsFlow, на главную',
    sectionsAria: 'Разделы',
    features: 'Возможности',
    howLong: 'Как это работает',
    howShort: 'Как работает',
    pricing: 'Тарифы',
    faq: 'Вопросы',
    blog: 'Журнал',
    login: 'Войти',
    startFree: 'Начать бесплатно',
    openAppAria: 'Открыть приложение',
    openAppFirst: 'Открыть',
    openAppMore: '\u00A0приложение',
    langSwitchAria: 'Выбор языка',
  },
  hero: {
    startFree: 'Начать бесплатно',
    openApp: 'Открыть приложение',
    howItWorks: 'Как это работает',
    boardAria:
      'Доска проекта «Магазин в Telegram»: воркер делает задачу, проверки проходят, и задача переходит на утверждение. Справа LIVE-лента его действий.',
    projectTitle: 'Магазин в Telegram',
    boardCrumb: 'Доска',
    workersActive: '2 воркера в работе',
    colAi: 'AI делает',
    colApproval: 'На утверждении',
    card1: 'Каталог, корзина и база заказов',
    card1Time: '18 мин',
    card2: 'Оплата по СБП в рублях',
    card3: '4 автопроверки и живой стенд',
    card3Chip: 'Ждёт тебя',
    card3Time: '2 мин',
    liveEvents: [
      'Читаю задачу и обсуждение',
      'Ветка feat/sbp-payments',
      'Правлю checkout.ts и ещё 3 файла',
      'Типы, тесты и сборка зелёные',
      'Поднял живой стенд',
      'Передал тебе на утверждение',
    ],
    livePlaceholder: 'Написать в задачу…',
    stageCaption: 'Пример проекта: задачи и время на доске для иллюстрации.',
  },
  statement: {
    sectionAria: 'Чем ProjectsFlow отличается от трекера задач',
    eyebrow: 'В двух словах',
  },
  features: {
    eyebrow: 'Внутри',
    headingA: 'Больше, чем доска',
    headingB: 'с задачами.',
    liveYou: 'Ты',
    liveUserMsg: 'Сделай кнопку «Купить» заметнее и добавь оплату по СБП',
    liveEv1: 'Воркер взял задачу',
    liveEv2Prefix: 'Правит ',
    liveEv2Suffix: ' и ещё 3 файла',
    liveEv3: 'Проверки прошли, стенд обновлён',
    liveWorker: 'Воркер',
    liveBotMsg: 'Готово. Посмотри стенд и прими работу, если всё так.',
    autoGoalLabel: 'Цель проекта',
    autoGoalText: 'Запустить магазин в Telegram',
    autoToggleLabel: 'Автопилот',
    autoSteps: ['Каталог и корзина', 'Оплата по СБП', 'Тексты для витрины', 'Уведомления о заказах'],
  },
  steps: {
    eyebrow: 'Как это работает',
    headingA: 'От идеи до готового',
    headingB: 'за четыре шага.',
    sub: 'Без настройки серверов и возни с ключами. Ты ставишь задачи и принимаешь работу, остальное делает платформа.',
    tryFree: 'Попробовать бесплатно',
    openApp: 'Открыть приложение',
    prompt: 'Хочу магазин в Telegram с оплатой по СБП',
    tags: ['Каталог', 'Корзина', 'Оплата по СБП', 'Уведомления'],
    workerRows: [
      ['Каталог и корзина', 'пишет код'],
      ['Оплата по СБП', 'гоняет тесты'],
    ],
    checks: ['Сборка и типы', 'Защита оплаты', 'Мобильный вид', 'Живой стенд'],
    standReady: 'Живой стенд готов',
    standOpen: 'открыт',
    approveBtn: 'Принять работу',
    reworkBtn: 'Доработать',
  },
  details: {
    eyebrow: 'Каждая мелочь',
    headingA: 'Мелочи, сделанные',
    headingB: 'как надо.',
    trackAria: 'Мелочи: лента листается вбок',
    avatars: ['А', 'М', 'К'],
    roleOwner: 'Владелец',
    roleMember: 'Участник',
    tgBody: 'Задача «Оплата по СБП» готова, стенд обновлён.',
    commits: [
      ['a3f9c21', 'Каталог: фильтры'],
      ['7be04d1', 'Корзина: итог заказа'],
      ['c19e8aa', 'СБП: приём оплаты'],
    ],
    serversOk: 'Все серверы в норме',
    stackNotes: 'Заметки',
    stackAccess: 'Доступы',
    stackHistory: 'История',
    boardLink: 'Ссылка на доску',
    copyKbd: 'копировать',
    searchPlaceholder: 'Найти задачу или проект',
  },
  platforms: {
    eyebrow: 'Где работает',
    headingA: 'Работает там,',
    headingB: 'где тебе удобно.',
    sub: 'Браузер, iPhone, Telegram, Claude Code и GitHub: один проект везде.',
    listAria: 'Где работает ProjectsFlow',
  },
  pricing: {
    eyebrow: 'Тарифы',
    headingA: 'Простые тарифы.',
    headingB: 'Старт бесплатно.',
    sub: 'Цены в рублях. Платный тариф не подошёл, вернём деньги.',
    requestOnlyBadge: 'По запросу',
    openApp: 'Открыть приложение',
    guaranteesAria: 'Гарантии',
  },
  faq: {
    eyebrow: 'Вопросы',
    headingA: 'Коротко',
    headingB: 'о главном.',
    sub: 'Не нашёл ответа? Напиши в чат поддержки внутри платформы, ответим.',
  },
  final: {
    startFree: 'Начать бесплатно',
    login: 'Войти',
    openApp: 'Открыть приложение',
  },
  footer: {
    brandAria: 'ProjectsFlow, на главную',
    tagline: 'Платформа для тех, кто строит с AI.',
    productCol: 'Продукт',
    blogCol: 'Журнал',
    accountCol: 'Аккаунт',
    features: 'Возможности',
    how: 'Как это работает',
    platforms: 'Где работает',
    pricing: 'Тарифы',
    faq: 'Вопросы',
    allPosts: 'Все статьи',
    login: 'Войти',
    register: 'Зарегистрироваться',
    openApp: 'Открыть приложение',
    terms: 'Соглашение',
    privacy: 'Конфиденциальность',
    currencyNote: 'Цены в рублях',
  },
};

const UI_EN: HomeUiCopy = {
  homeHref: '/en/',
  blogHref: '/en/blog/',
  nav: {
    brandAria: 'ProjectsFlow, home',
    sectionsAria: 'Sections',
    features: 'Features',
    howLong: 'How it works',
    howShort: 'How it works',
    pricing: 'Pricing',
    faq: 'FAQ',
    blog: 'Journal',
    login: 'Sign in',
    startFree: 'Start for free',
    openAppAria: 'Open app',
    openAppFirst: 'Open',
    openAppMore: '\u00A0app',
    langSwitchAria: 'Language switcher',
  },
  hero: {
    startFree: 'Start for free',
    openApp: 'Open app',
    howItWorks: 'How it works',
    boardAria:
      'Project board "Telegram Store": a worker builds a task, checks pass, and the card moves to Approval. On the right is the LIVE feed of its actions.',
    projectTitle: 'Telegram Store',
    boardCrumb: 'Board',
    workersActive: '2 workers active',
    colAi: 'AI working',
    colApproval: 'In review',
    card1: 'Catalog, cart & orders database',
    card1Time: '18 min',
    card2: 'Instant checkout & webhooks',
    card3: '4 checks passed & live preview',
    card3Chip: 'Ready for you',
    card3Time: '2 min',
    liveEvents: [
      'Reading task & discussion',
      'Branch feat/instant-checkout',
      'Editing checkout.ts + 3 files',
      'Types, tests & build green',
      'Live preview deployed',
      'Handed off for your approval',
    ],
    livePlaceholder: 'Reply to task…',
    stageCaption: 'Sample project: tasks and timestamps shown for illustration.',
  },
  statement: {
    sectionAria: 'How ProjectsFlow differs from a task tracker',
    eyebrow: 'In short',
  },
  features: {
    eyebrow: 'Inside',
    headingA: 'More than a board',
    headingB: 'of tasks.',
    liveYou: 'You',
    liveUserMsg: 'Make the "Buy" button stand out and add instant checkout',
    liveEv1: 'Worker picked up the task',
    liveEv2Prefix: 'Editing ',
    liveEv2Suffix: ' + 3 more files',
    liveEv3: 'All checks green, preview updated',
    liveWorker: 'Worker',
    liveBotMsg: 'Done. Check the live preview and approve if it looks good.',
    autoGoalLabel: 'Project goal',
    autoGoalText: 'Launch Telegram storefront',
    autoToggleLabel: 'Autopilot',
    autoSteps: ['Catalog & cart', 'Instant checkout', 'Storefront copy', 'Order alerts'],
  },
  steps: {
    eyebrow: 'How it works',
    headingA: 'From idea to shipped',
    headingB: 'in four steps.',
    sub: 'No server setup or API key wrangling. You set the tasks and approve the work; the platform handles the rest.',
    tryFree: 'Try for free',
    openApp: 'Open app',
    prompt: 'Build a Telegram store with instant checkout',
    tags: ['Catalog', 'Cart', 'Checkout', 'Alerts'],
    workerRows: [
      ['Catalog & cart', 'writing code'],
      ['Instant checkout', 'running tests'],
    ],
    checks: ['Build & types', 'Payment safety', 'Mobile layout', 'Live preview'],
    standReady: 'Live preview ready',
    standOpen: 'live',
    approveBtn: 'Approve work',
    reworkBtn: 'Request changes',
  },
  details: {
    eyebrow: 'Every detail',
    headingA: 'Details done',
    headingB: 'the right way.',
    trackAria: 'Details: horizontal strip',
    avatars: ['A', 'M', 'K'],
    roleOwner: 'Owner',
    roleMember: 'Member',
    tgBody: 'Task "Instant checkout" is done, preview updated.',
    commits: [
      ['a3f9c21', 'Catalog: filters'],
      ['7be04d1', 'Cart: order total'],
      ['c19e8aa', 'Checkout: webhook'],
    ],
    serversOk: 'All servers healthy',
    stackNotes: 'Notes',
    stackAccess: 'Access',
    stackHistory: 'History',
    boardLink: 'Board share link',
    copyKbd: 'copy',
    searchPlaceholder: 'Search task or project',
  },
  platforms: {
    eyebrow: 'Where it works',
    headingA: 'Works right where',
    headingB: 'you work.',
    sub: 'Browser, iPhone, Telegram, Claude Code, and GitHub — one project everywhere.',
    listAria: 'Where ProjectsFlow works',
  },
  pricing: {
    eyebrow: 'Pricing',
    headingA: 'Simple pricing.',
    headingB: 'Start for free.',
    sub: 'Billed in RUB. Not a fit? We refund your paid plan.',
    requestOnlyBadge: 'By request',
    openApp: 'Open app',
    guaranteesAria: 'Guarantees',
  },
  faq: {
    eyebrow: 'FAQ',
    headingA: 'Quick answers',
    headingB: 'to key questions.',
    sub: 'Still wondering? Drop a line in the in-app support chat and we will reply.',
  },
  final: {
    startFree: 'Start for free',
    login: 'Sign in',
    openApp: 'Open app',
  },
  footer: {
    brandAria: 'ProjectsFlow, home',
    tagline: 'A platform for people building with AI.',
    productCol: 'Product',
    blogCol: 'Journal',
    accountCol: 'Account',
    features: 'Features',
    how: 'How it works',
    platforms: 'Platforms',
    pricing: 'Pricing',
    faq: 'FAQ',
    allPosts: 'All articles',
    login: 'Sign in',
    register: 'Create account',
    openApp: 'Open app',
    terms: 'Terms',
    privacy: 'Privacy',
    currencyNote: 'Billed in RUB',
  },
};

export interface LocaleBundle {
  readonly locale: LandingLocale;
  readonly siteTitle: string;
  readonly siteDescription: string;
  readonly hero: typeof HERO_RU | typeof HERO_EN;
  readonly statement: string;
  readonly facts: typeof FACTS_RU;
  readonly bigFeatures: typeof BIG_FEATURES_RU;
  readonly steps: typeof STEPS_RU;
  readonly details: typeof DETAILS_RU;
  readonly platforms: typeof PLATFORMS_RU;
  readonly guarantees: typeof GUARANTEES_RU;
  readonly final: typeof FINAL_RU | typeof FINAL_EN;
  readonly plans: readonly Plan[];
  readonly faq: readonly FaqItem[];
  readonly formatPrice: (value: number) => string;
  readonly ui: HomeUiCopy;
}

export function getLandingBundle(locale: LandingLocale = 'ru'): LocaleBundle {
  if (locale === 'en') {
    return {
      locale: 'en',
      siteTitle: SITE_TITLE_EN,
      siteDescription: SITE_DESCRIPTION_EN,
      hero: HERO_EN,
      statement: STATEMENT_EN,
      facts: FACTS_EN,
      bigFeatures: BIG_FEATURES_EN,
      steps: STEPS_EN,
      details: DETAILS_EN,
      platforms: PLATFORMS_EN,
      guarantees: GUARANTEES_EN,
      final: FINAL_EN,
      plans: PLANS_EN,
      faq: FAQ_EN,
      formatPrice: formatRubEn,
      ui: UI_EN,
    };
  }
  return {
    locale: 'ru',
    siteTitle: 'ProjectsFlow — опиши идею, получи готовый продукт',
    siteDescription: SITE_DESCRIPTION_RU,
    hero: HERO_RU,
    statement: STATEMENT_RU,
    facts: FACTS_RU,
    bigFeatures: BIG_FEATURES_RU,
    steps: STEPS_RU,
    details: DETAILS_RU,
    platforms: PLATFORMS_RU,
    guarantees: GUARANTEES_RU,
    final: FINAL_RU,
    plans: PLANS_RU,
    faq: FAQ_RU,
    formatPrice: formatRub,
    ui: UI_RU,
  };
}

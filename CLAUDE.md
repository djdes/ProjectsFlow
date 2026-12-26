# CLAUDE.md — правила работы в репозитории ProjectsFlow

Этот файл читают AI-ассистенты (Claude Code, Copilot, и т.д.) и любой
новый разработчик. Он короткий — не разрастаемся.

> **Доступы, git, деплой, прод-окружение целиком** — в [docs/ONBOARDING.md](docs/ONBOARDING.md).
> Этот файл — только короткие правила работы. Не дублируй сюда креды.

## Playwright и копирование интерфейсных зон

Перед **любой** работой с Playwright / Browser MCP / CDP / визуальным копированием
референсного сайта полностью прочитай свою версию инструкции и следуй ей как основному
регламенту на весь flow:

| Кто ты | Файл |
| --- | --- |
| Claude | `C:\Users\Yaroslav\simplifications\Инструкция работы с playwright для claude.md` |
| Codex | `C:\Users\Yaroslav\simplifications\Инструкция работы с playwright для codex.md` |

Правило действует и когда юзер просит «сделай через Playwright», и когда ты сам решил взять
Playwright. Читай файл ДО первого вызова браузера. `COPY_PROJECT` и `COPY_ZONE` берутся из
последнего сообщения юзера — не проси править файл инструкции. Codex-версия правила
продублирована в [AGENTS.md](AGENTS.md).

## Контекст проекта

- **Что это.** Платформа управления проектами (сайты, ПО и т.д.). Multi-tenant SaaS
  в планах; сейчас собираем поэтапно: Spec #1 — UI-скелет на моках, дальше — backend,
  auth, multi-tenancy. Дизайн-доки лежат в [docs/superpowers/specs/](docs/superpowers/specs/).
- **Где живёт.** FastPanel на VPS `projectsflow.ru` (Azure Ubuntu 24.04).
  Код приложения: `/var/www/projectsflow/data/www/projectsflow.ru/`.
- **Статус.** В переходе: лендинг снесён, платформа строится в `client/` (UI) и `server/`
  (backend появился в Spec #2). Катим на прод по мере готовности: PR → merge в `main` → автодеплой.

## Стек

- **Node.js 22 LTS** (на сервере через nvm, см. `.nvmrc`).
- **Express 4** + **mysql2/promise** на бэке. ESM, TypeScript. (Сейчас бэк — пустой скелет.)
- **Vite + React 19 + TypeScript + Tailwind + shadcn/ui** на фронте.
  React-роутинг — `react-router-dom` v7. Состояние — React Context (без TanStack Query
  до прихода HTTP-слоя в Spec #2).
- **MariaDB 10.11** (совместима с MySQL 8). Кодировка `utf8mb4`.
- **PM2** для процесса на сервере (`ecosystem.config.cjs`).
- **nginx** (FastPanel, reverse proxy) проксирует домен → `127.0.0.1:4317`.

Next.js, NextAuth, RSC, Server Actions — **не используем**. Решение зафиксировано
в брейншторме (см. `docs/superpowers/specs/2026-05-14-platform-ui-skeleton-design.md`,
секция 1): чистая граница client↔server проще поддерживает Clean Architecture.

## Архитектура client/ (Clean Architecture)

Четыре слоя с **однонаправленными** зависимостями, плюс две поддерживающие папки:

```
client/src/
├── domain/         ← entities, value objects. 0 deps на React/HTTP/DOM
├── application/    ← ports (repository-interfaces) + use-cases. Зависит только от domain
├── infrastructure/ ← HTTP-адаптеры + DI-контейнер. Реализует порты
├── presentation/   ← React: layout, pages, hooks, theme, app/routes. НЕ знает про конкретные адаптеры
├── components/ui/  ← shadcn-примитивы (button, dropdown-menu и т.д.)
├── lib/            ← shared утилиты (cn helper)
└── styles/         ← globals.css (Tailwind + дизайн-токены)
```

Правила импорта (защищены `eslint-plugin-boundaries` в `client/eslint.config.js`):

| Слой | Импортирует из |
|---|---|
| `domain` | — |
| `application` | `domain` |
| `infrastructure` | `domain`, `application` |
| `presentation` | `domain`, `application`, `lib/`, `components/ui/` |

`presentation` НЕ импортирует из `infrastructure/http/*` напрямую — только через
DI-контейнер `infrastructure/di/container.tsx` (единственный мост).
Этот контекст устроен как singleton на уровне модуля.

При добавлении новой фичи: сначала domain, потом application (порт + use-case),
потом HTTP-реализация в infrastructure, потом UI. Не наоборот.

Mock-слоя больше нет: `infrastructure/mock/` удалён, контейнер целиком собран на
HTTP-репозиториях. Запрет на импорт `@/infrastructure/mock/*` в eslint оставлен как
страховка на случай, если моки вернутся.

## Структура и где что менять

- Новый shadcn-компонент → `npx shadcn@latest add <name>` (положит в `client/src/components/ui/`).
- Новая страница → компонент в `client/src/presentation/pages/`, маршрут в `presentation/app/routes.tsx`.
- Новый use-case → класс в `client/src/application/<feature>/<UseCase>.ts`, передать в `container.tsx`.
- Новый репозиторий → `infrastructure/http/Http<Name>Repository.ts`, реализует порт
  из `application/`, регистрируется в `container.tsx`.
- Дизайн-токены (цвета, скругления) — CSS-переменные в `client/src/styles/globals.css`,
  Tailwind-маппинг в `client/tailwind.config.ts`. Дизайн-система приложения «C4 плотный» (светлая —
  Notion, тёмная — C3): `docs/superpowers/specs/2026-10-10-redesign-c4-design.md`. Главная лендинга —
  чёрная система (`landing/DESIGN.md`: тексты в `landing/src/data/home.ts`, смоук `npm run test:landing`),
  журнал (`/blog`) — прежнее оформление.
  Цвет = смысл статуса (`approval`/`manual`/`done`/`primary`/`destructive`), тона проектов и людей —
  `lib/tone.ts` + `.pf-tone-*`/`.pf-tag`; палитру Tailwind (`violet-500`…) для смыслов не используем.
  Рамки — одна линия `border-border` без `/NN`; в комментариях и чате рамок нет (заливка); ESLint
  и смоук `visual-rules` это проверяют. Тёмная тема тёплая (hue 75), засечки — только крупные
  заголовки (`font-serif`). Подробно — «Обновление 2026-11-21» в начале спеки C4.
- CSS пишем по скиллу good-css (`.claude/skills/good-css`, `npx skills add vojtaholik/good-css`):
  цвета — тройки OKLCH (`--x: L% C H`, в коде `oklch(var(--x) / a)`, производные — `color-mix`);
  стороны — логические утилиты (`ms/me/ps/pe/start/end`, блочные `mbs/mbe/pbs/pbe/inset-bs/be/
  border-bs/be/rounded-bs/be` из плагина в tailwind.config), не `mt/pl/top/border-b`; движение
  (сдвиг, масштаб, вращение) — только под `motion-safe:`/`prefers-reduced-motion: no-preference`;
  `transition-all` не используем; размеры текста — шкала (`text-2xs` = 11px … `text-title`).
- Быстрые действия карточки задачи (удалить, выполнено, в работу, воркеру) — `TaskActionButton`
  (`.pf-task-action`: 24/14px на десктопе, 40/18px на телефоне, анимированные иконки). Уход карточки
  при «принять/выполнено» и «удалить» — `lib/taskExitFx` (`playTaskExit`, затем мутация; при ошибке
  `restore()`). Движение — по скиллу stageshow (`npx skills add benjitaylor/skills --skill stageshow`).
- Движение — по стандартам animations.dev (Emil Kowalski, `emilkowalski/skills`): интерфейс ≤300 мс
  (окна и листы до 500), только `transform`/`opacity`, размытие — не больше 2px и только на мелочи;
  частое (⌘K, навигация по списку с клавиатуры) — без анимации; JS-движение — Web Animations
  (поток композитора), не покадровый rAF. Выбор вкладки / сегмента / раздела — «жидкий» индикатор
  `useLiquidIndicator` (`lib/liquidIndicator`: пружины просчитаны в ключевые кадры transform; уже в
  `TabsList`, `SegmentedControl`, нижней навигации, «Мои / Все», чипах колонок, тумблере); счётчики —
  `RollingNumber`. Свой индикатор на `transition`/`layoutId` не заводим. `Button` сам меняет подпись
  и ширину, ожидание — проп `loading`; окна, меню, галочки, графики уже анимированы примитивами,
  тосты — родной анимацией Sonner. Бесконечных анимаций `box-shadow`/`filter` и `backdrop-blur` над
  прокруткой не заводим — перерисовка на каждом кадре. Поля ввода (ореол фокуса, подсветка подписи и
  иконки, покачивание при `aria-invalid`) и ручка нижнего листа (`MobileSheetHandle`: полоска →
  стрелка вниз при нажатии/свайпе) анимированы глобально — в компонентах не дублируем.
- Повторные чтения — `infrastructure/http/ReadCache.ts`: у ресурса два окна (`POLICIES`): `fresh` —
  из памяти без запроса, `keep` — экран сразу показывает известное (первый кадр — `peek…`
  репозиториев, чтения `…ForScreen`/`loadInboxOverview`), свежее грузится в фоне, и экран
  перечитывает по `useReadRefreshed`. Своя запись сбрасывает только то, что могла изменить
  (`WRITE_SCOPES`, не указанная — всё), realtime-события помечают устаревшим, не стирая. Один и тот же
  ответ отдаёт те же объекты (`memoByAnswer`) — их не мутируем. Новое «редко меняющееся» чтение —
  строка в `POLICIES`, а не свой кеш в хуке. «Входящие» читаются одним `GET /api/assignees/overview`;
  окно задачи начинает свои чтения при открытии (`prefetchWindow`), тяжёлое монтирует после первого
  кадра (`useAfterFirstFrame`). На сервере проверки прав в пределах одного GET-запроса запоминает
  `RequestMemo` (`requestMemoScope`), между запросами — ничего. Перечитать при возврате на вкладку —
  только `onTabReturn` (`lib/tabReturn`: один сигнал, после ≥15 с отсутствия), без голых
  `focus`/`visibilitychange`.
- Языки интерфейса — [client/i18n/README.md](client/i18n/README.md): тексты пишем по-русски, переводит сборка.
  Количество — только `plural(n, 'задача', 'задачи', 'задач')` из `@/lib/i18n/runtime`; строку-данные (сравнение, разбор,
  текст в общий комментарий) помечаем `i18n-ignore`; ошибки различаем по `name`/коду, не по тексту.
- Шрифты подключаются через `@fontsource-variable/*` в `main.tsx`, без CDN.
- `/llms.txt` (описание сайта для ИИ-помощников, llmstxt.org) — `landing/src/pages/llms.txt.ts`: собирается при
  сборке лендинга из `data/site.ts`, `data/pricing.ts`, `data/faq.ts` и коллекции блога; своего текста не содержит.
- IndexNow (Яндекс и Bing узнают об изменившихся страницах сразу после выкладки): ключ — файл
  `landing/public/<ключ>.txt`, job `indexnow` в `deploy.yml` передаёт список изменённых файлов выкладки в
  `scripts/submit-indexnow.mjs` (без зависимостей). Статья `landing/src/content/blog/*.md` → её адрес и `/blog/`;
  остальной `landing/` → главная и `/blog/`; кабинет и сервер ничего не шлют, доски `/p/…` — никогда. Всё вручную —
  `node scripts/submit-indexnow.mjs --all` (`--dry-run` — только показать). Тест — `node --test scripts/submit-indexnow.test.mjs`.
- Миграции БД — новый файл `db/00N_*.sql` (append-only, MariaDB-совместимый синтаксис).

## Переменные окружения

Файл `.env` (НЕ коммитим, шаблон — `.env.example`). Локально можно держать `.env-local`
(тоже в `.gitignore`): dev-скрипты читают оба файла, значения из `.env-local` приоритетнее.
Прод (PM2, CI) по-прежнему читает только `.env`.

| Переменная | Локально | На сервере |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` |
| `PORT` | `4317` | `4317` |
| `DB_HOST` / `DB_PORT` | `projectsflow.ru` / `3306` (если открыт remote TCP) | — |
| `DB_SOCKET` | — | `/run/mysqld/mysqld.sock` |

Если задан `DB_SOCKET` — код использует unix-сокет, игнорирует `DB_HOST/DB_PORT`.
Боевые значения в репозитории не храним: они у владельца (менеджер паролей, `.env.prod`,
GitHub Actions secrets). Какие переменные нужны — [docs/ONBOARDING.md](docs/ONBOARDING.md), раздел 1.

## npm-скрипты (из корня)

```bash
npm run dev          # одновременно client (Vite :5173) + server (tsx :4317)
npm run dev:client   # только Vite
npm run dev:server   # только Express
npm run build        # сборка обоих workspaces
npm run typecheck    # tsc --noEmit в client/
npm run lint         # eslint в client/
npm run db:migrate   # node scripts/migrate.mjs
npm run deploy       # node scripts/deploy.mjs
```

## Деплой

> **В прод — только через PR.** Прямые push в `main` запрещены, в том числе для AI-ассистентов.
> Работа идёт в отдельной ветке (`feat/…`, `fix/…`, `chore/…`) от свежего `origin/main`, затем открывается PR в `main`.
> Автономный канбан-воркер (`ralph-worker`) без лишних вопросов сам создаёт ветку задачи, пушит её, открывает PR, дожидается отсутствия конфликтов (`mergeable == true`) и зелёных CI-проверок (`checks.yml`), после чего **автоматически мержит PR в `main`** и возвращает локальный checkout на свежий `main`. В интерактивных сессиях merge делается после зелёных проверок по согласию владельца.

- **PR в `main`** → `.github/workflows/checks.yml`: typecheck, lint, тесты клиента, серверные и
  MCP-тесты, сборка клиента/лендинга/сервера, смоук-тесты интерфейса (`e2e/smoke`) и главной
  (`e2e/landing`). Выкладки нет.
- **Merge в `main`** → `.github/workflows/deploy.yml`: те же проверки ещё раз (переиспользует
  `checks.yml`), и только при зелёном результате — сборка, выкладка на сервер, миграции,
  `pm2 startOrReload`. Красная проверка останавливает выкладку, прод остаётся на прошлой версии.
- Перед открытием PR прогоняй проверки локально: `npm run typecheck`, `npm run lint`,
  `npm run test:server`, `npm run build:client && npm run test:smoke`, при правке лендинга —
  `npm run build:landing && npm run test:landing`.
- Ручная выкладка (`npm run deploy`, «Run workflow» в Actions) — только в аварийной ситуации и
  только по явному указанию владельца. Подробности — [docs/ONBOARDING.md](docs/ONBOARDING.md), раздел 4.

## SSH / Git / доступы

Хост `projectsflow.ru`, юзер `projectsflow`. Порт `22` изнутри LAN, `50222` из интернета.
Bare repo: `/var/www/projectsflow/data/git/projectsflow.git`, ветка `main`.
Полные URL — [docs/ONBOARDING.md](docs/ONBOARDING.md). Пароли — только у владельца, в git их не пишем.

Workflow: `git fetch origin --prune` → актуализация веток и коммитов относительно `origin/main` → фича → ветка от свежего `origin/main` → PR в `main` → зелёные проверки → merge → автодеплой (см. «Деплой»).

- **Обязательный `git fetch` и актуализация веток:** перед началом любой работы, созданием новой ветки, коммитом или пушем обязательно выполняй `git fetch origin --prune`, обновляй локальную `main` (`git checkout main && git pull --ff-only origin main`) и ребейзь/мержи актуальный `origin/main` в рабочую ветку (`git rebase origin/main` или `git merge origin/main`), чтобы коммиты и ветки не отставали от удалённого репозитория.

## Ритуал коммита: sync с kanban-задачами через MCP

У ProjectsFlow есть свой MCP-сервер (`@projectsflow/mcp-server`) который даёт Claude Code
доступ к kanban-задачам проекта. **Если этот MCP подключён** (`pf_list_projects` доступен в
твоих tool'ах) — следуй ритуалу ниже, когда юзер просит «сделай и закоммить».

**Перед `git commit`:**

1. `pf_list_projects` → найди id текущего проекта (один раз за сессию; кешируй для себя).
2. `pf_list_tasks {projectId}` → прочитай открытые задачи (`status: todo` или `in_progress`).
3. Сопоставь staged diff + планируемый commit-message с заголовками/описаниями задач.
   - Если в commit-message юзер написал явный ID (`Closes PF-…`, `Refs #…`) — уважай его абсолютно.
   - Иначе — сам суди по содержанию.
4. **Не делай move молча.** Если нашёл одного разумного кандидата — спроси юзера через
   AskUserQuestion: «Похоже, это закрывает «\<title>» (id=\<short>). Привязать коммит и
   перенести в done?». Если кандидатов несколько или ни одного — просто скажи что не нашёл
   и коммить как обычно.

**После `git push`:**

5. `pf_link_commit_to_task {projectId, taskId, sha}` — server pull'ит коммит с GitHub и
   делает snapshot. Auto-transitions `todo → in_progress` на первом коммите задачи —
   отдельный `pf_move_task` для этого не нужен.
6. Если юзер подтвердил «перенести в done» — `pf_move_task {projectId, taskId, targetStatus: 'done'}`.

**Чего НЕ делай:**

- Не зови `pf_link_commit_to_task` ДО `git push` — sha ещё не на GitHub, server вернёт 404 GithubApiError.
- Не дёргай MCP-tool'ы для каждого мелкого fixup-коммита («typo», «format»). Один task ↔ один semantic-feature commit; для fixup'ов в той же фиче — просто коммить.
- Не двигай задачи в `done` без явного подтверждения. `todo → in_progress` происходит автоматически по `pf_link_commit_to_task`; в `done` — только когда юзер сказал.

См. `mcp-server/README.md` для полной справки по tool'ам.

**Agent-runner tools** (`pf_list_pending_agent_jobs`, `pf_claim_agent_job`,
`pf_complete_agent_job`) — используются slash-командой `/check-agent-queue` через
`/loop`-сессию (см. `docs/ONBOARDING.md` → § 6.5 «Agent runner локально»). Если ты
**обычная** интерактивная сессия (не запущенная в /loop через slash-command'у) — НЕ
трогай эти tool'ы. Они для автоматического agent runner'а, не для ручной работы.

## Комментирование задач по ходу разработки

MCP и агентский REST не передают задачи воркеру: создание по умолчанию — `backlog`,
создание в `todo` / `in_progress` / `awaiting_clarification` и перенос в `todo` запрещены.
Перенос в активный статус допустим лишь для уже переданной пользователем задачи
(`todo` / `in_progress` / `awaiting_clarification`). Агентский комментарий не возобновляет
работу, даже если содержит `ralph-answer` / `ralph-grillme-summary`. Запуск и повторная
постановка — явное действие пользователя в интерфейсе или Telegram.

Когда работаешь над kanban-задачей через MCP (т.е. знаешь её `taskId`), оставляй
комментарии через `pf_create_task_comment` на ключевых точках. Это превращает
карточку задачи в живой лог прогресса — юзер открывает её и видит контекст без
расспросов в чате.

**Когда комментировать:**

- **Старт работы** — «беру в работу, план: X, Y, Z». Один раз когда подхватил задачу.
- **Важное решение** — выбор между подходами, изменение scope, отказ от чего-то. Один comment с why.
- **Blocker** — нужны уточнения, отсутствуют доступы, конфликт с другой задачей. Тэгай `@displayName` владельца — придёт notification.
- **PR/коммит** — «PR #N открыт, ждёт review» или «закоммитил `<sha>`, переношу в done».
- **Завершение** — «готово, обратите внимание на …» если есть что подсветить.

**Когда НЕ комментировать:**

- Каждый мелкий шаг («читаю файл», «бегу typecheck») — это шум.
- Self-talk / размышления вслух — это для CoT, не для kanban.
- Дублирование того что и так в commit-message.

**Стиль:** короткие сообщения 1–3 строки, business-tone. Markdown разрешён. Если в
тексте упоминаешь файлы — используй markdown-ссылки `[path/to/file.ts:L42](path/to/file.ts#L42)`,
юзер увидит их кликабельными в UI.

`pf_get_task` всегда возвращает thread — читай его перед стартом работы, там могут
быть прошлые попытки или уточнения от юзера.

## Правила для AI-ассистентов

1. **Чистая архитектура — не ритуал.** Перед тем как добавить код в `presentation/`,
   проверь: не нужно ли сначала ввести use-case в `application/`? Это бесплатно и
   защищает от смешения слоёв. ESLint и так упадёт на нарушении импорта.
2. **`presentation` НЕ импортирует из `infrastructure/mock/*` или `infrastructure/http/*`** —
   только через `useContainer()`. Никогда не пиши `import { MockProjectRepository } from
   '@/infrastructure/mock/...'` в компоненте.
3. **shadcn-компоненты — наши, в `components/ui/`.** Можно править. Обновления опциональны.
4. **Не править nginx-конфиги** — этим занимается админ FastPanel.
5. **Миграции — append-only.** Не редактируй уже выкаченные `db/0*_*.sql`,
   делай новый файл. MariaDB не понимает `INSERT ... AS new ...` — только `VALUES(col)`.
6. **`.env` и любые пароли/токены — никогда не коммитим.** Шаблон — `.env.example`.
   Боевые значения хранит владелец (менеджер паролей, `.env.prod`, GitHub Actions secrets);
   в `docs/ONBOARDING.md` и других файлах репозитория — только имена переменных и плейсхолдеры.
7. **Кириллица.** Все пользовательские строки — на русском. Технические комментарии,
   код, переменные, типы — на английском.
8. **Не вводить новые большие зависимости** (Next.js, NextAuth, TanStack Query, MUI,
   Chakra и т.д.) без обсуждения. Текущий стек выбирался сознательно.
9. **Если есть ProjectsFlow MCP** — перед коммитом синкай с kanban-задачами по ритуалу
   выше. Не молча: всегда подтверждай move у юзера через AskUserQuestion.
10. **Актуализация git (`git fetch`):** всегда начинай работу, создание веток и подготовку коммита/PR с `git fetch origin --prune` и актуализации локальной `main` и рабочей ветки относительно `origin/main` (`git pull --ff-only origin main`, `git rebase origin/main`), чтобы коммиты и ветки никогда не отставали от удалённого репозитория.

## Codex-шлюз для других проектов (`/api/ai/text-jobs`, `/api/ai/image-jobs`)

Текст («упрости», «напиши пост») и картинки по подписке Codex для любых проектов: POST задачи
с account-токеном агента → long-poll результата. Исполняет Ralph (`ai-job-worker.ps1` → `Do-Text`,
image-api). Контракт, лимиты и примеры — [docs/codex-gateway.md](docs/codex-gateway.md).

## LLM: подписка ChatGPT по коду (модуль `llm`, db/157)

Все LLM-запросы платформы идут в GPT через одну подписку ChatGPT, которую админ подключает по
коду (админка → вкладка «ИИ»). Токены подписки живут только на сервере.

- **Слои:** `domain/llm/*` (LlmConnection с владельцем `platform|user` — личные подключения
  заложены, но входа в профиле пока нет), `application/llm/*` (порты, LlmAccessService — refresh
  строго по одному: refresh-токен одноразовый; LlmRouter — выбор подключения; LlmTextGenerator;
  LlmGateway; ServerExecutionPolicy + ServerQueueRunner), `infrastructure/llm/*` (вход по коду
  на auth.openai.com, транспорт к `chatgpt.com/backend-api/codex` — внутренний адрес Codex, весь
  доступ к нему только тут), `presentation/llm/*`.
- **Короткие задания на сервере:** очереди из `llm_settings.server_queues` (`ai_prompt`,
  `ai_conversation`, `monitoring`, `commit_sync`) сервер забирает сам, без отката на диспетчера:
  при недоступной подписке задание сразу завершается ошибкой. Исполнители
  `application/<очередь>/Run*WithLlm.ts`, промпты перенесены из `C:\www\ralph\prompts` дословно
  (`application/<очередь>/prompts/*.ts`). Режим `assistant` кнопок AI остаётся воркерам продуктов,
  `studio_edit` закрывает job визуального редактора (site-editor-worker Ralph). Очереди
  `monitoring` и `commit_sync` сервер берёт целиком: их списки для диспетчера отвечают
  `serverOwned: true`, и Ralph опрашивает их раз в 5 минут вместо каждых нескольких секунд.
- **Шлюз для Ralph:** `POST /api/agent/projects/:id/llm/v1/responses` (и `/api/agent/llm/v1/…`)
  — Responses API для `codex exec` (свой model_provider, Bearer = токен воркера). Смонтирован ДО
  общего `express.json`: codex шлёт всю историю сессии. Заголовки от Ralph: `x-pf-model` —
  настоящая модель (codex запускается с моделью классического формата, чтобы вызовы команд
  приходили обычными функциями), `x-pf-workspace-root` — рабочая папка воркера (URL-кодировка).
  Вызов `exec_command` с `workdir` вне папки или с чужой `shell` шлюз подменяет в потоке ответа
  несуществующим инструментом `blocked_by_projectsflow__…` — codex его не исполняет
  (`application/llm/workspaceToolCallPolicy.ts`, `infrastructure/llm/sse.ts`).
- **Короткие задания Ralph:** `POST /api/agent[/projects/:id]/llm/v1/generate`
  (`{ input, instructions?, tier?, reasoningEffort?, timeoutSec? }` → `{ text, model, usage, costUsd }`)
  — триаж, готовность задачи, черновики правок сайта; клиент — `C:\www\ralph\llm-client.psm1`.
- **Учёт:** «API-эквивалент» по ценам GPT из `domain/usage/pricing.ts`.
- **Env:** `LLM_TOKEN_KEY` (шифрование токенов), `OPENAI_HTTP_PROXY` (иначе прокси Telegram),
  `LLM_SERVER_CONCURRENCY`.

## LIVE-вкладка задачи (стрим действий Ralph-воркера)

LIVE — единый чат задачи: человеческие комментарии и события всех запусков показываются
по времени. Новый запуск продолжает ленту автоматически; переключать попытку для этого
не нужно. `useTaskLiveTimeline` совмещает REST-историю, SSE и восстановление через опрос.
На карточках доски и «Входящих» используется общий `WorkerActivityBadge`: начальное
состояние берётся из `GET /api/projects/:projectId/live/running` с проверкой `read_project`,
затем обновляется по realtime и при восстановлении соединения. Не заменять фактическую
активность воркера проверкой одного статуса задачи. Регрессии чата, индикатора, фото на
стартовом экране и Enter/Shift+Enter проверяются отдельным шагом CI перед деплоем.

Переход из уведомления к комментарию проверяется целиком: `useNotificationStream` и
`useNotificationActions` строят прямую ссылку через `notificationTaskTarget`,
`TaskDetailPage` передаёт якорь и ключ навигации в `TaskDrawer`, тот открывает
«Обсуждение» и подсвечивает комментарий. Изолированная локальная правка или ручная
замена сборки не сохраняет поведение для следующего деплоя: все части должны быть
закоммичены в каноническую ветку. Патчи локального Ralph: `docs/ralph-runtime-fixes/`.

Cursor-style лента действий воркера (`claude -p`) в реальном времени + replay при переоткрытии.
Сервер (Clean Arch, зеркало file-sync):

- **Данные:** миграция `db/053_live_sessions.sql` — таблица `live_sessions` (метаданные/статус/
  base_seq/стоимость/HEAD'ы) + nullable `task_progress_events.session_id`. События переиспользуют
  ту же append-only `task_progress_events` (UNIQUE(task_id, seq), идемпотентность через `ER_DUP_ENTRY`).
  Финальный git-дифф — это события `kind='file_diff'`/`diff_summary`, не отдельная таблица.
- **Слои:** `domain/live/{LiveSession,LiveEvent,LiveFileDiff,errors}`, `application/live/{LiveRepository(port),
  LiveService}`, `infrastructure/repositories/DrizzleLiveRepository` (`parseJsonCol`, DECIMAL/BIGINT → `Number()`),
  `infrastructure/realtime/LiveEventHub` (task-scoped firehose, зеркало `RealtimeHub`),
  `presentation/live/{agentRoutes,routes}`.
- **Ingest (Bearer, `requireDispatcherAccess`)** под `/api/agent`: `POST .../tasks/:t/live/sessions`,
  `.../sessions/:s/events` (батч ≤64), `.../sessions/:s/finish`.
- **Read (cookie, `requireProjectAccess('read_project')`)** под `/api/projects`:
  `GET .../live/sessions`, `.../sessions/:s/events?afterSeq=&limit=`, `.../sessions/:s/file-diffs`,
  `.../sessions/:s/stream` (SSE: replay из БД `seq>afterSeq` → subscribe `LiveEventHub(taskId)`;
  `event: live`/`live_end`; гейт доступа ДО `writeHead`; 410 если сессия завершилась >5 мин назад).
- **Realtime-бейдж 🔴:** `RealtimeEvent` union `live_session_changed`; `ProjectEventBroadcaster.broadcastLiveSessionChanged`
  фанаутит участникам на start/finish (лёгкое событие — НЕ firehose; полная лента только в открытую SSE-вкладку).
- **Startup-sweep:** `liveService.sweepStaleRunning()` переводит зависшие `running` (процесс упал) → `timeout`.
- Wiring — `index.ts` (`liveEventHub`/`liveService`), mounts — `presentation/http.ts`.

## Правка мобильной вёрстки / PWA под iPhone (standalone)

Сайт закрепляют как PWA на iPhone (`manifest.webmanifest` → `display: standalone`). В этом
режиме появляются safe-area-инсеты (вырез/home-indicator). Правила, чтобы вёрстка не «съезжала»:

- **`viewport-fit=cover`** уже стоит в `client/index.html` — без него `env(safe-area-inset-*)`
  всегда `0`. Safe-area доступна как `env(safe-area-inset-top|bottom|left|right)`.
- **НИКОГДА не сочетай фиксированную высоту (`h-14`, `h-12`…) с `pb-[env(safe-area-inset-*)]`
  на одном элементе.** При глобальном `box-sizing: border-box` (Tailwind) паддинг съедает
  высоту изнутри и контент поджимается — особенно нижний таб-бар над home-indicator (инсет
  ~34px «откусывает» от 56px бара, иконки обрезаются). Используй `min-h-*` + паддинг (высота
  растёт ПОД safe-area), а не `h-*`.
- Высота вьюпорта — `h-dvh`/`dvh`, не `vh` (на iOS `vh` не учитывает динамические бары Safari).
- Плавающие элементы над нижним таб-баром поднимай на
  `bottom-[calc(4.5rem_+_env(safe-area-inset-bottom))]` (паттерн уже в `TaskComposer`/`BulkActionBar`).
- Ширины адаптивной вёрстки вяжи на `vw`/`min-w-0`/`max-w-*`, а не на фикс-px — тогда работает
  и на экранах уже iPhone XS (≤375px) вплоть до 320px. Десктоп-поведение — под брейкпоинтом `sm:`.
- Проверять в Safari → «Добавить на экран Домой» (реальный standalone) ИЛИ DevTools responsive
  на 320/375/414px. Помни про нижний инсет ~34px на моделях с home-indicator.

## Типовые проблемы

| Симптом | Решение |
| --- | --- |
| ESLint падает с `Dependency not allowed` | нарушено правило слоёв. См. секцию «Архитектура client/». |
| `Cannot find module '@/...'` в TS | проверь `client/tsconfig.app.json` → `paths` и `client/vite.config.ts` → `resolve.alias`. |
| `Access denied ... @'127.0.0.1'` на сервере | юзер ходит только через сокет — в `.env` нужен `DB_SOCKET=/run/mysqld/mysqld.sock`. |
| PM2 не видит env-переменные | `ecosystem.config.cjs` использует `--env-file=.env`. Убедись, что `.env` лежит в `DEPLOY_PATH`. |
| 502 от nginx | `pm2 ls` на сервере → если процесс мёртв, `pm2 logs projectsflow` покажет причину. |
| Тёмная тема мерцает белым на загрузке | проверь блокирующий FOUC-скрипт в `client/index.html` (выполняется до React). |
| Telegram-бот молчит, в `projectsflow.err-0.log` — `[tg-poller] getUpdates failed … Proxy response (403)` | прокси режет `*.telegram.org` по имени хоста. `TELEGRAM_PROXY_CONNECT_HOST=149.154.167.220` в `.env` + `pm2 reload projectsflow` (туннель к IP, Host/SNI — домен) или другой прокси. |


## Работа с Git: обязательный `git fetch` и актуализация коммитов и веток

- **Перед началом любой работы в git-репозитории (и в начале сессии):** обязательно выполняй `git fetch --all --prune`, проверяй статус веток и свежие коммиты (`git status -sb`, `git branch -vv`, `git log --oneline -n 5 HEAD..origin/main` или `origin/master`) и актуализируй локальную ветку (`git pull --rebase --autostash`), чтобы никогда не работать поверх устаревшей ревизии и не создавать конфликтов с удалёнными коммитами и CI/CD.
- **Новые ветки** создавай только от актуального состояния `origin/main` (`origin/master`).

## Плановый поиск визуальных багов (рутина) — сливать до и после

Ежедневная рутина ищет баги с визуальным подтверждением по очереди scanflow → ProjectsFlow →
OrdersFlow → yesbeatru (коммиты «Плановый прогон поиска багов с визуальным подтверждением…»).
Решение владельца 07.11.2026: исправления рутины не должны зависать неслитыми (31.10 PR #526
yesbeatru провисел 4 дня, баг на проде оставался).

**До начала новой работы** (в каждом из четырёх репозиториев, не только в проекте дня):
1. Найти открытые PR прошлых заходов рутины: `gh api -X GET search/issues -f q='repo:djdes/<repo> is:pr is:open'`,
   свои — по ветке `ccr-*` и/или тексту «Плановый прогон» в коммитах. Чужие PR (другие сессии,
   Dependabot, фичи людей) не трогать.
2. Проверить: нет конфликта с базовой веткой, CI зелёный, правка всё ещё нужна (код не переписан
   иначе), сборка/типы проходят. Конфликт — влить базовую ветку и разрешить; правка устарела —
   закрыть PR с объяснением.
3. Слить и проверить, что выкладка прошла (см. «Выкладка» ниже). Только потом искать новые баги.

**По завершению прогона** — PR тоже сливается сразу (не ждать владельца), после зелёных проверок,
и проверяется успешная выкладка. Не прошла — чинить в том же прогоне или явно сообщить в уведомлении.

**Выкладка здесь:** PR в `main` → дождаться зелёного `checks.yml` → слияние → «Deploy to projectsflow.ru» (повторяет проверки). Это и есть согласие владельца на слияние для рутины (раздел «Деплой»).

# Переводы интерфейса

Тексты в исходниках пишем по-русски, как раньше. При сборке `vitePlugin.ts` сам находит русские строки
и подставляет поиск по словарю выбранного языка; русским пользователям словарь не нужен и не загружается.

- **Словари:** `catalogs/<язык>.json`, ключ — русский текст. Нет перевода — показываем английский, нет и его —
  русский. В переключателе только языки, у которых есть файл.
- **Значения:** `Удалить ${n} из ${m}` → `Удалить {0} из {1}`; в переводе их можно переставлять.
- **Числа:** только `plural(n, 'задача', 'задачи', 'задач')` из `@/lib/i18n/runtime`, три формы — строками в вызове.
- **Даты и числа:** `'ru-RU'` в `Intl.*` и `toLocale…String` при сборке заменяется на язык интерфейса.
- **Не переводить строку-данные** (сравнение, разбор): комментарий `i18n-ignore` на строке или над ней,
  `i18n-ignore-file` — весь файл. Админка (`components/admin`) не переводится.
- **Ошибки сервера** приходят готовым русским текстом: ключ `Текст ⟨server⟩`, подставляет `HttpError`.
- **Одно слово, разный смысл:** комментарий `i18n-context: worker role` там же; ключ станет `Исполнитель ⟨worker role⟩`.
- **Выбор языка:** `lib/i18n/choice.ts` (браузер) + `users.locale` (аккаунт). Смена перезагружает страницу.

## Ручные команды (`cli.ts`)

```bash
npm run i18n -w @projectsflow/client -- status              # сколько переведено
npm run i18n -w @projectsflow/client -- missing de <папка>  # непереведённое пакетами 1.json, 2.json…
npm run i18n -w @projectsflow/client -- merge de <папка>    # забрать ответы 1.out.json… с проверкой
npm run i18n -w @projectsflow/client -- check               # значения, формы чисел, совпадения id
npm run i18n -w @projectsflow/client -- prune               # убрать переводы исчезнувших текстов
```

Новый язык: добавить код в `client/src/lib/i18n/locales.ts` и `server/src/domain/user/locales.ts`, затем `missing` → `merge` или `translate.ts <код>`.

## Автоперевод дельты (`translate.ts`)

Скрипт `client/i18n/translate.ts` переводит только отсутствующие (новые или изменённые) ключи через
Codex-шлюз ProjectsFlow (`POST /api/ai/text-jobs`, long-poll `GET /api/ai/text-jobs/:id?wait=55`, см. `docs/codex-gateway.md`).

```bash
# Машиночитаемый статус покрытия по существующим словарям (работает без токена)
node --import tsx client/i18n/translate.ts --status-json

# Доперевести только дельту во всех существующих catalogs/*.json (en идёт первым)
CODEX_GATEWAY_TOKEN=... node --import tsx client/i18n/translate.ts --existing

# То же самое с предварительной очисткой устаревших ключей
CODEX_GATEWAY_TOKEN=... node --import tsx client/i18n/translate.ts --existing --prune

# Перевести конкретные языки (можно передать токен файлом)
CODEX_GATEWAY_TOKEN_FILE=/path/to/token node --import tsx client/i18n/translate.ts de fr
```

Особенности работы `translate.ts`:

- **Режим `--existing` (по умолчанию):** просматривает только уже существующие файлы `catalogs/*.json`,
  пропускает уже переведённые ключи и никогда не записывает пустой словарь.
- **Сначала `en`:** если в `en.json` есть непереведённые ключи, английский переводится первым,
  чтобы остальные языки сразу получили актуальный английский референс.
- **Проверка качества (`wrong`):** каждый перевод проходит `problem()` (плейсхолдеры `{0}`, служебные
  маркеры `<!-- … -->`, CLDR-формы множественного числа), а также проверки на утечку подсказок `⟨…⟩`,
  оставшуюся кириллицу в некириллических локалях и чужие буквы/алфавиты.
- **Повтор хвостов:** отклонённые или пропущенные строки автоматически переотправляются малыми пакетами
  с указанием причины отклонения.
- **Переменные окружения:** `CODEX_GATEWAY_TOKEN` или `CODEX_GATEWAY_TOKEN_FILE` (приоритетнее),
  опционально `CODEX_GATEWAY_URL` (по умолчанию `https://projectsflow.ru/api`).

## CI-автоперевод на PR (`.github/workflows/i18n-delta.yml`)

Workflow запускается на PR в `main` при изменениях в `client/src/**` или `server/src/**`, а также вручную
через `workflow_dispatch` (параметр `locales`: `existing` по умолчанию, `all` или список кодов через запятую).

1. Сначала выполняется `node --import tsx client/i18n/translate.ts --status-json`: если `totalMissing === 0`,
   джоб завершается за несколько секунд без обращений к шлюзу.
2. Если появились новые ключи, PR открыт из этого же репозитория и задан секрет `CODEX_GATEWAY_TOKEN`,
   workflow запускает `translate.ts --existing`, проверяет словари командой
   `npm run i18n -w @projectsflow/client -- check` и пушит коммит `chore(i18n): auto-translate delta strings`
   в ветку PR (без `[skip ci]`, чтобы `checks.yml` провалидировал правку; зацикливание отсекается проверкой
   актора `github-actions[bot]` и префикса сообщения коммита).
3. Если секрет `CODEX_GATEWAY_TOKEN` не задан или PR пришёл из форка, workflow не падает, а пишет таблицу
   недостающих ключей по словарям в `$GITHUB_STEP_SUMMARY`.

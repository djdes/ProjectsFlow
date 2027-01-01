# Codex-шлюз: текст и картинки по подписке для любых проектов

Любой проект (сайт, бот, скрипт, ИИ-агент в другом репозитории) может отдать ProjectsFlow
задачу «упрости текст», «напиши пост», «сократи», «переведи» или «нарисуй картинку». Исполняет
её диспетчер Ralph локальным `codex exec` по подписке ChatGPT — без платных API-ключей OpenAI.

```
проект ──POST──▶ projectsflow.ru (очередь) ◀──claim/complete── Ralph (codex exec, подписка)
   ▲                                                                   │
   └──────────── GET …?wait=25 (long-poll) ◀──── результат ────────────┘
```

## Доступ

- **Адрес:** `https://projectsflow.ru/api`
- **Авторизация:** `Authorization: Bearer <токен агента>` со scope `account`
  (Профиль → «Доступ для агентов» → «Создать токен»). Проектный токен получит 403.
- **Кто может отправлять задачи:** администраторы ProjectsFlow, аккаунты, созданные до 28.12.2026
  (00:00 UTC), и аккаунты из переменной сервера `LLM_GATEWAY_USER_IDS`. Остальные получат 403
  `ai_gateway_forbidden`; их id пишется в лог.
- ⚠ Account-токен видит credentials всех проектов своего аккаунта. Для чужих проектов
  заводите отдельный служебный аккаунт без проектов и выдавайте его токен — тогда утечка
  токена из `.env` проекта ничего, кроме шлюза, не открывает.
- В проекте храните как `CODEX_GATEWAY_URL` / `CODEX_GATEWAY_TOKEN` в `.env`, не в коде.

## Текст — `/api/ai/text-jobs`

```http
POST /api/ai/text-jobs
Content-Type: application/json

{ "instructions": "Перепиши проще, до 600 символов, для владельца ресторана",
  "input": "Исходный текст…" }
```

| Поле | Обязательно | Лимит | Смысл |
|---|---|---|---|
| `input` | да | 1..100 000 символов | текст для обработки; без `instructions` — сам запрос («Напиши пост про …») |
| `instructions` | нет | до 20 000 символов | что сделать с `input` |
| `images` | нет | до 8 штук, base64 до 1 500 000 символов каждая | картинки к запросу: `[{ "mime": "image/jpeg" \| "image/png" \| "image/webp", "data": "<base64 без data:-префикса>" }]` — модель их видит (кадры видео, скриншоты) |

С картинками тело может весить до 14 МБ. Ответ — по-прежнему текст: нужен вердикт — опишите
JSON-формат в `instructions`.

Ответ `202 { id, status: "queued", createdAt }`.

```http
GET /api/ai/text-jobs/{id}?wait=25      # ждёт до wait секунд (0..60)
```

Всегда `200 { id, status, text, error, createdAt, finishedAt }`. `status`: `queued` → `running` →
`succeeded` (в `text` готовый результат) | `failed` | `cancelled` (`error` — причина).
Повторяйте GET, пока статус не станет терминальным; обычно ответ готов за 10–40 секунд.

Модель отвечает только итоговым текстом — без «Конечно, вот ваш пост:» и без обёртки в
code block, если инструкция сама не просит код. Нужен JSON — опишите формат в `instructions`
и разберите `text` у себя.

**Лимиты и сбои:** 300 задач в час на аккаунт (`429`). Если диспетчер не запущен, задача ждёт
и через 15 минут получает `cancelled` (`dispatcher_timeout`) — ставьте свой таймаут клиента
(рекомендуется 5 минут) и не держите пользователя в ожидании дольше.

| Код | Причина |
|---|---|
| 400 | неверное тело (пустой `input`, лишние поля, превышен лимит) |
| 401 / 403 | нет токена / токен не account-scope / аккаунту не открыт доступ |
| 404 | задачи нет или она чужая |
| 429 | лимит 300 в час или 60 в минуту |
| 503 | на сервере не настроен диспетчер по умолчанию |

## Картинки — `/api/ai/image-jobs`

```http
POST /api/ai/image-jobs            multipart/form-data: prompt (≤8000), width, height (256..4096),
                                   images[] — до 8 референсов PNG/JPEG по 6 МБ
GET  /api/ai/image-jobs/{id}       { id, status, error, imageUrl }
GET  /api/ai/image-jobs/{id}/image PNG, когда status = succeeded
GET  /api/ai/image-jobs/quota      { active, remaining, releaseAfterSeconds[] }
```

Лимиты задаются `IMAGE_GEN_MAX_ACTIVE` и `IMAGE_GEN_DAILY_LIMIT`, плюс не больше 10 запусков в минуту.

## Примеры

**curl**

```bash
ID=$(curl -s -X POST "$CODEX_GATEWAY_URL/ai/text-jobs" \
  -H "Authorization: Bearer $CODEX_GATEWAY_TOKEN" -H 'Content-Type: application/json' \
  -d '{"instructions":"Упрости","input":"Сложный текст"}' | jq -r .id)
curl -s "$CODEX_GATEWAY_URL/ai/text-jobs/$ID?wait=60" -H "Authorization: Bearer $CODEX_GATEWAY_TOKEN"
```

**TypeScript (Node 18+)**

```ts
export async function codexText(input: string, instructions?: string, timeoutMs = 300_000): Promise<string> {
  const base = process.env.CODEX_GATEWAY_URL ?? 'https://projectsflow.ru/api';
  const headers = { Authorization: `Bearer ${process.env.CODEX_GATEWAY_TOKEN}`, 'Content-Type': 'application/json' };
  const created = await fetch(`${base}/ai/text-jobs`, { method: 'POST', headers, body: JSON.stringify({ input, instructions }) });
  if (created.status !== 202) throw new Error(`codex-gateway: POST ${created.status} ${await created.text()}`);
  const { id } = await created.json() as { id: string };
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${base}/ai/text-jobs/${id}?wait=55`, { headers });
    if (!res.ok) throw new Error(`codex-gateway: GET ${res.status}`);
    const job = await res.json() as { status: string; text: string | null; error: string | null };
    if (job.status === 'succeeded' && job.text) return job.text;
    if (job.status === 'failed' || job.status === 'cancelled') throw new Error(`codex-gateway: ${job.status} ${job.error}`);
  }
  throw new Error(`codex-gateway: timeout, job ${id}`);
}
```

## Как устроено внутри

- Очередь — таблица `ai_prompt_jobs`, `mode = 'text'` (db/180), `input_text` — JSON-конверт
  `{ v: 1, instructions, input }`, с картинками — `{ v: 2, instructions, input, images }`
  (воркер пишет их файлами во временную папку прогона и передаёт `codex exec -i`). Маршрут — [server/src/presentation/ai-text/routes.ts](../server/src/presentation/ai-text/routes.ts).
- Диспетчер по умолчанию (`AI_PROMPT_DEFAULT_DISPATCHER_EMAIL`) — аккаунт Ralph. Ralph берёт
  все не-`assistant` job'ы и запускает `ai-job-worker.ps1` на каждую задачу; ветка `Do-Text`
  разбирает конверт и вызывает `Invoke-PfLlmText` (`llm-client.psm1` → локальный `codex exec`,
  модель и effort — из `config.local.json` Ralph). Сервер такие job'ы сам не исполняет.
- Зависшие text-job'ы снимает `AiPromptJobCleanup` через 15 минут, завершённые хранятся 7 дней.

## Быстрая очередь Ralph

Параметры `consumer=ralph&protocol=2` на чтении очереди включают сортировку перед ограничением размера страницы. Сначала идут задания, которые ждут минуту и дольше, в порядке поступления. Затем ответы клиентам (`review`, `reviews`, `review-reply`, `mail-reply`, `auto-reply`, `support-reply`), обычные операции и фоновые (`analysis`, `analytics`, `batch`, `import`, `report`, `summary`). Группу определяет сервер. Поля `queued` и `oldestMs` относятся ко всей доступной очереди до отсечения страницы. Серверные операции и задания ассистентов продуктов исключены.

Привязку доверенных сайтов задаёт `RALPH_TEXT_SOURCES_JSON`. В ключах указывают внутренние идентификаторы записей интеграций, в значениях — `sourceId` и при необходимости `operation`. Содержимое ключей авторизации туда не помещают. Можно назвать выделенный токен `ralph/shop.example/review`. Если одобренной привязки нет, такая подпись получает префикс `token.` в источнике и операции и не меняет приоритет. Запросы со старыми именами работают как прежде. Пользовательский текст и заголовки сайтов не определяют приоритет.

`GET /api/agent/me/dispatch-signals` с токеном аккаунта возвращает `cursor` и темы `queue`, `tasks`, `kb`. Передавайте курсор в следующем GET. Ответ приходит при изменении или через 20 секунд. В одном процессе разрешены три ожидающих запроса на аккаунт. Сброс курсора вызывает повторную сверку. Доставка сигналов действует в памяти процесса. События других процессов и внешние изменения в GitHub могут обнаружиться только при очередной сверке. Сигнал не подтверждает права на проект и не заменяет проверку версий.

Захват с `X-Ralph-Protocol: 2` и `X-Ralph-Run` возвращает оставшееся время `remainingMs` от общего срока задания. При обрыве запроса захвата исходный исполнитель может до вызова модели прочитать свою попытку через `GET /api/agent/ai-prompt-jobs/:jobId/claimed` с тем же идентификатором запуска. Это не новый захват. Для проверки итогового статуса служит `GET /api/agent/ai-prompt-jobs/:jobId/receipt`. Повторно передать готовый результат можно только для совпадающих `jobId`, `runId` и `running`. Подтверждённое завершение, отмена или другая попытка закрывают возможность записи. Все эти операции идут в рамках прежних прав диспетчера.

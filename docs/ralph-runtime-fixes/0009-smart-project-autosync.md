# 0009 — Умный auto-sync проектов (сигнатура + интервал 1 мин)

## Контекст

Диспетчер Ralph (`C:\www\ralph\dispatch.ps1`) опрашивает состав назначенных ему
проектов в `Test-ProjectsChanged`, чтобы быстро подхватывать новые self-serve проекты
и изменения метаданных.

Ранее:
- проба вызывала полный `GET /api/agent/me/dispatched-projects`, который выполнял
  дополнительные запросы к задачам (N+1 по каждому проекту), AI-prompt-очереди и
  таблице автоматизации;
- интервал пробы по умолчанию (`$script:HourlySyncMinutes`) составлял 3 минуты.

## Что изменено

### Сервер ProjectsFlow

1. **Устранение N+1 в `ListMyDispatchedProjects`**
   - В порт `TaskRepository` добавлен батч-метод `countOpenByProjectIds(projectIds)`,
     реализованный в `DrizzleTaskRepository` одним SQL-запросом
     `SELECT project_id, COUNT(*) ... WHERE project_id IN (...) AND deleted_at IS NULL AND status IN ('todo', 'in_progress', 'awaiting_clarification') GROUP BY project_id`.
   - `GET /api/agent/me/dispatched-projects` также возвращает поле `signature` — ту же
     детерминированную SHA-256 сигнатуру состава проектов, чтобы диспетчер получал
     базовое значение сразу после полного `Sync-ProjectsFromApi` без лишнего запроса.

2. **Сверхлёгкий эндпоинт `GET /api/agent/me/dispatched-projects/signature`**
   - Use-case `GetDispatchedProjectsSignature` выполняет ровно один SQL-запрос
     `projects.listDispatchedByUser(currentUserId)` — без запросов к задачам,
     AI-очередям и автоматизации.
   - Вычисляет детерминированную SHA-256 сигнатуру по отсортированным по `id`
     метаданным проектов (`id`, `name`, `status`, `gitRepoUrl`, `kbKind`,
     `kbRepoFullName`, `appRepoFullName`, `updatedAt`, `multiTaskWorker`).
   - Возвращает `{ signature, count, projects: [{ id, name, updatedAt, gitRepoUrl, hasKb }] }`.

### Патч диспетчера (`0009-smart-project-autosync.patch`)

- `Test-ProjectsChanged` вызывает `GET /api/agent/me/dispatched-projects/signature`
  и сравнивает `signature` с `$script:LastProjectsServerSignature`.
- При HTTP 404 (старый сервер без `/signature`) автоматически переключается на
  legacy-путь `GET /api/agent/me/dispatched-projects` + `Get-ProjectsSignature`
  и сбрасывает флаг недоступности при следующем полном sync.
- Дефолтный интервал пробы `$script:HourlySyncMinutes` снижен с **3 минут до 1 минуты**
  (переопределяется через `PF_HOURLY_SYNC_MINUTES`).
- Полный страховочный sync (`$script:FullSyncMinutes`, по умолчанию 30 минут) и
  кнопка «Синхронизировать» в дашборде работают без изменений.

## Применение в `C:\www\ralph`

> PowerShell-файлы сохраняются в UTF-8 с BOM. Применять патч и перезапускать диспетчер
> только когда нет активных воркеров.

```powershell
cd C:\www\ralph
git apply --check <path-to-repo>\docs\ralph-runtime-fixes\0009-smart-project-autosync.patch
git apply <path-to-repo>\docs\ralph-runtime-fixes\0009-smart-project-autosync.patch
```

Проверка отката:

```powershell
git apply --reverse --check <path-to-repo>\docs\ralph-runtime-fixes\0009-smart-project-autosync.patch
```

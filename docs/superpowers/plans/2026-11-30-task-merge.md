# Слияние задач-дублей — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** перетаскиванием карточки A на карточку B (удержание ~500 мс над серединой) и подтверждением в окне свести две задачи в одну: серверный ИИ пишет единый текст, затем сервер атомарно переносит в B комментарии, вложения и связи A, а A уходит в корзину.

**Architecture:** вариант «Б» из спеки: сначала ИИ, потом слияние. `prepare` проверяет права и занятость воркером и ставит job режима `merge` в очередь `ai_prompt`, которую исполняет только сервер. Браузер long-poll'ит job и показывает этапы на карточке. `commit` сам читает результат job и одной транзакцией в новом `DrizzleTaskMergeRepository` переносит данные.

**Tech Stack:** Express 4 + drizzle/mysql2 (MariaDB), zod, node:test через tsx; React 19, @dnd-kit/core, sonner, Tailwind.

**Spec:** `docs/superpowers/specs/2026-11-30-task-merge-design.md`

## Global Constraints

- Clean Architecture: domain → application → infrastructure → presentation. `presentation` клиента ходит в HTTP только через `infrastructure/di/container.tsx`.
- Миграции append-only: следующий номер `db/195_*.sql`, синтаксис MariaDB.
- Движение только `transform`/`opacity`, ≤300 мс, под `motion-safe:`. Без `transition-all`. Цвет = смысл: подсветка ошибки `destructive`, «раскрытая» цель `primary`. Рамки `border-border` без `/NN`.
- Тексты интерфейса — дословно как в спеке: «Объединить», «Отмена», «Диспетчер объединяет…», этапы «В очереди» / «Диспетчер пишет текст» / «Сохраняем», «Не удалось объединить задачи: <причина>», «Повторить», «Объединено с задачей «A»», «из задачи «A»», «Задача сейчас в работе у воркера», «Диспетчер не настроен».
- Удержание для слияния: 500 мс. Середина карточки: центральные 50 % её высоты. Ожидание диспетчера: 180 000 мс. Красная подсветка: 6000 мс или до клика.
- Job `merge` исполняет только сервер. Ralph его не видит и не забирает.
- Проверки перед PR: `npm run typecheck`, `npm run lint`, `npm run test:server`, `npm run test:client`, `npm run build:client && npm run test:smoke`.

## Review Focus

1. Пока шла загрузка, в A кто-то написал комментарий или прикрепил файл. Commit переносит и его (Task 5, тест `moves comments created after prepare`).
2. Пока шла загрузка, A или B удалили либо отдали воркеру. Commit отказывает, данные не трогаются, карточка красная (Task 6, тесты `rejects when source deleted meanwhile` и `rejects when target became worker-busy`).
3. Быстрый пролёт карточкой над другой — обычная перестановка, слияние не открывается (Task 9, тест `does not arm before 500ms` и `disarms when pointer leaves center`).
4. Поддельный `jobId` чужой пары или чужого пользователя. Commit отвечает 409 и ничего не меняет (Task 6, тест `rejects job for another pair`).
5. Перетаскивание карточки на саму себя или на карточку в режиме выделения либо read-only — без слияния (Task 9, тест `ignores the active card itself`; Task 10 — гейт по `selecting`/`readOnly`).

---

### Task 1: Миграция, режим `merge`, пометка у комментария

**Files:**
- Create: `db/195_task_merge.sql`
- Modify: `server/src/domain/ai-prompt/AiPromptJob.ts` (union + `AI_PROMPT_JOB_MODES`)
- Modify: `server/src/infrastructure/db/schema.ts` (`aiPromptJobs.mode` enum ~:1330, `taskComments` ~:1015)
- Modify: `server/src/domain/task/TaskComment.ts`, `server/src/application/task/TaskCommentRepository.ts` (`CreateTaskCommentInput`), Drizzle-маппер комментариев
- Modify: `client/src/domain/task/TaskComment.ts` (или где лежит тип комментария клиента) и его HTTP-маппинг

**Interfaces:**
- Produces: `AiPromptJobMode` содержит `'merge'`. `TaskComment.mergedFromTaskId: string | null`, `TaskComment.mergedFromLabel: string | null` (сервер и клиент; JSON-поля `mergedFromTaskId`, `mergedFromLabel`).

- [ ] **Step 1:** Написать `db/195_task_merge.sql` по образцу `db/180_ai_prompt_jobs_text_mode.sql`: `ALTER TABLE ai_prompt_jobs MODIFY COLUMN mode ENUM(<все текущие>, 'merge') ...` и `ALTER TABLE task_comments ADD COLUMN merged_from_task_id VARCHAR(36) NULL, ADD COLUMN merged_from_label VARCHAR(255) NULL`.
- [ ] **Step 2:** Отразить это в `schema.ts`, домене и мапперах; при чтении `null` по умолчанию.
- [ ] **Step 3:** `npm run typecheck && npm run test:server`. Ожидание: зелёное.
- [ ] **Step 4:** Commit `feat(db): режим merge и пометка перенесённого комментария`.

### Task 2: Чистая логика слияния (domain)

**Files:**
- Create: `server/src/domain/task/merge.ts`
- Test: `server/src/domain/task/merge.test.ts`

**Interfaces:**
- Produces:
  - `type MergeTaskSnapshot = { taskId: string; projectId: string; description: string; comments: readonly { author: string; body: string; createdAt: string }[] }`
  - `buildMergeJobInput(target: MergeTaskSnapshot, source: MergeTaskSnapshot): string` — JSON `{ v: 1, kind: 'task-merge', target, source }`.
  - `parseMergeJobInput(text: string): { targetTaskId: string; sourceTaskId: string } | null`
  - `parseMergeOutput(text: string): { title: string; description: string } | null` — допускает обёртку ```json, требует обе непустые строки.
  - `composeMergedDescription(out: { title: string; description: string }): string` → `title + '\n\n' + description` (без пустого описания — только title).
  - `mergeScalarFields(target: { deadline: string | null; priority: number | null }, source: same): { deadline: string | null; priority: number | null }` — более ранний срок, более высокий приоритет (сверить направление шкалы с `client/src/domain/task/priorityMeta.ts`), `null` проигрывает значению.
  - `isWorkerBusy(status: TaskStatus, hasRunningLiveSession: boolean): boolean` — true для `in_progress`, `awaiting_clarification` или при живой LIVE-сессии.

- [ ] **Step 1:** Тесты: `buildMergeJobInput` → `parseMergeJobInput` возвращает те же id. `parseMergeJobInput('{"v":1,"kind":"other"}') === null`. `parseMergeOutput('```json\n{"title":"T","description":"D"}\n```')` → `{title:'T',description:'D'}`. `parseMergeOutput('{"title":""}') === null`. `composeMergedDescription({title:'T',description:'D'}) === 'T\n\nD'`. `mergeScalarFields({deadline:'2026-12-05',priority:null},{deadline:'2026-12-01',priority:2}).deadline === '2026-12-01'`, `.priority === 2`. `isWorkerBusy('in_progress', false) === true`, `isWorkerBusy('todo', true) === true`, `isWorkerBusy('backlog', false) === false`.
- [ ] **Step 2:** `cd server && node --import tsx --test src/domain/task/merge.test.ts`. Ожидание: FAIL (нет модуля).
- [ ] **Step 3:** Реализовать функции.
- [ ] **Step 4:** Тот же прогон. Ожидание: PASS.
- [ ] **Step 5:** Commit `feat(task): чистая логика слияния задач`.

### Task 3: Серверный ИИ умеет `merge`, Ralph его не видит

**Files:**
- Create: `server/src/application/ai-prompt/prompts/mergePrompt.ts`
- Modify: `server/src/application/ai-prompt/RunAiPromptJobWithLlm.ts` (ветка в `execute`)
- Modify: `server/src/application/ai-prompt/aiPromptServerQueue.ts:8` (`SERVER_AI_PROMPT_MODES` += `'merge'`)
- Modify: `server/src/application/ai-prompt/ListPendingAiPromptJobs.ts`, `ClaimAiPromptJob.ts` (и SQL их репозитория) — исключить `mode = 'merge'` для agent-API
- Test: `server/src/application/ai-prompt/RunAiPromptJobWithLlm.test.ts`, тест на claim/list

**Interfaces:**
- Consumes: `parseMergeOutput` (Task 2).
- Produces: успешный job `merge` хранит в `improvedText` JSON `{"title":…,"description":…}`.

- [ ] **Step 1:** Тесты: job `mode:'merge'` с LLM-фейком, вернувшим `{"title":"T","description":"D"}`, завершается `ok` с этим JSON. Битый ответ завершает job ошибкой `merge_bad_json`. `ListPendingAiPromptJobs`/`ClaimAiPromptJob` не отдают job `merge` диспетчеру.
- [ ] **Step 2:** Прогон: FAIL.
- [ ] **Step 3:** `MERGE_PROMPT` — шаблон для `fillPromptTemplate` по спеке, раздел «Ответ диспетчера»: короткий заголовок-действие, описание со всеми фактами обеих задач без повторов, комментарии только как контекст, ответ строго JSON `{ title, description }`, язык — русский, если исходники на русском. Ветка `merge` в `execute` вызывает `this.generate(...)` с JSON-схемой `{title:string, description:string}` и тем же тиром, что у `improve`.
- [ ] **Step 4:** Прогон: PASS.
- [ ] **Step 5:** Commit `feat(ai): режим merge исполняет только сервер`.

### Task 4: `PrepareTaskMerge`

**Files:**
- Create: `server/src/application/task/PrepareTaskMerge.ts`
- Modify: `server/src/domain/task/errors.ts` (новые ошибки)
- Test: `server/src/application/task/PrepareTaskMerge.test.ts`

**Interfaces:**
- Consumes: `buildMergeJobInput`, `isWorkerBusy` (Task 2); `requireTaskModifyAccess` (`taskAuthorization.ts:125`); `EnqueueAiPromptJob`; `LiveRepository.listRunningTaskIds`; `TaskCommentRepository.listByTask`; `serverHandlesMode: (mode) => Promise<boolean>`.
- Produces:
  - `execute({ userId, targetProjectId, targetTaskId, sourceProjectId, sourceTaskId }): Promise<{ jobId: string }>`
  - Ошибки в `domain/task/errors.ts`: `TaskMergeSameTaskError`, `TaskMergeWorkerBusyError`, `TaskMergeJobMismatchError`, `TaskMergeNotReadyError`, `TaskMergeBadOutputError`.

- [ ] **Step 1:** Тесты: та же задача → `TaskMergeSameTaskError`. Нет прав на одну из двух → ошибка доступа из `requireTaskModifyAccess`. Источник `in_progress` → `TaskMergeWorkerBusyError`. `serverHandlesMode('merge') === false` → `AiPromptDispatcherNotConfiguredError` и enqueue не вызывается. Успех → enqueue получил `mode:'merge'`, `projectId: targetProjectId`, текст, из которого `parseMergeJobInput` достаёт оба id; ответ `{ jobId }`.
- [ ] **Step 2:** Прогон: FAIL.
- [ ] **Step 3:** Реализовать. Автор комментария в снимке — `displayName` владельца или `agentName`. Системные комментарии не включать.
- [ ] **Step 4:** Прогон: PASS.
- [ ] **Step 5:** Commit `feat(task): подготовка слияния ставит job диспетчеру`.

### Task 5: Атомарный перенос (`TaskMergeRepository`)

**Files:**
- Create: `server/src/application/task/TaskMergeRepository.ts` (порт)
- Create: `server/src/infrastructure/repositories/DrizzleTaskMergeRepository.ts` (рядом с `DrizzleTaskRepository`)
- Test: `server/src/infrastructure/repositories/DrizzleTaskMergeRepository.test.ts`, если у соседних Drizzle-репозиториев есть тесты на БД. Иначе логику покрывает Task 6, а здесь — ручная проверка на dev-БД (Step 4).

**Interfaces:**
- Produces:
  ```ts
  type ApplyTaskMergeInput = {
    targetTaskId: string; sourceTaskId: string; actorUserId: string;
    description: string; deadline: string | null; priority: number | null;
    sourceLabel: string;      // первая строка описания A, ≤255 символов
    systemCommentId: string;  // id для «Объединено с задачей «A»»
  };
  interface TaskMergeRepository { apply(input: ApplyTaskMergeInput): Promise<void> }
  ```
- Одна `db.transaction` (образец `DrizzleTaskRepository.deleteWithChildren` :463):
  1. `SELECT … FOR UPDATE` обеих задач; если любая удалена → бросить `TaskNotFoundError` (откат).
  2. B: `description`, `deadline`, `priority`; поля `originGroup*` скопировать из A, если у B `originGroupChatId IS NULL`.
  3. `task_comments` A → `task_id = B`, `merged_from_task_id = A`, `merged_from_label = sourceLabel`. Время не трогать.
  4. `task_attachments` A (и задачи, и комментариев) → `task_id = B`.
  5. `task_commits` A → B; дубли по `(taskId, sha)` удалить у A до переноса.
  6. Подзадачи: `UPDATE tasks SET parent_task_id = B WHERE parent_task_id = A`.
  7. `telegram_task_origins`: raw SQL `UPDATE … SET task_id = B WHERE task_id = A AND NOT EXISTS (… task_id = B)`, затем `DELETE … WHERE task_id = A`.
  8. Системный комментарий в B: `actorKind:'system'`, `body: 'Объединено с задачей «' + sourceLabel + '»'`, `ownerUserId: actorUserId`.
  9. A: `deleted_at = NOW()`, `deleted_by = actorUserId`.
  После коммита записать версии B (изменено описание) и A (удалена) тем же `taskVersionRecorder`, что использует `DrizzleTaskRepository` (`this.history.record`).

- [ ] **Step 1:** Написать порт и реализацию.
- [ ] **Step 2:** Если есть инфраструктура тестов на БД — тесты `moves comments created after prepare` (комментарий, созданный в A после подготовки, оказывается в B с `mergedFromTaskId = A`) и `rolls back when source deleted` (A удалена → ни одна строка не изменилась). Прогон: FAIL → реализация → PASS.
- [ ] **Step 3:** `npm run typecheck`.
- [ ] **Step 4:** Ручная проверка на dev-БД, если тестов на БД нет: две задачи с комментариями, вложением и подзадачей → `apply` → всё в B, A в корзине.
- [ ] **Step 5:** Commit `feat(task): атомарный перенос данных при слиянии`.

### Task 6: `CommitTaskMerge`

**Files:**
- Create: `server/src/application/task/CommitTaskMerge.ts`
- Test: `server/src/application/task/CommitTaskMerge.test.ts`

**Interfaces:**
- Consumes: `AiPromptJobRepository.getById`, `parseMergeJobInput`, `parseMergeOutput`, `composeMergedDescription`, `mergeScalarFields`, `isWorkerBusy` (Task 2), `TaskMergeRepository` (Task 5), `requireTaskModifyAccess`, `LiveRepository`.
- Produces: `execute({ userId, targetProjectId, targetTaskId, sourceProjectId, sourceTaskId, jobId }): Promise<Task>` — возвращает обновлённую B.

- [ ] **Step 1:** Тесты с фейками:
  - `rejects job for another pair` → job с другими id или `createdBy !== userId` → `TaskMergeJobMismatchError`, `apply` не вызван.
  - job `queued`/`running` → `TaskMergeNotReadyError`. job `failed` → `TaskMergeBadOutputError` с текстом ошибки job.
  - Битый `improvedText` → `TaskMergeBadOutputError`.
  - `rejects when source deleted meanwhile` → `getById(A) === null` → `TaskNotFoundError`, `apply` не вызван.
  - `rejects when target became worker-busy` → `TaskMergeWorkerBusyError`.
  - Успех → `apply` получил `description === 'T\n\nD'`, срок и приоритет по `mergeScalarFields`, `sourceLabel` = первая строка описания A.
- [ ] **Step 2:** Прогон: FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Прогон: PASS.
- [ ] **Step 5:** Commit `feat(task): применение слияния по результату диспетчера`.

### Task 7: Маршруты, ошибки, сборка

**Files:**
- Modify: `server/src/presentation/tasks/routes.ts` (`Deps` :63, новые маршруты рядом с `/:taskId/move` :462)
- Modify: `server/src/presentation/tasks/schemas.ts`
- Modify: `server/src/presentation/middleware/errorHandler.ts` (рядом с `TaskNotFoundError` :558)
- Modify: `server/src/index.ts` (`tasks:{…}` :3327; `serverHandlesAiPromptMode` :1182)
- Test: тест маршрутов, если у `tasks/routes` есть тестовый харнесс; иначе — в составе Task 6.

**Interfaces:**
- Produces HTTP:
  - `POST /api/projects/:projectId/tasks/:taskId/merge/prepare`, тело `{ sourceProjectId, sourceTaskId }` → `200 { jobId }`.
  - `POST /api/projects/:projectId/tasks/:taskId/merge/commit`, тело `{ sourceProjectId, sourceTaskId, jobId }` → `200 { task }`. После успеха — `notifyTaskChanged` для обоих проектов.
  - Коды ошибок: `TaskMergeSameTaskError` 400 `merge_same_task`; `TaskMergeWorkerBusyError` 409 `task_busy_worker` («Задача сейчас в работе у воркера»); `TaskMergeJobMismatchError` 409 `merge_job_mismatch`; `TaskMergeNotReadyError` 409 `merge_not_ready`; `TaskMergeBadOutputError` 422 `merge_bad_output`; `AiPromptDispatcherNotConfiguredError` — существующий маппинг, текст «Диспетчер не настроен».

- [ ] **Step 1:** Zod-схемы, маршруты, маппинг ошибок, проводка в `index.ts`.
- [ ] **Step 2:** `npm run typecheck && npm run test:server`. Ожидание: зелёное.
- [ ] **Step 3:** Commit `feat(api): маршруты слияния задач`.

### Task 8: Клиент — порт, HTTP, use-case `MergeTasks`

**Files:**
- Modify: `client/src/application/task/TaskRepository.ts:106`, `client/src/infrastructure/http/HttpTaskRepository.ts`
- Create: `client/src/application/task/MergeTasks.ts`
- Modify: `client/src/infrastructure/di/container.tsx` (:257 и workspace-копия :338)
- Test: `client/src/application/task/MergeTasks.test.ts`

**Interfaces:**
- Produces:
  - Порт: `prepareMerge(projectId, taskId, source: { projectId: string; taskId: string }): Promise<{ jobId: string }>`, `commitMerge(projectId, taskId, source, jobId: string): Promise<Task>`.
  - `type MergeStage = 'queued' | 'running' | 'saving'`.
  - `MergeTasks.execute(input: { target: { projectId; taskId }; source: { projectId; taskId } }, onStage: (s: MergeStage) => void): Promise<Task>` — prepare → цикл `aiPromptRepository.waitFor(jobId)` до `succeeded`/`failed`/`cancelled` с общим лимитом 180 000 мс → `onStage('saving')` → commit. `failed`/`cancelled` → `Error` с текстом ошибки job; лимит → `Error('Диспетчер не ответил вовремя')`.

- [ ] **Step 1:** Тесты с фейками портов: этапы идут `queued → running → saving` по статусам `waitFor`. Статус `failed` → ошибка, commit не вызван. Лимит (часы-фейк) → ошибка «Диспетчер не ответил вовремя».
- [ ] **Step 2:** `npm run test:client`: FAIL.
- [ ] **Step 3:** Реализовать, зарегистрировать в контейнере.
- [ ] **Step 4:** `npm run test:client`: PASS.
- [ ] **Step 5:** Commit `feat(client): use-case слияния задач`.

### Task 9: Детектор «удержал над серединой»

**Files:**
- Create: `client/src/lib/mergeHover.ts`
- Test: `client/src/lib/mergeHover.test.ts`

**Interfaces:**
- Produces:
  - `type CardHit = { taskId: string; rect: { top: number; height: number } }`
  - `createMergeHoverTracker(opts?: { holdMs?: number }): { update(hit: CardHit | null, pointerY: number, now: number): string | null; reset(): void }` — возвращает id «раскрытой» карточки или `null`. По умолчанию `holdMs = 500`. Середина — `top + 0.25h … top + 0.75h`. Смена карточки или выход из середины сбрасывает таймер.
  - `findCardUnderPointer(x: number, y: number, activeTaskId: string): CardHit | null` — через `document.elementsFromPoint`, ближайший предок с `data-merge-task-id`, кроме `activeTaskId`.

- [ ] **Step 1:** Тесты трекера: `does not arm before 500ms` (499 мс → `null`, 500 → id); `disarms when pointer leaves center`; смена карточки сбрасывает отсчёт; `ignores the active card itself` (для `findCardUnderPointer` — с фейковым `document.elementsFromPoint`).
- [ ] **Step 2:** Прогон: FAIL.
- [ ] **Step 3:** Реализовать.
- [ ] **Step 4:** Прогон: PASS.
- [ ] **Step 5:** Commit `feat(client): детектор удержания карточки для слияния`.

### Task 10: Окно, оверлей, хук и доска проекта

**Files:**
- Create: `client/src/presentation/components/tasks/merge/MergeConfirmDialog.tsx`
- Create: `client/src/presentation/components/tasks/merge/TaskMergeOverlay.tsx`
- Create: `client/src/presentation/hooks/useTaskMerge.ts`
- Modify: `client/src/presentation/components/tasks/KanbanCard.tsx` (`data-merge-task-id`, состояния armed/merging/failed), `KanbanBoard.tsx` (`handleDragMove` :900, `handleDragEnd` :908, `handleDragCancel` :1082), `client/src/styles/globals.css`

**Interfaces:**
- Consumes: `MergeTasks` (Task 8), `createMergeHoverTracker`, `findCardUnderPointer` (Task 9).
- Produces:
  - `useTaskMerge(): { stateOf(taskId): { kind: 'merging'; stage: MergeStage } | { kind: 'failed' } | null; hiddenSourceIds: ReadonlySet<string>; start(target: Task, source: Task): void; clearFailed(taskId): void }`. Ошибка → источник снова виден, цель `failed` на 6000 мс, `toast.error('Не удалось объединить задачи: ' + reason, { action: { label: 'Повторить', onClick: () => start(target, source) } })`. Успех → `useTasks` применяет новую B и убирает A.
  - `MergeConfirmDialog` props: `{ open; source: Task | null; target: Task | null; onConfirm(): void; onOpenChange(open: boolean): void }`. Две мини-карточки «A → B» (первая строка, проект, `commentCount`). Текст: «Диспетчер соберёт одну задачу из двух. Комментарии и вложения перейдут в «B», задача «A» уйдёт в корзину». Кнопки «Объединить», «Отмена». Собрать на тех же примитивах, что `ConfirmDeleteDialog`.
  - `TaskMergeOverlay` props: `{ stage: MergeStage }` — `Loader2` с `motion-safe:animate-spin`, «Диспетчер объединяет…» и подпись этапа.
  - CSS: `.pf-merge-armed` (рамка `primary`, под `motion-safe` `scale(1.03)`, 160 мс), `.pf-merge-failed` (рамка `destructive`), вливание источника — `transform`/`opacity` ≤300 мс.

- [ ] **Step 1:** `KanbanCard`: атрибут `data-merge-task-id={task.id}`, классы по `armed` / `stateOf`. Пока идёт слияние, `useSortable` отключён и быстрые действия скрыты. Клик по `failed` вызывает `clearFailed`.
- [ ] **Step 2:** `KanbanBoard`: в `handleDragMove` координаты указателя → `findCardUnderPointer` → `tracker.update` → state `mergeTargetId`. В `handleDragEnd`: если `mergeTargetId` есть и не `selecting`/`readOnly`, перестановку не выполнять. Если у A или B статус `in_progress`/`awaiting_clarification`, сразу показать ошибку «Задача сейчас в работе у воркера» (красная рамка и toast, без окна, как требует спека). Иначе открыть `MergeConfirmDialog`. `handleDragCancel` и старт перетаскивания вызывают `tracker.reset()`. Карточки из `hiddenSourceIds` не рендерить.
- [ ] **Step 3:** `npm run typecheck && npm run lint`. Ожидание: зелёное (в том числе правило рамок и `visual-rules`).
- [ ] **Step 4:** Ручная проверка в `npm run dev`: быстрый пролёт переставляет, удержание раскрывает цель, «Отмена» ничего не меняет, «Объединить» показывает этапы и даёт итоговую задачу; при выключенной серверной очереди — красная рамка и toast «Диспетчер не настроен» с «Повторить».
- [ ] **Step 5:** Commit `feat(board): слияние задач перетаскиванием на доске проекта`.

### Task 11: «Входящие» (`AssignedToMeBlock`)

**Files:**
- Modify: `client/src/presentation/components/tasks/AssignedToMeBlock.tsx` (карточка `useDraggable` :4193, `handleDragEnd` :1682, `DndContext` :2959)

**Interfaces:**
- Consumes: всё из Task 9–10.

- [ ] **Step 1:** Карточке добавить `data-merge-task-id`, состояния и оверлей, как в Task 10. В `DndContext` добавить `onDragMove` с тем же трекером. В начале `handleDragEnd`: если цель раскрыта — открыть окно и выйти, иначе прежний `switch` по `data.type` без изменений. Группировки, временные колонки и «кубики людей» не трогать.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm run test:client` (в том числе `AssignedToMeBlock.draggableTaskId.test.ts`).
- [ ] **Step 3:** Ручная проверка на группировке «по проектам» (как на скриншоте): слияние между колонками Yesbeat и Wesetup; дроп в колонку по-прежнему меняет проект.
- [ ] **Step 4:** Commit `feat(inbox): слияние задач во «Входящих»`.

### Task 12: Пометка «из задачи «A»» в ленте комментариев

**Files:**
- Modify: компонент элемента комментария в окне задачи (найти по рендеру `agentName`/`actorKind` в `client/src/presentation/components/tasks/`)

**Interfaces:**
- Consumes: `TaskComment.mergedFromLabel` (Task 1).

- [ ] **Step 1:** Если `mergedFromLabel` задан, рядом с временем выводить приглушённую подпись `из задачи «{label}»` (`text-2xs text-muted-foreground`, без рамки). Системный комментарий `actorKind:'system'` показывать как служебную строку, если такой стиль уже есть; иначе — тем же приглушённым стилем.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm run build:client && npm run test:smoke`.
- [ ] **Step 3:** Commit `feat(comments): показывать источник перенесённого комментария`.

-- db/195_task_merge.sql
-- Слияние задач-дублей перетаскиванием (spec 2026-11-30-task-merge-design.md).
--
-- 1) Режим 'merge' очереди ai_prompt_jobs: серверный ИИ пишет единый текст из двух задач.
--    Значение добавляется в конец ENUM — INSTANT-операция на MariaDB.
-- 2) task_comments.merged_from_task_id / merged_from_label: комментарий перенесён из
--    задачи-дубля (её id и первая строка описания на момент слияния) — UI показывает
--    «из задачи «…»». NULL у обычных комментариев.
ALTER TABLE ai_prompt_jobs
  MODIFY COLUMN mode ENUM('improve','compose','compose-advanced','assistant','text','merge') NOT NULL DEFAULT 'improve';

ALTER TABLE task_comments
  ADD COLUMN merged_from_task_id CHAR(36) NULL,
  ADD COLUMN merged_from_label VARCHAR(255) NULL;

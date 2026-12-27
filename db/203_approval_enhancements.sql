-- 201: Расширение экрана приёмки («На утверждении»):
-- чек-лист проверки требований по диффу (checklist_json), пары скриншотов «до/после»
-- (screenshots_json) и метаданные связанного GitHub PR (pr_number, pr_url, pr_branch).
ALTER TABLE approval_summaries
  ADD COLUMN IF NOT EXISTS checklist_json   MEDIUMTEXT   NULL,
  ADD COLUMN IF NOT EXISTS screenshots_json MEDIUMTEXT   NULL,
  ADD COLUMN IF NOT EXISTS pr_number        INT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS pr_url           VARCHAR(512) NULL,
  ADD COLUMN IF NOT EXISTS pr_branch        VARCHAR(255) NULL;

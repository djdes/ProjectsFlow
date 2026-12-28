-- 205_time_entries.sql — Учёт времени по задачам (живой таймер + ручной лог) и выгрузка в финансы проекта.

CREATE TABLE IF NOT EXISTS task_time_entries (
  id                       CHAR(36)      NOT NULL PRIMARY KEY,
  project_id               CHAR(36)      NOT NULL,
  task_id                  CHAR(36)      NOT NULL,
  user_id                  CHAR(36)      NOT NULL,
  started_at               TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at                 TIMESTAMP     NULL,
  duration_sec             INT UNSIGNED  NOT NULL DEFAULT 0,
  note                     VARCHAR(300)  NULL,
  hourly_rate_kopecks      INT UNSIGNED  NULL,
  synced_finance_entry_id  CHAR(36)      NULL,
  created_at               TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_time_entries_task_started    (task_id, started_at),
  KEY idx_time_entries_project_started (project_id, started_at),
  KEY idx_time_entries_user_ended      (user_id, ended_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

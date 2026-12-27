-- db/200_task_dependencies.sql
-- Зависимости между задачами (blocked_by) и автозапуск воркера после снятия всех блокеров.
-- Совместимо с MariaDB 10.11 (InnoDB, utf8mb4).

CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id CHAR(36) NOT NULL,
  depends_on_task_id CHAR(36) NOT NULL,
  created_by CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (task_id, depends_on_task_id),
  INDEX idx_task_dependencies_depends_on (depends_on_task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE tasks
  ADD COLUMN auto_start_on_unblock TINYINT(1) NOT NULL DEFAULT 0;

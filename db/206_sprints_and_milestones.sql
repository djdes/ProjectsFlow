-- db/204_sprints_and_milestones.sql
-- Sprints / Milestones (Releases), Timeline / Gantt board view, and Public Roadmap.
-- Append-only MariaDB-compatible migration.

CREATE TABLE IF NOT EXISTS project_milestones (
  id CHAR(36) NOT NULL PRIMARY KEY,
  project_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'milestone',
  status VARCHAR(16) NOT NULL DEFAULT 'active',
  start_date DATE NULL,
  due_date DATE NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_project_milestones_project_sort (project_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE tasks
  ADD COLUMN milestone_id CHAR(36) NULL,
  ADD KEY idx_tasks_project_milestone (project_id, milestone_id);

ALTER TABLE board_views
  MODIFY COLUMN type ENUM('kanban', 'table', 'list', 'calendar', 'timeline') NOT NULL;

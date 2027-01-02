-- Durable delivery for personal worker milestones, not comment spam.
CREATE TABLE IF NOT EXISTS telegram_worker_lifecycle (
  event_key CHAR(64) NOT NULL,
  user_id CHAR(36) NOT NULL,
  task_id CHAR(36) NOT NULL,
  project_id CHAR(36) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  label VARCHAR(100) NOT NULL,
  question_id VARCHAR(255) NULL,
  comment_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  due_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  completed_at DATETIME(3) NULL,
  dispatch_started_at DATETIME(3) NULL,
  outcome VARCHAR(24) NULL,
  attempts INT NOT NULL DEFAULT 0,
  lease CHAR(36) NULL,
  PRIMARY KEY(event_key,user_id),
  INDEX lifecycle_due(completed_at,due_at)
);

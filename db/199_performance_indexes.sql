-- db/199_performance_indexes.sql
-- Composite and lookup indexes for hot read/polling paths across tasks, live sessions,
-- comments, notifications, activity, AI conversation runs, and cleanup/join lookups.
-- Idempotent MariaDB 10.11 syntax (CREATE INDEX IF NOT EXISTS).

CREATE INDEX IF NOT EXISTS idx_ls_project_status_task
  ON live_sessions (project_id, status, task_id);

CREATE INDEX IF NOT EXISTS idx_ls_project_started
  ON live_sessions (project_id, started_at);

CREATE INDEX IF NOT EXISTS idx_tasks_project_deleted_status_pos
  ON tasks (project_id, deleted_at, status, position);

CREATE INDEX IF NOT EXISTS idx_tasks_assignee_deleted_project_status
  ON tasks (assignee_user_id, deleted_at, project_id, status);

CREATE INDEX IF NOT EXISTS idx_tasks_parent
  ON tasks (parent_task_id);

CREATE INDEX IF NOT EXISTS idx_tasks_deleted
  ON tasks (deleted_at);

CREATE INDEX IF NOT EXISTS idx_ai_conversation_runs_status_created
  ON ai_conversation_runs (status, created_at);

CREATE INDEX IF NOT EXISTS idx_ai_conversation_runs_status_lease
  ON ai_conversation_runs (status, lease_expires_at);

CREATE INDEX IF NOT EXISTS idx_comment_notif_recipient_comment
  ON comment_notifications (recipient_user_id, comment_id);

CREATE INDEX IF NOT EXISTS idx_task_comments_created
  ON task_comments (created_at);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_ws_type_created
  ON notifications (user_id, read_at, workspace_id, type, created_at);

CREATE INDEX IF NOT EXISTS idx_ae_actor_kind_created
  ON activity_events (actor_user_id, kind, created_at);

CREATE INDEX IF NOT EXISTS idx_tpe_project
  ON task_progress_events (project_id);

CREATE INDEX IF NOT EXISTS idx_recent_views_task
  ON recent_task_views (task_id);

CREATE INDEX IF NOT EXISTS idx_email_action_task
  ON email_action_tokens (task_id);

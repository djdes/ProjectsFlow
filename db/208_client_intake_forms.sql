-- db/206_client_intake_forms.sql
-- Client Intake Portal: public intake / bug-report forms with screenshots,
-- optional AI triage into Backlog tasks, and read-only client status tracking.

CREATE TABLE IF NOT EXISTS project_intake_forms (
  id CHAR(36) NOT NULL PRIMARY KEY,
  project_id CHAR(36) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  title VARCHAR(160) NOT NULL,
  description TEXT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  auto_triage_ai TINYINT(1) NOT NULL DEFAULT 1,
  fields_json TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_intake_form_slug (slug),
  INDEX idx_intake_forms_project (project_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS intake_submissions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  form_id CHAR(36) NOT NULL,
  project_id CHAR(36) NOT NULL,
  task_id CHAR(36) NOT NULL,
  tracking_token CHAR(32) NOT NULL,
  submitter_name VARCHAR(120) NULL,
  submitter_email VARCHAR(200) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_intake_tracking_token (tracking_token),
  INDEX idx_intake_submissions_form_created (form_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

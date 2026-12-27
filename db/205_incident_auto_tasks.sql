-- Automated incident response loop (Feature #9):
-- per-project policy for opening deduplicated bug tasks from monitoring alerts and app error spikes,
-- plus links between incident fingerprints and the active/latest task.
CREATE TABLE IF NOT EXISTS project_incident_policies (
  project_id CHAR(36) NOT NULL PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  auto_assign_worker TINYINT(1) NOT NULL DEFAULT 0,
  error_spike_threshold INT UNSIGNED NOT NULL DEFAULT 5,
  error_spike_window_minutes INT UNSIGNED NOT NULL DEFAULT 15,
  min_alert_severity VARCHAR(16) NOT NULL DEFAULT 'critical',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS incident_task_links (
  id CHAR(36) NOT NULL PRIMARY KEY,
  project_id CHAR(36) NOT NULL,
  source_kind VARCHAR(24) NOT NULL,
  fingerprint VARCHAR(128) NOT NULL,
  task_id CHAR(36) NOT NULL,
  occurrence_count INT UNSIGNED NOT NULL DEFAULT 1,
  last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_incident_link_source (project_id, source_kind, fingerprint),
  INDEX idx_incident_links_project_last (project_id, last_seen_at),
  INDEX idx_incident_links_task (task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

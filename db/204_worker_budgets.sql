-- db/202_worker_budgets.sql
-- Лимиты бюджета воркера, авто-стоп и правила маршрутизации моделей по проекту.
CREATE TABLE IF NOT EXISTS project_worker_budgets (
  project_id CHAR(36) NOT NULL PRIMARY KEY,
  max_cost_per_task_usd DECIMAL(10, 4) NULL,
  max_attempts_per_task INT UNSIGNED NULL,
  daily_budget_usd DECIMAL(10, 4) NULL,
  auto_stop_action VARCHAR(32) NOT NULL DEFAULT 'awaiting_clarification',
  model_routing_json TEXT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

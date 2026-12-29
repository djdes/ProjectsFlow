-- Optional metadata for Ralph Text. No customer data or bearer tokens.
-- Existing consumers continue with NULL run_id. Safe to reapply.
ALTER TABLE ai_prompt_jobs
  ADD COLUMN IF NOT EXISTS source_id VARCHAR(96) NULL,
  ADD COLUMN IF NOT EXISTS operation VARCHAR(96) NULL,
  ADD COLUMN IF NOT EXISTS run_id CHAR(32) NULL;

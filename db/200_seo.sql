-- Project-wide editorial data. Live and scheduled copies are independent of later drafts.
CREATE TABLE IF NOT EXISTS seo_articles (
  slug VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  locale CHAR(2) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision INT UNSIGNED NOT NULL,
  content JSON NOT NULL,
  editor_id CHAR(36) NOT NULL,
  updated_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (slug, locale),
  KEY idx_seo_articles_updated (updated_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One observation per provider, subject and reporting period. Re-imports are idempotent.
CREATE TABLE IF NOT EXISTS seo_observations (
  kind VARCHAR(16) NOT NULL,
  observation_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider VARCHAR(24) NOT NULL,
  observed_on DATE NOT NULL,
  payload JSON NOT NULL,
  editor_id CHAR(36) NOT NULL,
  updated_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (kind, observation_id),
  KEY idx_seo_observations_date (kind, observed_on, updated_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

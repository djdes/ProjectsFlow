-- 199: Кэш автоперевода описаний задач и комментариев по SHA-256 хэшу текста и целевому языку.
CREATE TABLE IF NOT EXISTS content_translations (
  content_hash    CHAR(64)    NOT NULL,
  target_locale   VARCHAR(8)  NOT NULL,
  translated_text MEDIUMTEXT  NOT NULL,
  created_at      TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (content_hash, target_locale)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

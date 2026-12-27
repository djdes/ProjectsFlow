-- 207: Индекс для семантического/гибридного поиска, RAG Q&A и детекции дубликатов задач.
-- Хранит нормализованные текстовые снимки и TF-векторы (стеммы + символьные 3-граммы)
-- для задач, комментариев, документов базы знаний и коммитов по проектам.
-- Инкрементальное обновление опирается на content_hash (SHA-256).
CREATE TABLE IF NOT EXISTS semantic_documents (
  id           CHAR(36)     NOT NULL PRIMARY KEY,
  project_id   CHAR(36)     NOT NULL,
  entity_kind  VARCHAR(24)  NOT NULL,
  entity_id    VARCHAR(128) NOT NULL,
  title        VARCHAR(300) NOT NULL,
  body_text    MEDIUMTEXT   NOT NULL,
  tokens_json  MEDIUMTEXT   NOT NULL,
  content_hash CHAR(64)     NOT NULL,
  updated_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_semantic_doc_entity (project_id, entity_kind, entity_id),
  KEY idx_semantic_doc_project_kind (project_id, entity_kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

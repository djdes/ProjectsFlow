-- db/196_task_comments_created_ms.sql
-- Комментарии задачи сортируются по created_at, а он хранился с точностью до секунды:
-- ответ, оставленный в ту же секунду, что и вопрос, или серия комментариев агента
-- показывались вперемешку (порядок строк с равным ключом MariaDB не гарантирует).
-- Миллисекунды разводят новые комментарии; у старых дробная часть = .000.
ALTER TABLE task_comments
  MODIFY COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

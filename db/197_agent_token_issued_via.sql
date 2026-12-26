-- db/197_agent_token_issued_via.sql
-- Откуда выдан агентский токен: 'device' — через подтверждение кода устройства, NULL — вручную
-- в профиле. Токены, выданные по коду, отзываются при сбросе пароля.
ALTER TABLE agent_tokens
  ADD COLUMN IF NOT EXISTS issued_via VARCHAR(16) NULL;

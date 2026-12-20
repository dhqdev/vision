-- Vídeos maiores que o limite do Telegram vão em partes (mensagens em
-- sequência no canal). Lista JSON [{"messageId":..,"size":..}] na ordem;
-- vazia quando o vídeo é uma mensagem só (message_id e size_bytes).
ALTER TABLE telegram_files ADD COLUMN parts TEXT NOT NULL DEFAULT '';

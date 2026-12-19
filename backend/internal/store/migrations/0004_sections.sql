-- Seção do app em que os catálogos de um add-on do sistema aparecem
-- (movie, series, anime, tv, radio). Vazio = automática (pelo tipo do catálogo).
ALTER TABLE system_addons ADD COLUMN section TEXT NOT NULL DEFAULT '';

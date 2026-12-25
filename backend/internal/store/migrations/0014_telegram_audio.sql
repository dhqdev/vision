-- Os idiomas do áudio de cada vídeo guardado no canal do Telegram, na ordem
-- das faixas ("pt,en"). Vazio: enviado antes disto (uma faixa só, sem idioma).
ALTER TABLE telegram_files ADD COLUMN audio TEXT NOT NULL DEFAULT '';
-- 1: leva o áudio dublado e o original que a fonte tinha. 0: enviado antes
-- disto, só com a primeira faixa (a mesma fonte ainda pode dar as outras).
ALTER TABLE telegram_files ADD COLUMN all_audio INTEGER NOT NULL DEFAULT 0;
-- A língua original do título (TMDB: "en", "ja"...), quando se sabe: diz qual
-- faixa é a do "Original · Legendado".
ALTER TABLE telegram_files ADD COLUMN original TEXT NOT NULL DEFAULT '';
-- Quantas vezes seguidas o envio falhou: o que as pessoas assistem volta para
-- a fila sozinho só algumas vezes.
ALTER TABLE telegram_files ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;

-- Índices que respondem os gráficos do painel sem ler as tabelas inteiras
-- (com muito histórico eles levavam segundos).
DROP INDEX idx_login_events_created;
CREATE INDEX idx_login_events_created ON login_events (created_at DESC, ok);
DROP INDEX idx_playback_daily_day;
CREATE INDEX idx_playback_daily_day ON playback_daily (day, user_id, seconds);
CREATE INDEX idx_playback_started ON playback_sessions (started_at);

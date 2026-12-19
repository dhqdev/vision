-- Painel do super admin: acessos, sessões, reprodução, erros, verificação em
-- duas etapas e o arquivo de vídeos no Telegram.

-- Cada tentativa de entrar (certa ou errada).
CREATE TABLE login_events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT REFERENCES users (id) ON DELETE CASCADE,
    email      TEXT NOT NULL DEFAULT '',
    ok         INTEGER NOT NULL,
    reason     TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_login_events_created ON login_events (created_at DESC);
CREATE INDEX idx_login_events_user ON login_events (user_id, created_at DESC);

-- Sessões: de onde entrou, quando usou por último e se foi o admin entrando como o cliente.
ALTER TABLE refresh_tokens ADD COLUMN ip TEXT NOT NULL DEFAULT '';
ALTER TABLE refresh_tokens ADD COLUMN last_used_at INTEGER;
ALTER TABLE refresh_tokens ADD COLUMN family TEXT NOT NULL DEFAULT '';
ALTER TABLE refresh_tokens ADD COLUMN by_admin TEXT NOT NULL DEFAULT '';

-- Reprodução: o player avisa a cada ~30 s enquanto toca.
CREATE TABLE playback_sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    profile_id   TEXT NOT NULL DEFAULT '',
    item_type    TEXT NOT NULL DEFAULT '',
    item_id      TEXT NOT NULL DEFAULT '',
    video_id     TEXT NOT NULL DEFAULT '',
    name         TEXT NOT NULL DEFAULT '',
    poster       TEXT NOT NULL DEFAULT '',
    source       TEXT NOT NULL DEFAULT '',
    device       TEXT NOT NULL DEFAULT '',
    ip           TEXT NOT NULL DEFAULT '',
    position     INTEGER NOT NULL DEFAULT 0,
    duration     INTEGER NOT NULL DEFAULT 0,
    seconds      INTEGER NOT NULL DEFAULT 0,
    started_at   INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL
);
CREATE INDEX idx_playback_last_seen ON playback_sessions (last_seen_at DESC);
CREATE INDEX idx_playback_user ON playback_sessions (user_id, last_seen_at DESC);

-- Segundos assistidos por dia (UTC) e conta: gráficos do painel.
CREATE TABLE playback_daily (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day     TEXT NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);
CREATE INDEX idx_playback_daily_day ON playback_daily (day);

-- Erros do servidor e dos aparelhos.
CREATE TABLE app_errors (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT NOT NULL,
    user_id    TEXT NOT NULL DEFAULT '',
    message    TEXT NOT NULL,
    detail     TEXT NOT NULL DEFAULT '',
    path       TEXT NOT NULL DEFAULT '',
    platform   TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_app_errors_created ON app_errors (created_at DESC);

-- Verificação em duas etapas do painel (app autenticador).
CREATE TABLE admin_2fa (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    secret     TEXT NOT NULL,
    active     INTEGER NOT NULL DEFAULT 0,
    recovery   TEXT NOT NULL DEFAULT '[]',
    last_step  INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE admin_devices (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    name         TEXT NOT NULL DEFAULT '',
    ip           TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL
);
CREATE INDEX idx_admin_devices_user ON admin_devices (user_id);

-- Arquivo de vídeos no canal do Telegram.
CREATE TABLE telegram_files (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    content_id  TEXT NOT NULL UNIQUE,
    item_type   TEXT NOT NULL,
    item_id     TEXT NOT NULL,
    video_id    TEXT NOT NULL DEFAULT '',
    title       TEXT NOT NULL,
    category    TEXT NOT NULL DEFAULT 'Filmes',
    season      INTEGER NOT NULL DEFAULT 0,
    episode     INTEGER NOT NULL DEFAULT 0,
    poster      TEXT NOT NULL DEFAULT '',
    source      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pendente',
    error       TEXT NOT NULL DEFAULT '',
    size_bytes  INTEGER NOT NULL DEFAULT 0,
    message_id  INTEGER NOT NULL DEFAULT 0,
    width       INTEGER NOT NULL DEFAULT 0,
    height      INTEGER NOT NULL DEFAULT 0,
    duration    INTEGER NOT NULL DEFAULT 0,
    created_by  TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_telegram_files_status ON telegram_files (status, created_at);
CREATE INDEX idx_telegram_files_video ON telegram_files (video_id);

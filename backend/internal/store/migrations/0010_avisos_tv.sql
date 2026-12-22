-- Avisos de jogos e programas da TV: os aparelhos que aceitaram notificações
-- (Web Push) e o que cada perfil pediu para ser lembrado.
-- O mesmo celular pode servir a mais de um perfil da conta: cada um recebe os
-- seus.
CREATE TABLE push_subscriptions (
    endpoint   TEXT NOT NULL,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (endpoint, profile_id)
);
CREATE INDEX idx_push_profile ON push_subscriptions (profile_id);

CREATE TABLE tv_reminders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id     TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    channel_type   TEXT NOT NULL,
    channel_id     TEXT NOT NULL,
    channel_name   TEXT NOT NULL,
    channel_logo   TEXT NOT NULL DEFAULT '',
    title          TEXT NOT NULL,
    starts_at      INTEGER NOT NULL,
    ends_at        INTEGER NOT NULL,
    minutes_before INTEGER NOT NULL DEFAULT 10,
    sent_at        INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    UNIQUE (profile_id, channel_type, channel_id, starts_at)
);
CREATE INDEX idx_tv_reminders_due ON tv_reminders (sent_at, starts_at);

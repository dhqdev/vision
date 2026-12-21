-- Comentários embaixo de cada filme ou série. O nome e o avatar ficam
-- guardados como estavam ao comentar (o perfil pode mudar ou sumir depois).
CREATE TABLE comments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_type  TEXT NOT NULL,
    item_id    TEXT NOT NULL,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL,
    author     TEXT NOT NULL,
    avatar     TEXT NOT NULL DEFAULT '',
    text       TEXT NOT NULL,
    spoiler    INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_comments_item ON comments (item_id, id DESC);
CREATE INDEX idx_comments_profile ON comments (profile_id, created_at);

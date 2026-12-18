-- Chat between each user and the support team (the administrators) ----------
-- One conversation per user. The read pointers hold the id of the last
-- message each side has seen.
CREATE TABLE chat_conversations (
    user_id          TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    last_at          INTEGER NOT NULL DEFAULT 0,
    read_user_until  INTEGER NOT NULL DEFAULT 0,
    read_admin_until INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_chat_conversations_last ON chat_conversations (last_at);

-- Files sent in the chat (photos, voice notes, short videos, documents). They
-- are uploaded first and attached when the message is sent; unused uploads
-- are purged after a day.
CREATE TABLE chat_attachments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    data        BLOB NOT NULL,
    mime        TEXT NOT NULL,
    name        TEXT NOT NULL DEFAULT '',
    size        INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    width       INTEGER NOT NULL DEFAULT 0,
    height      INTEGER NOT NULL DEFAULT 0,
    uploaded_by TEXT NOT NULL CHECK (uploaded_by IN ('user', 'support')),
    used        INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
);
CREATE INDEX idx_chat_attachments_user ON chat_attachments (user_id, created_at);
CREATE INDEX idx_chat_attachments_unused ON chat_attachments (used, created_at);

CREATE TABLE chat_messages (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    sender        TEXT NOT NULL CHECK (sender IN ('user', 'support', 'system')),
    text          TEXT NOT NULL DEFAULT '',
    attachment_id INTEGER REFERENCES chat_attachments (id) ON DELETE SET NULL,
    author_id     TEXT NOT NULL DEFAULT '',
    local_id      TEXT NOT NULL DEFAULT '',
    deleted       INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL
);
CREATE INDEX idx_chat_messages_user ON chat_messages (user_id, id);
CREATE UNIQUE INDEX idx_chat_messages_local ON chat_messages (user_id, local_id) WHERE local_id <> '';

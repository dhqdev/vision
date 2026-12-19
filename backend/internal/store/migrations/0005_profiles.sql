-- Perfis da conta (como na Netflix): cada um com a própria biblioteca,
-- progresso, ajustes e histórico de busca. O perfil principal de cada conta
-- tem o mesmo id do usuário, então tudo o que já existia continua nele.
CREATE TABLE profiles (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    avatar     TEXT NOT NULL DEFAULT '',
    kids       INTEGER NOT NULL DEFAULT 0,
    max_age    INTEGER NOT NULL DEFAULT 12,
    pin_hash   TEXT NOT NULL DEFAULT '',
    position   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX idx_profiles_user ON profiles (user_id, position);

INSERT INTO profiles (id, user_id, name, created_at, updated_at)
SELECT id, id,
       CASE WHEN trim(name) <> '' THEN substr(trim(name), 1, 20)
            ELSE substr(substr(email, 1, instr(email || '@', '@') - 1), 1, 20) END,
       created_at, created_at
FROM users;

-- A biblioteca, os ajustes e as buscas passam a ser do perfil (user_id agora
-- guarda o id do perfil; no principal, é o próprio id do usuário).
CREATE TABLE library_items_new (
    user_id              TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    id                   TEXT NOT NULL,
    type                 TEXT NOT NULL,
    name                 TEXT NOT NULL,
    poster               TEXT NOT NULL DEFAULT '',
    poster_shape         TEXT NOT NULL DEFAULT 'poster',
    removed              INTEGER NOT NULL DEFAULT 0,
    temp                 INTEGER NOT NULL DEFAULT 0,
    ctime                INTEGER NOT NULL,
    mtime                INTEGER NOT NULL,
    last_watched         INTEGER,
    time_watched         INTEGER NOT NULL DEFAULT 0,
    time_offset          INTEGER NOT NULL DEFAULT 0,
    overall_time_watched INTEGER NOT NULL DEFAULT 0,
    times_watched        INTEGER NOT NULL DEFAULT 0,
    flagged_watched      INTEGER NOT NULL DEFAULT 0,
    duration             INTEGER NOT NULL DEFAULT 0,
    video_id             TEXT NOT NULL DEFAULT '',
    watched_videos       TEXT NOT NULL DEFAULT '[]',
    last_stream          TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, id)
);
INSERT INTO library_items_new SELECT * FROM library_items;
DROP TABLE library_items;
ALTER TABLE library_items_new RENAME TO library_items;
CREATE INDEX idx_library_last_watched ON library_items (user_id, last_watched DESC);

CREATE TABLE user_settings_new (
    user_id    TEXT PRIMARY KEY REFERENCES profiles (id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
INSERT INTO user_settings_new SELECT * FROM user_settings;
DROP TABLE user_settings;
ALTER TABLE user_settings_new RENAME TO user_settings;

CREATE TABLE search_history_new (
    user_id     TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    query       TEXT NOT NULL,
    searched_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, query)
);
INSERT INTO search_history_new SELECT * FROM search_history;
DROP TABLE search_history;
ALTER TABLE search_history_new RENAME TO search_history;

-- Users and authentication -------------------------------------------------
CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
    disabled      INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    last_login_at INTEGER
);

CREATE TABLE refresh_tokens (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

-- Installed add-ons (per user, ordered like Stremio's addon collection) ------
CREATE TABLE user_addons (
    user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    addon_key     TEXT NOT NULL,
    transport_url TEXT NOT NULL,
    manifest      TEXT NOT NULL,
    registry_id   TEXT NOT NULL DEFAULT '',
    official      INTEGER NOT NULL DEFAULT 0,
    protected     INTEGER NOT NULL DEFAULT 0,
    enabled       INTEGER NOT NULL DEFAULT 1,
    position      INTEGER NOT NULL,
    installed_at  INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    PRIMARY KEY (user_id, addon_key)
);
CREATE INDEX idx_user_addons_position ON user_addons (user_id, position);

-- Library and watch state (mirrors stremio-core LibraryItem) ---------------
CREATE TABLE library_items (
    user_id              TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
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
CREATE INDEX idx_library_last_watched ON library_items (user_id, last_watched DESC);

-- Preferences ----------------------------------------------------------------
CREATE TABLE user_settings (
    user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE search_history (
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    query       TEXT NOT NULL,
    searched_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, query)
);

-- Community add-on collections synced from Stremio's public sources ---------
CREATE TABLE registry_community (
    transport_url TEXT PRIMARY KEY,
    manifest      TEXT NOT NULL,
    source        TEXT NOT NULL,
    rank          INTEGER NOT NULL,
    fetched_at    INTEGER NOT NULL
);

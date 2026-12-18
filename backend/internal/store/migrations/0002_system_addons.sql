-- Super admin (definido pela stack: VISION_SUPERADMIN_EMAIL/PASSWORD) --------
ALTER TABLE users ADD COLUMN super_admin INTEGER NOT NULL DEFAULT 0;

-- Add-ons do sistema: gerenciados pelo super admin e ativos para todos os
-- usuários, antes dos add-ons pessoais de cada um. -------------------------
CREATE TABLE system_addons (
    addon_key          TEXT PRIMARY KEY,
    transport_url      TEXT NOT NULL UNIQUE,
    manifest           TEXT NOT NULL DEFAULT '', -- vazio até o primeiro manifest válido
    registry_id        TEXT NOT NULL DEFAULT '',
    note               TEXT NOT NULL DEFAULT '',
    enabled            INTEGER NOT NULL DEFAULT 1,
    position           INTEGER NOT NULL,
    added_at           INTEGER NOT NULL,
    updated_at         INTEGER NOT NULL,
    -- última verificação de saúde
    check_at           INTEGER,
    check_status       INTEGER NOT NULL DEFAULT 0, -- HTTP do manifest (0 = erro de rede / nunca)
    check_latency_ms   INTEGER NOT NULL DEFAULT 0,
    check_error        TEXT NOT NULL DEFAULT '',
    stream_status      INTEGER NOT NULL DEFAULT 0, -- HTTP do teste de streams (0 = não testado)
    stream_count       INTEGER NOT NULL DEFAULT -1,
    stream_latency_ms  INTEGER NOT NULL DEFAULT 0,
    last_ok_at         INTEGER,
    checks_total       INTEGER NOT NULL DEFAULT 0,
    checks_ok          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_system_addons_position ON system_addons (position);

-- Estado interno da aplicação (ex.: se a lista padrão já foi semeada) -------
CREATE TABLE app_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

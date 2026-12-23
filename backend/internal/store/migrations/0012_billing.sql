-- Cobrança por Pix (Mercado Pago): planos, assinaturas e pagamentos.
CREATE TABLE plans (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    price_cents   INTEGER NOT NULL DEFAULT 0,
    duration_days INTEGER NOT NULL DEFAULT 30,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    INTEGER NOT NULL
);
INSERT INTO plans (name, description, price_cents, duration_days, created_at) VALUES
    ('Mensal', 'Acesso completo por 1 mês', 990, 30, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('Trimestral', 'Acesso completo por 3 meses', 2970, 90, CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    ('Anual', 'Acesso completo por 12 meses', 11880, 365, CAST(strftime('%s', 'now') AS INTEGER) * 1000);

CREATE TABLE subscriptions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    plan_id     INTEGER REFERENCES plans (id) ON DELETE SET NULL,
    status      TEXT NOT NULL DEFAULT 'active', -- active, suspended, cancelled
    starts_at   INTEGER NOT NULL,
    expires_at  INTEGER, -- NULL: não vence
    price_cents INTEGER NOT NULL DEFAULT 0,
    trial       INTEGER NOT NULL DEFAULT 0,
    note        TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_subscriptions_user ON subscriptions (user_id, created_at DESC);
CREATE INDEX idx_subscriptions_plan ON subscriptions (plan_id);

CREATE TABLE payments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    plan_id         INTEGER REFERENCES plans (id) ON DELETE SET NULL,
    subscription_id INTEGER REFERENCES subscriptions (id) ON DELETE SET NULL,
    price_cents     INTEGER NOT NULL,
    days            INTEGER NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending', -- pending, approved, refused, expired
    gateway_id      TEXT, -- o id do pagamento no Mercado Pago
    pix_code        TEXT NOT NULL DEFAULT '',
    reason          TEXT NOT NULL DEFAULT '',
    created_at      INTEGER NOT NULL,
    expires_at      INTEGER, -- até quando o código Pix vale
    decided_at      INTEGER
);
CREATE UNIQUE INDEX idx_payments_gateway ON payments (gateway_id);
CREATE INDEX idx_payments_user ON payments (user_id, created_at DESC);
CREATE INDEX idx_payments_status ON payments (status, created_at DESC);

-- Quando a conta ganhou o teste grátis (um por conta).
ALTER TABLE users ADD COLUMN trial_at INTEGER;

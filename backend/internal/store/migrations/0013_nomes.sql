-- O nome em português de cada título (TMDB), para os catálogos dos add-ons
-- mostrarem o mesmo nome da ficha. Vazio: o TMDB não conhece.
CREATE TABLE title_names (
    type       TEXT NOT NULL,
    id         TEXT NOT NULL,
    name       TEXT NOT NULL,
    checked_at INTEGER NOT NULL,
    PRIMARY KEY (type, id)
) WITHOUT ROWID;

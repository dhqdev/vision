import { useMemo } from "react";
import { enc, get } from "../api";
import { Empty, ErrorBox, PosterCard, Spinner, typeLabel, useLoad } from "../components/ui";
import { navigate, withQuery, type Route } from "../router";
import type { CatalogInfo, CatalogRow } from "../types";

export default function Discover({ route }: { route: Route }) {
  const catalogs = useLoad(() => get<{ catalogs: CatalogInfo[] }>("/api/catalogs"), []);
  const q = route.query;
  const selectedKey = q.get("catalog") ?? "";
  const genre = q.get("genre") ?? "";
  const skip = Number(q.get("skip") ?? 0) || 0;

  const browsable = useMemo(
    () => (catalogs.data?.catalogs ?? []).filter((c) => c.boardEligible || c.supportsGenre),
    [catalogs.data],
  );
  const selected = useMemo(() => {
    const all = catalogs.data?.catalogs ?? [];
    return all.find((c) => `${c.addon.key}/${c.type}/${c.id}` === selectedKey) ?? browsable[0];
  }, [catalogs.data, selectedKey, browsable]);

  const genreRequired = selected?.extra.some((e) => e.name === "genre" && e.isRequired);
  const effectiveGenre = genre || (genreRequired ? selected?.genres?.[0] ?? "" : "");

  const page = useLoad(async () => {
    if (!selected) return null;
    const path = `/api/catalog/${enc(selected.addon.key)}/${enc(selected.type)}/${enc(selected.id)}`;
    return get<{ row: CatalogRow }>(withQuery(path, { genre: effectiveGenre, skip: skip || undefined }));
  }, [selected?.addon.key, selected?.type, selected?.id, effectiveGenre, skip]);

  const go = (params: Record<string, string | number | undefined>) =>
    navigate(withQuery("/discover", { catalog: selected ? `${selected.addon.key}/${selected.type}/${selected.id}` : undefined, genre, skip, ...params }));

  const types = Array.from(new Set(browsable.map((c) => c.type)));

  return (
    <div className="page">
      <h1>Descobrir</h1>
      {catalogs.loading && <Spinner />}
      {catalogs.error && <ErrorBox error={catalogs.error} onRetry={catalogs.reload} />}
      {catalogs.data && browsable.length === 0 && <Empty>Nenhum catálogo navegável. Instale add-ons de catálogo.</Empty>}
      {selected && (
        <div className="filters">
          <label>
            Catálogo
            <select
              value={`${selected.addon.key}/${selected.type}/${selected.id}`}
              onChange={(e) => navigate(withQuery("/discover", { catalog: e.target.value }))}
            >
              {types.map((t) => (
                <optgroup key={t} label={typeLabel(t)}>
                  {browsable
                    .filter((c) => c.type === t)
                    .map((c) => (
                      <option key={`${c.addon.key}/${c.type}/${c.id}`} value={`${c.addon.key}/${c.type}/${c.id}`}>
                        {c.name} — {c.addon.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          {selected.supportsGenre && selected.genres && selected.genres.length > 0 && (
            <label>
              Gênero
              <select value={effectiveGenre} onChange={(e) => go({ genre: e.target.value, skip: undefined })}>
                {!genreRequired && <option value="">Todos</option>}
                {selected.genres.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {page.loading && <Spinner />}
      {page.error && <ErrorBox error={page.error} onRetry={page.reload} />}
      {page.data?.row.error && <div className="alert error">Erro do add-on: {page.data.row.error}</div>}
      <div className="grid">
        {page.data?.row.items.map((m) => (
          <PosterCard key={m.id} item={m} />
        ))}
      </div>
      {page.data && page.data.row.items.length === 0 && !page.data.row.error && <Empty>Nada aqui.</Empty>}
      {selected?.supportsSkip && page.data && (
        <div className="pager">
          <button className="btn" disabled={skip === 0} onClick={() => go({ skip: Math.max(0, skip - 100) || undefined })}>
            ← Anterior
          </button>
          <span className="muted">a partir do item {skip + 1}</span>
          <button className="btn" disabled={!page.data.row.hasMore} onClick={() => go({ skip: skip + 100 })}>
            Próxima →
          </button>
        </div>
      )}
    </div>
  );
}

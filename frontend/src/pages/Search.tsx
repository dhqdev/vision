import { useEffect, useState, type FormEvent } from "react";
import { del, enc, get } from "../api";
import { Empty, ErrorBox, PosterCard, Row, Spinner, typeLabel, useLoad } from "../components/ui";
import { navigate, withQuery, type Route } from "../router";
import type { CatalogRow, MetaPreview } from "../types";

export default function Search({ route }: { route: Route }) {
  const q = route.query.get("q") ?? "";
  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);

  const history = useLoad(() => get<{ history: string[] }>("/api/search/history"), [q]);
  const results = useLoad(async () => (q ? get<{ rows: CatalogRow[]; merged: MetaPreview[] }>(`/api/search?q=${enc(q)}`) : null), [q]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (input.trim()) navigate(withQuery("/search", { q: input.trim() }));
  }

  return (
    <div className="page">
      <form className="search-bar" onSubmit={submit}>
        <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Buscar filmes, séries, animes, canais…" />
        <button className="btn primary">Buscar</button>
      </form>

      {!q && history.data && history.data.history.length > 0 && (
        <div className="chips">
          <span className="muted">Recentes:</span>
          {history.data.history.map((h) => (
            <a key={h} className="chip" href={withQuery("#/search", { q: h })}>
              {h}
            </a>
          ))}
          <button
            className="chip"
            onClick={async () => {
              await del("/api/search/history");
              history.reload();
            }}
          >
            limpar
          </button>
        </div>
      )}

      {results.loading && q && <Spinner label={`Buscando "${q}" em todos os add-ons…`} />}
      {results.error && <ErrorBox error={results.error} onRetry={results.reload} />}
      {results.data && results.data.rows.length === 0 && <Empty>Nenhum add-on instalado oferece busca.</Empty>}
      {results.data?.rows.map((row) => (
        <Row
          key={`${row.addon.key}/${row.type}/${row.id}`}
          title={
            <>
              {typeLabel(row.type)} <span className="muted small">· {row.name} · {row.addon.name}</span>
            </>
          }
        >
          {row.error ? (
            <div className="alert error small">Erro: {row.error}</div>
          ) : row.items.length === 0 ? (
            <Empty>Nenhum resultado</Empty>
          ) : (
            row.items.map((m) => <PosterCard key={m.id} item={m} />)
          )}
        </Row>
      ))}
    </div>
  );
}

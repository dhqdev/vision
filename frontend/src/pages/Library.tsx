import { useState } from "react";
import { del, enc, get, post } from "../api";
import { Empty, ErrorBox, PosterCard, Spinner, typeLabel, useLoad } from "../components/ui";
import type { LibraryItem } from "../types";

export default function Library() {
  const [type, setType] = useState("");
  const [sort, setSort] = useState("lastwatched");
  const [history, setHistory] = useState(false);
  const lib = useLoad(
    () => get<{ items: LibraryItem[] }>(`/api/library?sort=${sort}${type ? `&type=${enc(type)}` : ""}${history ? "&includeRemoved=true&includeTemp=true" : ""}`),
    [type, sort, history],
  );
  const cw = useLoad(() => get<{ items: LibraryItem[] }>("/api/library/continue-watching"), []);
  const types = Array.from(new Set((lib.data?.items ?? []).map((i) => i.type)));

  return (
    <div className="page">
      <h1>Biblioteca</h1>

      {cw.data && cw.data.items.length > 0 && (
        <>
          <h2>Continuar assistindo</h2>
          <div className="grid">
            {cw.data.items.map((it) => (
              <div key={it.id} className="cw-item">
                <PosterCard item={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }} subtitle={it.state.videoId !== it.id ? it.state.videoId : undefined} />
                <div className="progress">
                  <div style={{ width: `${it.state.duration ? Math.min(100, (it.state.timeOffset / it.state.duration) * 100) : 0}%` }} />
                </div>
                <button
                  className="btn small ghost"
                  onClick={async () => {
                    await post(`/api/library/${enc(it.type)}/${enc(it.id)}/dismiss`);
                    cw.reload();
                  }}
                >
                  dispensar
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="filters">
        <label>
          Tipo
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Todos</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {typeLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ordenar
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="lastwatched">Assistido recentemente</option>
            <option value="added">Adicionado recentemente</option>
            <option value="name">Nome</option>
            <option value="timeswatched">Mais assistidos</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> incluir histórico (assistidos/removidos)
        </label>
      </div>

      {lib.loading && <Spinner />}
      {lib.error && <ErrorBox error={lib.error} onRetry={lib.reload} />}
      {lib.data && lib.data.items.length === 0 && <Empty>A biblioteca está vazia. Use “+ Biblioteca” na página de um título.</Empty>}
      <div className="grid">
        {lib.data?.items.map((it) => (
          <div key={it.id} className="cw-item">
            <PosterCard
              item={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }}
              subtitle={it.state.timesWatched > 0 ? `assistido ${it.state.timesWatched}×` : it.removed ? "histórico" : typeLabel(it.type)}
            />
            <button
              className="btn small ghost"
              title={it.removed ? "Apagar do histórico" : "Remover da biblioteca"}
              onClick={async () => {
                await del(`/api/library/${enc(it.type)}/${enc(it.id)}${it.removed ? "?purge=true" : ""}`);
                lib.reload();
              }}
            >
              {it.removed ? "apagar" : "remover"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

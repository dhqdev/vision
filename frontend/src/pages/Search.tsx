/**
 * A tela de busca (#/search?q=): o Enter da busca da barra chega aqui. Os
 * resultados de todos os add-ons juntos numa grade, e depois cada add-on na
 * sua fileira. As mesmas chamadas de antes: /api/search?q= (que guarda o
 * termo no histórico), /api/search/history e o DELETE do histórico.
 */
import { useEffect, useState, type FormEvent } from "react";
import { del, enc, get, veFontes } from "../api";
import { rotuloTipo } from "../components/Cartoes";
import { EsqueletoGrade } from "../components/Carregando";
import { chaveCatalogo, FileiraCatalogo } from "../components/FileiraCatalogo";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirTitulo } from "../lib/abrir";
import { navigate, withQuery, type Route } from "../router";
import type { CatalogRow, MetaPreview } from "../types";
import "../styles/vod.css";
import "../styles/telas-vs.css";
import { imagemPara } from "../lib/imagens";

function Resultado({ m }: { m: MetaPreview }) {
  const [quebrou, setQuebrou] = useState(false);
  return (
    <button type="button" className="vod-card-poster" onClick={() => abrirTitulo(m)} title={m.name}>
      <div className="vod-card-poster-thumb">
        {m.poster && !quebrou
          ? <img src={imagemPara(m.poster, "capa")} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} />
          : <span className="vod-poster-letra">{m.name.charAt(0)}</span>}
      </div>
      <strong className="vod-card-poster-nome">{m.name}</strong>
      <small className="vod-card-poster-ano">{[rotuloTipo(m.type), m.releaseInfo].filter(Boolean).join(" · ")}</small>
    </button>
  );
}

export default function Search({ route }: { route: Route }) {
  const celular = useEhCelular();
  const q = route.query.get("q") ?? "";
  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);
  const [porAddon, setPorAddon] = useState(false);

  const history = useLoad(() => get<{ history: string[] }>("/api/search/history"), [q]);
  const results = useLoad(async () => (q ? get<{ rows: CatalogRow[]; merged: MetaPreview[] }>(`/api/search?q=${enc(q)}`) : null), [q]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (input.trim()) navigate(withQuery("/search", { q: input.trim() }));
  }

  const merged = results.data?.merged ?? [];
  const rows = results.data?.rows ?? [];
  const comErro = rows.filter((r) => r.error);

  return (
    <Tela className="tela-busca-vs">
      <div className="tela-miolo">
        <h1 className="tela-titulo">Buscar</h1>
        <form className="campo-busca vs-campo-busca" onSubmit={submit} role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoFocus={!q} type="search" enterKeyHint="search" value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Filmes, séries, animes, canais…" aria-label="Buscar" />
          {input && <button type="button" aria-label="Limpar" onClick={() => setInput("")}>×</button>}
        </form>

        {!q && history.data && history.data.history.length > 0 && (
          <section className="vs-busca-recentes">
            <h2 className="grade-titulo">Buscas recentes</h2>
            <div className="pilulas">
              {history.data.history.map((h) => (
                <button key={h} type="button" onClick={() => navigate(withQuery("/search", { q: h }))}>{h}</button>
              ))}
              <button
                type="button"
                className="vs-pilula-limpar"
                onClick={async () => {
                  await del("/api/search/history");
                  history.reload();
                }}
              >
                Limpar
              </button>
            </div>
          </section>
        )}
        {!q && history.data && history.data.history.length === 0 && (
          <div className="tela-vazio"><h2>O que vamos assistir?</h2><p>Digite o nome de um filme, série, anime ou canal.</p></div>
        )}

        {q && results.loading && <EsqueletoGrade quantos={12} rotulo={`Buscando “${q}”`} className="vs-busca-esqueleto" />}
        {results.error && <ErrorBox error={results.error} onRetry={results.reload} />}
        {results.data && rows.length === 0 && <div className="tela-vazio"><h2>Sem busca</h2><p>{veFontes() ? "Nenhum add-on instalado oferece busca." : "A busca não está disponível agora. Tente de novo em instantes."}</p></div>}
        {results.data && rows.length > 0 && merged.length === 0 && (
          <div className="tela-vazio"><h2>Nada encontrado para “{q}”</h2><p>Tente outra palavra ou só parte do nome.</p></div>
        )}

        {!results.loading && merged.length > 0 && (
          <>
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">Resultados para “{q}” <small>{merged.length}</small></h2>
              {veFontes() && <div className="pilulas">
                <button type="button" className={porAddon ? "" : "on"} onClick={() => setPorAddon(false)}>Todos juntos</button>
                <button type="button" className={porAddon ? "on" : ""} onClick={() => setPorAddon(true)}>Por add-on</button>
              </div>}
            </div>
            {!porAddon && (
              <div className="vod-grade-cards">
                {merged.map((m) => <Resultado key={`${m.type}/${m.id}`} m={m} />)}
              </div>
            )}
          </>
        )}
        {!results.loading && comErro.length > 0 && !porAddon && veFontes() && (
          <p className="vs-busca-erros">Sem resposta de: {comErro.map((r) => `${r.addon.name} (${rotuloTipo(r.type)})`).join(", ")}.</p>
        )}
      </div>

      {!results.loading && porAddon && rows.filter((r) => r.error || r.items.length).map((row) => (
        <FileiraCatalogo key={chaveCatalogo(row)} row={row} deitado={!celular} verMais={false} />
      ))}
    </Tela>
  );
}

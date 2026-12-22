/**
 * A tela de busca (#/search?q=): o Enter da busca da barra chega aqui. Os
 * resultados de todos os add-ons juntos numa grade, e depois cada add-on na
 * sua fileira. As mesmas chamadas de antes: /api/search?q= (que guarda o
 * termo no histórico), /api/search/history e o DELETE do histórico.
 */
import { useEffect, useMemo, useState, type FormEvent } from "react";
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
import { generoDaBusca, rotaDoGenero, titulosDoGenero } from "../lib/porGenero";
import { ordenarPorRelevancia } from "../lib/relevancia";
import { GradeDeGeneros } from "../components/shell/Busca";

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

  // "terror", "filmes de comédia": os títulos do gênero numa grade antes dos resultados por nome.
  const generoBuscado = useMemo(() => generoDaBusca(q), [q]);
  const doGenero = useLoad(async () => (generoBuscado ? titulosDoGenero(generoBuscado.genero, generoBuscado.tipos) : null), [q]);
  const itensDoGenero = doGenero.data ?? [];

  const merged = useMemo(() => ordenarPorRelevancia(results.data?.merged ?? [], q), [results.data, q]);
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
          <div className="tela-vazio"><h2>O que vamos assistir?</h2><p>Digite o nome de um filme, série, anime ou canal, ou um gênero como “terror”.</p></div>
        )}
        {!q && (
          <section className="vs-busca-generos">
            <h2 className="grade-titulo">Explorar por gênero</h2>
            <GradeDeGeneros aoEscolher={(g) => navigate(withQuery("/search", { q: g.nome }))} />
          </section>
        )}

        {generoBuscado && doGenero.loading && <EsqueletoGrade quantos={8} rotulo={`Buscando ${generoBuscado.rotulo.toLowerCase()}`} className="vs-busca-esqueleto" />}
        {generoBuscado && itensDoGenero.length > 0 && (
          <section className="vs-busca-genero">
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">{generoBuscado.rotulo} <small>gênero</small></h2>
              <div className="pilulas">
                <button type="button" onClick={() => void rotaDoGenero(generoBuscado.genero, generoBuscado.tipos[0]).then((r) => r && navigate(r))}>Ver todos</button>
              </div>
            </div>
            <div className="vod-grade-cards">
              {itensDoGenero.slice(0, 24).map((m) => <Resultado key={`g/${m.type}/${m.id}`} m={m} />)}
            </div>
          </section>
        )}

        {q && results.loading && <EsqueletoGrade quantos={12} rotulo={`Buscando “${q}”`} className="vs-busca-esqueleto" />}
        {results.error && <ErrorBox error={results.error} onRetry={results.reload} />}
        {results.data && rows.length === 0 && <div className="tela-vazio"><h2>Sem busca</h2><p>{veFontes() ? "Nenhum add-on instalado oferece busca." : "A busca não está disponível agora. Tente de novo em instantes."}</p></div>}
        {results.data && rows.length > 0 && merged.length === 0 && !itensDoGenero.length && (
          <div className="tela-vazio"><h2>Nada encontrado para “{q}”</h2><p>Tente outra palavra ou só parte do nome.</p></div>
        )}

        {!results.loading && merged.length > 0 && (
          <>
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">{generoBuscado && itensDoGenero.length ? "Com esse nome" : <>Resultados para “{q}”</>} <small>{merged.length}</small></h2>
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

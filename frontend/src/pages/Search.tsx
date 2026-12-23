/**
 * A tela de busca (#/search?q=): o Enter da busca da barra chega aqui. Os
 * títulos mudam a cada letra (lib/buscar.ts), de todos os add-ons juntos numa
 * grade; quem administra vê também cada add-on na sua fileira.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { del, get, veFontes } from "../api";
import { rotuloTipo } from "../components/Cartoes";
import { EsqueletoGrade } from "../components/Carregando";
import { chaveCatalogo, FileiraCatalogo } from "../components/FileiraCatalogo";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirTitulo } from "../lib/abrir";
import { esquecerBuscaGuardada, guardarBusca, useBusca } from "../lib/buscar";
import { navigate, replaceRoute, withQuery, type Route } from "../router";
import type { MetaPreview } from "../types";
import "../styles/vod.css";
import "../styles/telas-vs.css";
import { imagemPara } from "../lib/imagens";
import { generoDaBusca, rotaDoGenero, titulosDoGenero } from "../lib/porGenero";
import { GradeDeGeneros } from "../components/shell/Busca";

function Resultado({ m, aoAbrir }: { m: MetaPreview; aoAbrir: (m: MetaPreview) => void }) {
  const [quebrou, setQuebrou] = useState(false);
  return (
    <button type="button" className="vod-card-poster" onClick={() => aoAbrir(m)} title={m.name}>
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
  const naRota = route.query.get("q") ?? "";
  const [input, setInput] = useState(naRota);
  // Outro termo no endereço (link, voltar): vai para o campo. O que a própria digitação pôs lá, não.
  const posto = useRef(naRota);
  useEffect(() => {
    if (naRota === posto.current) return;
    posto.current = naRota;
    setInput(naRota);
  }, [naRota]);
  const q = input.trim();
  const [porAddon, setPorAddon] = useState(false);

  const history = useLoad(() => get<{ history: string[] }>("/api/search/history"), [!q]);
  const { achados, buscando, erro } = useBusca(q);

  // Parou de digitar: o endereço acompanha (abrir um título e voltar mostra a mesma busca).
  useEffect(() => {
    const espera = window.setTimeout(() => {
      if (posto.current === q || !/^#\/search(\?|$)/.test(window.location.hash)) return;
      posto.current = q;
      replaceRoute(withQuery("/search", { q }));
    }, 600);
    return () => window.clearTimeout(espera);
  }, [q]);
  const achou = !!achados?.itens.length;
  useEffect(() => {
    if (!achou || q.length < 3) return;
    const espera = window.setTimeout(() => guardarBusca(q), 2500);
    return () => window.clearTimeout(espera);
  }, [achou, q]);

  function submit(e: FormEvent) {
    e.preventDefault();
    guardarBusca(q);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  // "terror", "filmes de comédia": os títulos do gênero numa grade antes dos resultados por nome.
  const generoBuscado = useMemo(() => generoDaBusca(q), [q]);
  const doGenero = useLoad(async () => (generoBuscado ? titulosDoGenero(generoBuscado.genero, generoBuscado.tipos) : null), [q]);
  const itensDoGenero = doGenero.data ?? [];

  const merged = achados?.itens ?? [];
  const rows = achados?.linhas ?? [];
  const pronto = !!achados?.completo && achados.q === q;
  const abrir = (m: MetaPreview) => { guardarBusca(q); abrirTitulo(m); };
  const comErro = rows.filter((r) => r.error);

  return (
    <Tela className="tela-busca-vs" semVoltar>
      <div className="tela-miolo">
        <h1 className="tela-titulo">Buscar</h1>
        <div className="vs-campo-busca-topo">
        <form className="campo-busca vs-campo-busca" onSubmit={submit} role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoFocus={!naRota} autoComplete="off" autoCorrect="off" spellCheck={false} type="search" enterKeyHint="search" value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Filmes, séries, animes, canais…" aria-label="Buscar" />
          {input && <button type="button" aria-label="Limpar" onClick={() => setInput("")}>×</button>}
        </form>
        </div>

        {!q && history.data && history.data.history.length > 0 && (
          <section className="vs-busca-recentes">
            <h2 className="grade-titulo">Buscas recentes</h2>
            <div className="pilulas">
              {history.data.history.map((h) => (
                <button key={h} type="button" onClick={() => setInput(h)}>{h}</button>
              ))}
              <button
                type="button"
                className="vs-pilula-limpar"
                onClick={async () => {
                  await del("/api/search/history");
                  esquecerBuscaGuardada();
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
            <GradeDeGeneros aoEscolher={(g) => setInput(g.nome)} />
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
              {itensDoGenero.slice(0, 24).map((m) => <Resultado key={`g/${m.type}/${m.id}`} m={m} aoAbrir={abrir} />)}
            </div>
          </section>
        )}

        {q.length > 1 && buscando && !merged.length && <EsqueletoGrade quantos={12} rotulo={`Buscando “${q}”`} className="vs-busca-esqueleto" />}
        {erro && <ErrorBox error={erro} onRetry={() => { setInput(""); window.setTimeout(() => setInput(q)); }} />}
        {pronto && rows.length === 0 && !merged.length && !itensDoGenero.length && <div className="tela-vazio"><h2>Sem busca</h2><p>{veFontes() ? "Nenhum add-on instalado oferece busca." : "A busca não está disponível agora. Tente de novo em instantes."}</p></div>}
        {pronto && rows.length > 0 && merged.length === 0 && !itensDoGenero.length && (
          <div className="tela-vazio"><h2>Nada encontrado para “{q}”</h2><p>Tente outra palavra ou só parte do nome.</p></div>
        )}

        {merged.length > 0 && (
          <>
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">{generoBuscado && itensDoGenero.length ? "Com esse nome" : <>Resultados para “{achados?.corrigido || q}”</>} <small>{merged.length}</small></h2>
              {veFontes() && <div className="pilulas">
                <button type="button" className={porAddon ? "" : "on"} onClick={() => setPorAddon(false)}>Todos juntos</button>
                <button type="button" className={porAddon ? "on" : ""} onClick={() => setPorAddon(true)}>Por add-on</button>
              </div>}
            </div>
            {!porAddon && (
              <div className="vod-grade-cards">
                {merged.map((m) => <Resultado key={`${m.type}/${m.id}`} m={m} aoAbrir={abrir} />)}
              </div>
            )}
          </>
        )}
        {pronto && comErro.length > 0 && !porAddon && veFontes() && (
          <p className="vs-busca-erros">Sem resposta de: {comErro.map((r) => `${r.addon.name} (${rotuloTipo(r.type)})`).join(", ")}.</p>
        )}
      </div>

      {porAddon && rows.filter((r) => r.error || r.items.length).map((row) => (
        <FileiraCatalogo key={chaveCatalogo(row)} row={row} deitado={!celular} verMais={false} />
      ))}
    </Tela>
  );
}

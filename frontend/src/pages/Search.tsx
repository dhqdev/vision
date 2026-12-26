/**
 * A tela de busca (#/search?q=): o Enter da busca da barra chega aqui. Os
 * títulos mudam a cada letra (lib/buscar.ts), de todos os add-ons juntos numa
 * grade; quem administra vê também cada add-on na sua fileira.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { veFontes } from "../api";
import { rotuloTipo } from "../components/Cartoes";
import { EsqueletoGrade } from "../components/Carregando";
import { chaveCatalogo, FileiraCatalogo } from "../components/FileiraCatalogo";
import { FaixaDoFundo } from "../components/shell/Fundo";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirTitulo } from "../lib/abrir";
import { guardarBusca, useBusca } from "../lib/buscar";
import { navigate, replaceRoute, withQuery, type Route } from "../router";
import type { MetaPreview } from "../types";
import "../styles/vod.css";
import "../styles/telas-vs.css";
import { imagemPara } from "../lib/imagens";
import { generoDaBusca, rotaDoGenero, titulosDoGenero } from "../lib/porGenero";
import { AtalhosDaBusca, BuscasRecentes, GradeDeGeneros, IdeiasDeBusca, useBuscasRecentes } from "../components/shell/Busca";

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

  const { recentes, tirar, limpar } = useBuscasRecentes(!q);
  const { achados, frases, buscando, erro } = useBusca(q);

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
  const itensDoGenero = (generoBuscado && doGenero.data) || [];

  // O pedido entendido ("filmes de terror") e o gênero são a mesma lista: os do catálogo primeiro, e o resto em seguida.
  const entendido = achados?.entendido ?? "";
  const umaLista = !!entendido && itensDoGenero.length > 0;
  const merged = useMemo(() => {
    const itens = achados?.itens ?? [];
    if (!umaLista) return itens;
    const vistos = new Set<string>();
    return [...itensDoGenero.slice(0, 24), ...itens].filter((m) => { const k = `${m.type}/${m.id}`; return !vistos.has(k) && !!vistos.add(k); });
  }, [achados, umaLista, doGenero.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const verGenero = generoBuscado && <button type="button" onClick={() => void rotaDoGenero(generoBuscado.genero, generoBuscado.tipos[0]).then((r) => r && navigate(r))}>Ver todos</button>;
  const rows = achados?.linhas ?? [];
  const pronto = !!achados?.completo && achados.q === q;
  const abrir = (m: MetaPreview) => { guardarBusca(q); abrirTitulo(m); };
  const comErro = rows.filter((r) => r.error);

  return (
    <Tela className="tela-busca-vs" semVoltar>
      <div className="tela-miolo">
        <h1 className="tela-titulo">Buscar</h1>
        <div className="vs-campo-busca-topo">
        {celular && <FaixaDoFundo />}
        <form className="campo-busca vs-campo-busca" onSubmit={submit} role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input autoFocus={!naRota} autoComplete="off" autoCorrect="off" spellCheck={false} type="search" enterKeyHint="search" value={input} onChange={(e) => setInput(e.target.value)}
            placeholder="Filmes, séries, animes, canais…" aria-label="Buscar" />
          {input && <button type="button" aria-label="Limpar" onClick={() => setInput("")}>×</button>}
        </form>
        </div>

        {q && <AtalhosDaBusca pessoas={achados?.pessoas} frases={frases} aoEscolher={setInput} />}
        {!q && !!recentes?.length && <BuscasRecentes termos={recentes} aoEscolher={setInput} aoTirar={tirar} aoLimpar={limpar} />}
        {!q && <IdeiasDeBusca aoEscolher={setInput} />}
        {!q && (
          <section className="vs-busca-generos">
            <h2 className="grade-titulo">Explorar por gênero</h2>
            <GradeDeGeneros aoEscolher={(g) => setInput(g.nome)} />
          </section>
        )}

        {generoBuscado && doGenero.loading && <EsqueletoGrade quantos={8} rotulo={`Buscando ${generoBuscado.rotulo.toLowerCase()}`} className="vs-busca-esqueleto" />}
        {generoBuscado && itensDoGenero.length > 0 && !umaLista && (
          <section className="vs-busca-genero">
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">{generoBuscado.rotulo} <small>gênero</small></h2>
              <div className="pilulas">{verGenero}</div>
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
          <>
            <div className="tela-vazio"><h2>Nada encontrado para “{q}”</h2><p>Tente outra palavra ou só parte do nome.</p></div>
            <IdeiasDeBusca aoEscolher={setInput} />
          </>
        )}

        {merged.length > 0 && (
          <>
            <div className="vs-busca-cabeca">
              <h2 className="grade-titulo">{entendido || (generoBuscado && itensDoGenero.length ? "Com esse nome" : <>Resultados para “{achados?.corrigido || q}”</>)} <small>{merged.length}</small></h2>
              {(veFontes() || umaLista) && <div className="pilulas">
                {umaLista && verGenero}
                {veFontes() && <button type="button" className={porAddon ? "" : "on"} onClick={() => setPorAddon(false)}>Todos juntos</button>}
                {veFontes() && <button type="button" className={porAddon ? "on" : ""} onClick={() => setPorAddon(true)}>Por add-on</button>}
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

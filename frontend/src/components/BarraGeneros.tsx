/**
 * A barra solta embaixo de Filmes, Séries e Anime (como no exemplo): Filtros
 * à esquerda, os gêneros no meio (rolam de lado, com setas no computador) e o
 * sorteio à direita. Filtros abre os catálogos (Populares, Em alta…).
 *
 * Fica solta no body, e não dentro da tela: enquanto a tela entra deslizando, o
 * que é fixo dentro dela vai junto (e aparecia só no fim). Como a barra de
 * baixo do app, ela já nasce no lugar.
 */
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ContextoSaindo } from "./shell/Tela";
import "../styles/barra-generos.css";

/** O gênero dos add-ons (em inglês, como o Cinemeta lista) em português. */
const TRADUCAO: Record<string, string> = {
  Action: "Ação", Adventure: "Aventura", Animation: "Animação", Biography: "Biografia", Comedy: "Comédia", Crime: "Crime",
  Documentary: "Documentário", Drama: "Drama", Family: "Família", Fantasy: "Fantasia", "Game-Show": "Game show", History: "História",
  Horror: "Terror", Mystery: "Mistério", Music: "Música", Musical: "Musical", News: "Notícias", "Reality-TV": "Reality", Reality: "Reality",
  Romance: "Romance", "Sci-Fi": "Ficção científica", "Science Fiction": "Ficção científica", Sport: "Esporte", Sports: "Esporte",
  "Talk-Show": "Talk show", Thriller: "Suspense", War: "Guerra", Western: "Faroeste", Short: "Curta", "Film-Noir": "Noir", Kids: "Infantil",
  Children: "Infantil", Soap: "Novela", Politics: "Política", "War & Politics": "Guerra e política", "Action & Adventure": "Ação e aventura",
  "Sci-Fi & Fantasy": "Ficção e fantasia", Adult: "Adulto", Ecchi: "Ecchi", Mecha: "Mecha", Slice: "Cotidiano", "Slice of Life": "Cotidiano",
  Supernatural: "Sobrenatural", Psychological: "Psicológico", School: "Escolar", Shounen: "Shounen", Shoujo: "Shoujo", Seinen: "Seinen",
  Isekai: "Isekai", Magic: "Magia", Martial: "Artes marciais", "Martial Arts": "Artes marciais", Space: "Espaço", Vampire: "Vampiro",
  Harem: "Harém", Historical: "Histórico", Military: "Militar", Parody: "Paródia", Samurai: "Samurai", Super: "Superpoder",
  "Super Power": "Superpoder", Demons: "Demônios", Game: "Jogos", Cars: "Carros", Police: "Policial", Dementia: "Demência",
};
export const nomeDoGenero = (g: string) => TRADUCAO[g] ?? g;

export interface OpcaoFiltro { chave: string; nome: string; ativa: boolean }

/** Quantas barras há na tela: de Filmes para Séries a nova toma o lugar da outra, sem entrar de novo. */
let naTela = 0;
/** O tamanho dos blocos que guardam o lugar dos gêneros na primeira visita. */
const VAGAS = [58, 84, 72, 64, 90, 70, 60];

export function BarraGeneros({
  generos, carregando = false, genero, aoEscolherGenero, atalho, filtros, aoEscolherFiltro, aoSortear,
}: {
  generos: string[];
  /** Os gêneros ainda estão chegando (só na primeira visita): a barra aparece com o lugar deles. */
  carregando?: boolean;
  genero: string;
  aoEscolherGenero: (g: string) => void;
  /** Um atalho no começo da lista (Anime nas Séries, Séries no Anime). */
  atalho?: { nome: string; aoEscolher: () => void; icone?: ReactNode };
  filtros: OpcaoFiltro[];
  aoEscolherFiltro: (chave: string) => void;
  aoSortear: () => void;
}) {
  const trilho = useRef<HTMLDivElement>(null);
  const [pontas, setPontas] = useState({ ini: true, fim: false });
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const saindo = useContext(ContextoSaindo);
  const [trocou] = useState(() => naTela > 0);
  useEffect(() => { naTela++; return () => { naTela--; }; }, []);

  // As setas somem nas pontas da lista.
  useEffect(() => {
    const t = trilho.current;
    if (!t) return;
    const ver = () => setPontas({ ini: t.scrollLeft < 4, fim: t.scrollLeft + t.clientWidth >= t.scrollWidth - 4 });
    ver();
    t.addEventListener("scroll", ver, { passive: true });
    const ro = new ResizeObserver(ver);
    ro.observe(t);
    return () => { t.removeEventListener("scroll", ver); ro.disconnect(); };
  }, [generos.length]);

  // O gênero escolhido fica à vista na lista.
  useEffect(() => {
    // Rola só o trilho: scrollIntoView também rolaria a página.
    const t = trilho.current;
    const el = t?.querySelector<HTMLElement>(".bg-chip.ativo");
    if (t && el) t.scrollTo({ left: el.offsetLeft - (t.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
  }, [genero]);

  const rolar = (lado: 1 | -1) => {
    const t = trilho.current;
    if (t) t.scrollBy({ left: lado * t.clientWidth * 0.7, behavior: "smooth" });
  };

  return createPortal(
    <>
      <div className={`barra-generos${trocou ? " ja-estava" : ""}${saindo ? " saindo" : ""}`} role="toolbar" aria-label="Gêneros" inert={saindo || undefined}>
        <button type="button" className={`bg-botao bg-filtros${filtrosAbertos ? " ativo" : ""}`} onClick={() => setFiltrosAbertos((v) => !v)} aria-expanded={filtrosAbertos}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
          <span>Filtros</span>
        </button>
        <span className="bg-divisor" aria-hidden="true" />
        <button type="button" className={`bg-seta${pontas.ini ? " some" : ""}`} onClick={() => rolar(-1)} aria-label="Gêneros anteriores" tabIndex={-1}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <div className="bg-trilho" ref={trilho}>
          {atalho && (
            <button type="button" className="bg-chip bg-atalho" onClick={atalho.aoEscolher}>{atalho.icone}{atalho.nome}</button>
          )}
          {carregando && VAGAS.map((l, i) => <i key={i} className="bg-vaga" style={{ width: l }} aria-hidden="true" />)}
          {generos.map((g) => (
            <button key={g} type="button" className={`bg-chip${genero === g ? " ativo" : ""}`} aria-pressed={genero === g}
              onClick={() => aoEscolherGenero(genero === g ? "" : g)}>
              {nomeDoGenero(g)}
            </button>
          ))}
        </div>
        <button type="button" className={`bg-seta${pontas.fim ? " some" : ""}`} onClick={() => rolar(1)} aria-label="Mais gêneros" tabIndex={-1}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
        </button>
        <span className="bg-divisor" aria-hidden="true" />
        <button type="button" className="bg-botao bg-sortear" onClick={aoSortear} aria-label="Sortear um título" title="Não sabe o que ver? Sorteie">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 7h3.5c2.6 0 4.1 1.4 5.5 5s2.9 5 5.5 5H21M18 14l3 3-3 3" /><path d="M3 17h3.5c1.3 0 2.3-.4 3.1-1.1M14.4 8.1C15.2 7.4 16.2 7 17.5 7H21M18 4l3 3-3 3" />
          </svg>
        </button>
      </div>
      {filtrosAbertos && (
        <div className="bg-filtros-fundo" onClick={() => setFiltrosAbertos(false)}>
          <div className="bg-filtros-painel" role="dialog" aria-label="Filtros" onClick={(e) => e.stopPropagation()}>
            <h3>Listas</h3>
            <div className="bg-filtros-lista">
              {filtros.map((f) => (
                <button key={f.chave} type="button" className={`bg-chip${f.ativa ? " ativo" : ""}`}
                  onClick={() => { setFiltrosAbertos(false); aoEscolherFiltro(f.chave); }}>{f.nome}</button>
              ))}
            </div>
            {generos.length > 0 && (
              <>
                <h3>Gêneros</h3>
                <div className="bg-filtros-lista">
                  <button type="button" className={`bg-chip${genero === "" ? " ativo" : ""}`} onClick={() => { setFiltrosAbertos(false); aoEscolherGenero(""); }}>Todos</button>
                  {generos.map((g) => (
                    <button key={g} type="button" className={`bg-chip${genero === g ? " ativo" : ""}`}
                      onClick={() => { setFiltrosAbertos(false); aoEscolherGenero(g); }}>{nomeDoGenero(g)}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}

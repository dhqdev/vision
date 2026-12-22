/**
 * As peças das telas em fileiras (trazidas do Ovion): o destaque no alto, as
 * fileiras com setas de vidro, os cartões em pé (capa), deitados (16:9, no
 * computador) e do Top 10, e a prévia que cresce com o mouse parado no cartão.
 * Os dados são os mesmos de sempre: os itens dos catálogos dos add-ons.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { MetaPreview } from "../types";
import { alternarNaLista, naLista, useBiblioteca } from "../lib/biblioteca";
import { aquecer } from "../lib/aquecer";
import { IconeMais, IconeOk, IconePlay, IconeSeta } from "./Icones";
import "../styles/telas.css";
import "../styles/cartao-deitado.css";
import "../styles/previa.css";
import "../styles/inicio.css";
import { imagemPara } from "../lib/imagens";

export interface Destaque {
  titulo: string;
  selos?: string[];
  sinopse?: string;
  /** Imagem larga do fundo; sem ela, a capa borrada. */
  fundo?: string | null;
  capa?: string | null;
  /** Capa sem texto: o logo vai por cima sem repetir o título. */
  capaLimpa?: string | null;
}

const TIPO: Record<string, string> = { movie: "Filme", series: "Série", anime: "Anime", channel: "Canal", tv: "TV" };
export const rotuloTipo = (t: string) => TIPO[t] ?? "Título";

function Imagem({ src, className, onLoad }: { src: string; className?: string; onLoad?: () => void }) {
  const [quebrou, setQuebrou] = useState(false);
  if (quebrou) return null;
  return <img className={className} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={onLoad} onError={() => setQuebrou(true)} />;
}

export function Heroi({ item, acoes, logo }: { item: Destaque | null; acoes?: ReactNode; logo?: string | null }) {
  const [logoQuebrou, setLogoQuebrou] = useState(false);
  useEffect(() => setLogoQuebrou(false), [logo]);
  if (!item) return <div className="heroi heroi-vazio" />;
  const fundo = item.fundo || null;
  const capa = item.capa || null;
  return (
    <section className={`heroi${fundo ? "" : " heroi-so-capa"}`}>
      {fundo ? (
        <img key={fundo} className="heroi-fundo" src={fundo} alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
      ) : capa ? (
        <>
          <img key={`f${capa}`} className="heroi-fundo borrado" src={capa} alt="" referrerPolicy="no-referrer" />
          <img key={capa} className="heroi-capa" src={capa} alt="" decoding="async" referrerPolicy="no-referrer" />
        </>
      ) : null}
      <div className="heroi-vinheta" />
      <div className="heroi-texto">
        {!!item.selos?.length && <div className="heroi-selos">{item.selos.map((s) => <span key={s}>{s}</span>)}</div>}
        {logo && !logoQuebrou
          ? <h1 className="heroi-logo"><img key={logo} src={logo} alt={item.titulo} referrerPolicy="no-referrer" onError={() => setLogoQuebrou(true)} /></h1>
          : <h1>{item.titulo}</h1>}
        {item.sinopse && <p>{item.sinopse}</p>}
        {acoes && <div className="heroi-acoes">{acoes}</div>}
      </div>
    </section>
  );
}

export function HeroiCartaz({ item, logo, linha, acoes, aoAbrir }: {
  item: Destaque | null;
  logo?: string | null;
  linha?: ReactNode[];
  acoes?: ReactNode;
  aoAbrir?: () => void;
}) {
  const [logoQuebrou, setLogoQuebrou] = useState(false);
  useEffect(() => setLogoQuebrou(false), [logo]);
  if (!item) return <div className="heroi-cartaz heroi-cartaz-vazio" aria-hidden="true"><div className="heroi-cartaz-moldura" /></div>;
  // A capa comum já traz o título desenhado: com ela, nada de logo por cima
  // (o nome aparecia duas vezes). Com a capa sem texto do TMDB, vai o logo.
  const capa = item.capa || null;
  const imagem = item.capaLimpa || item.fundo || item.capa || null;
  const tituloNaCapa = !item.capaLimpa && !item.fundo && !!item.capa;
  return (
    <section className={`heroi-cartaz${tituloNaCapa ? " titulo-na-capa" : ""}`}>
      {capa && <img className="heroi-cartaz-aura" src={capa} alt="" aria-hidden="true" fetchPriority="low" referrerPolicy="no-referrer" />}
      <div className="heroi-cartaz-moldura" onClick={aoAbrir} role="button" tabIndex={-1}>
        {imagem && (
          <img key={imagem} className={`heroi-cartaz-img${imagem === item.fundo ? "" : " heroi-cartaz-img-capa"}`} src={imagem} alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
        )}
        {imagem !== item.fundo && item.fundo && (
          <img key={`l${item.fundo}`} className="heroi-cartaz-img heroi-cartaz-img-larga" src={item.fundo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        )}
        <div className="heroi-cartaz-veu" />
        <div className="heroi-cartaz-texto">
          {tituloNaCapa
            ? <h1 className="visualmente-oculto">{item.titulo}</h1>
            : logo && !logoQuebrou
              ? <img key={logo} className="heroi-cartaz-logo" src={logo} alt={item.titulo} referrerPolicy="no-referrer" onError={() => setLogoQuebrou(true)} />
              : <h1>{item.titulo}</h1>}
          {!!linha?.length && <p className="heroi-cartaz-linha">{linha.map((t, i) => <span key={i}>{t}</span>)}</p>}
          {item.sinopse && <p className="heroi-cartaz-sinopse">{item.sinopse}</p>}
          {acoes && <div className="heroi-cartaz-acoes" onClick={(e) => e.stopPropagation()}>{acoes}</div>}
        </div>
      </div>
    </section>
  );
}

export function CartaoRanking({ posicao, titulo, capa, aoAbrir }: { posicao: number; titulo: string; capa?: string | null; aoAbrir: () => void }) {
  return (
    <button className="cartao-ranking" onClick={aoAbrir} title={titulo} aria-label={`${posicao}º: ${titulo}`}>
      <span className="cartao-ranking-num" aria-hidden="true">{posicao}</span>
      <div className="cartao-capa-img">
        {capa ? <Imagem src={imagemPara(capa, "capa") ?? capa} /> : <span aria-hidden="true">{titulo.charAt(0)}</span>}
      </div>
    </button>
  );
}

interface PropsFileira {
  className?: string;
  titulo: ReactNode;
  children: ReactNode;
  aoVerTodos?: () => void;
  rotuloVerTodos?: string;
}

export function Fileira({ titulo, children, aoVerTodos, rotuloVerTodos = "Ver todos", className = "" }: PropsFileira) {
  const trilho = useRef<HTMLDivElement>(null);
  const [borda, setBorda] = useState({ esq: false, dir: true });
  const medir = () => {
    const el = trilho.current;
    if (!el) return;
    const esq = el.scrollLeft > 4;
    const dir = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setBorda((prev) => (prev.esq !== esq || prev.dir !== dir ? { esq, dir } : prev));
  };
  const corre = borda.esq || borda.dir;
  useEffect(() => {
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);
  const rolar = (sentido: number) => trilho.current?.scrollBy({ left: sentido * trilho.current.clientWidth * 0.85, behavior: "smooth" });

  return (
    <section className={`fileira ${className}`}>
      <header>
        <h2>{titulo}</h2>
        {aoVerTodos && <button className="fileira-ver" onClick={aoVerTodos}>{rotuloVerTodos} ›</button>}
      </header>
      <div className="fileira-corpo">
        {corre && (
          <button type="button" className="fileira-seta esq" onClick={() => rolar(-1)} disabled={!borda.esq} aria-label="Anterior" tabIndex={-1}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
          </button>
        )}
        <div className="fileira-trilho" ref={trilho} onScroll={medir}>{children}</div>
        {corre && (
          <button type="button" className="fileira-seta dir" onClick={() => rolar(1)} disabled={!borda.dir} aria-label="Próximo" tabIndex={-1}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </section>
  );
}

export function CartaoCapa({ titulo, capa, rotulo, progresso, aoAbrir, aoRemover, extra, selo, formato }: {
  titulo: string;
  capa?: string | null;
  rotulo?: string;
  /** 0 a 1: a barrinha do "Continuar assistindo". */
  progresso?: number;
  aoAbrir: () => void;
  aoRemover?: () => void;
  extra?: ReactNode;
  selo?: string;
  /** Formato da capa do add-on (poster, landscape, square). */
  formato?: string;
}) {
  const card = (
    <button className={`cartao-capa${formato === "landscape" ? " cartao-capa-larga" : formato === "square" ? " cartao-capa-quadrada" : ""}`} onClick={aoAbrir} title={titulo}>
      <div className="cartao-capa-img">
        {capa ? <Imagem src={imagemPara(capa, "capa") ?? capa} /> : <span aria-hidden="true">{titulo.charAt(0)}</span>}
        {selo && <em className="cartao-capa-selo">{selo}</em>}
        {progresso != null && <i className="cartao-capa-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
        {extra}
      </div>
      <strong>{titulo}</strong>
      {rotulo && <small>{rotulo}</small>}
    </button>
  );
  if (!aoRemover) return card;
  return (
    <div className="cartao-capa-wrap">
      {card}
      <button
        type="button"
        className="cartao-capa-remover"
        title="Remover de Continuar assistindo"
        aria-label={`Remover ${titulo} de Continuar assistindo`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); aoRemover(); }}
      >
        ×
      </button>
    </div>
  );
}

/* ───────────── prévia do cartão (computador) ───────────── */

interface DadosPrevia {
  meta: MetaPreview;
  larga: string | null;
  rotulo?: string;
  progresso?: number;
  el: HTMLElement;
  aoAbrir: () => void;
  aoAssistir?: () => void;
}

let previaAtual: DadosPrevia | null = null;
const ouvintesPrevia = new Set<() => void>();
const avisarPrevia = () => ouvintesPrevia.forEach((f) => f());
const assinarPrevia = (f: () => void) => { ouvintesPrevia.add(f); return () => { ouvintesPrevia.delete(f); }; };
const lerPrevia = () => previaAtual;
function abrirPrevia(d: DadosPrevia) {
  previaAtual = d;
  avisarPrevia();
  // O mouse parou no cartão: a ficha e as fontes já vão sendo pedidas.
  aquecer(d.meta.type, d.meta.id, { ano: d.meta.releaseInfo });
}
export function fecharPrevia(de?: HTMLElement) {
  if (!previaAtual || (de && previaAtual.el !== de)) return;
  previaAtual = null;
  avisarPrevia();
}

/** Espera do mouse parado antes de abrir a prévia (passar por cima não abre). */
const ESPERA_PREVIA = 420;

export function CartaoDeitado({ meta, rotulo, progresso, aoAbrir, aoAssistir, aoRemover }: {
  meta: MetaPreview;
  /** A linha embaixo do nome (tipo e ano, ou o episódio). */
  rotulo?: string;
  /** 0 a 1: a barrinha do Continuar assistindo. */
  progresso?: number;
  aoAbrir: () => void;
  aoAssistir?: () => void;
  aoRemover?: () => void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const larga = meta.background || (meta.posterShape === "landscape" ? meta.poster ?? null : null);
  const capa = meta.poster || null;
  const [carregou, setCarregou] = useState(false);
  const espera = useRef(0);
  const dados = useRef({ meta, larga, rotulo, progresso, aoAbrir, aoAssistir });
  useEffect(() => { dados.current = { meta, larga, rotulo, progresso, aoAbrir, aoAssistir }; });
  useEffect(() => {
    const el = raiz.current;
    return () => { window.clearTimeout(espera.current); if (el) fecharPrevia(el); };
  }, []);
  const entrar = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => {
      const el = raiz.current;
      if (!el?.matches(":hover")) return;
      abrirPrevia({ ...dados.current, el });
    }, ESPERA_PREVIA);
  };

  return (
    <div className="cartao-deitado" ref={raiz}>
      <button
        type="button"
        className="cartao-deitado-abrir"
        onClick={() => { fecharPrevia(); aoAbrir(); }}
        onPointerEnter={entrar}
        onPointerLeave={() => window.clearTimeout(espera.current)}
        aria-label={meta.name}
      >
        <span className={`cartao-deitado-img${carregou ? " carregou" : ""}`}>
          {larga ? <Imagem key={larga} src={imagemPara(larga, "fundo") ?? larga} onLoad={() => setCarregou(true)} />
            : capa ? <Imagem key={capa} className="so-capa" src={imagemPara(capa, "capa") ?? capa} onLoad={() => setCarregou(true)} /> : null}
          {progresso != null && <i className="cartao-deitado-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
          <em className="cartao-deitado-nome">{meta.name}</em>
        </span>
        <span className="cartao-deitado-info">
          <strong>{meta.name}</strong>
          {rotulo && <small>{rotulo}</small>}
        </span>
      </button>
      {aoRemover && (
        <button type="button" className="cartao-deitado-remover" title="Remover de Continuar assistindo"
          aria-label={`Remover ${meta.name} de Continuar assistindo`} tabIndex={-1}
          onClick={(e) => { e.stopPropagation(); aoRemover(); }}>×</button>
      )}
    </div>
  );
}

function PainelPrevia({ d, aoSair }: { d: DadosPrevia; aoSair: () => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  useBiblioteca();
  const m = d.meta;
  const lista = naLista(m.type, m.id);
  const r = d.el.getBoundingClientRect();
  const largura = Math.round(Math.max(330, Math.min(r.width * 1.5, 520)));
  const altImg = (largura * 9) / 16;
  const esquerda = Math.round(Math.min(Math.max(12, r.left + r.width / 2 - largura / 2), window.innerWidth - largura - 12));
  const [topo, setTopo] = useState(() => Math.max(8, Math.round(r.top + r.height / 2 - altImg / 2)));
  useLayoutEffect(() => {
    const h = caixa.current?.offsetHeight ?? 0;
    if (h && topo + h > window.innerHeight - 8) setTopo(Math.max(8, window.innerHeight - 8 - h));
  }, [topo]);
  const origem = `${Math.round(r.left + r.width / 2 - esquerda)}px ${Math.round(r.top + r.height / 2 - topo)}px`;

  const meta: ReactNode[] = [<span key="t">{rotuloTipo(m.type)}</span>];
  if (m.imdbRating) meta.push(<b key="n" className="previa-nota">★ {m.imdbRating}</b>);
  if (m.runtime) meta.push(<span key="d">{m.runtime}</span>);
  if (m.releaseInfo) meta.push(<span key="a">{m.releaseInfo}</span>);
  const generos = (m.genres ?? []).slice(0, 3);

  return (
    <div ref={caixa} className="previa" style={{ left: esquerda, top: topo, width: largura, transformOrigin: origem, ["--previa-ini" as string]: String(r.width / largura) }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") aoSair(); }} role="dialog" aria-label={m.name}>
      <button type="button" className="previa-img" onClick={() => { aoSair(); d.aoAbrir(); }} tabIndex={-1} aria-label={`Mais informações de ${m.name}`}>
        {d.larga ? <img src={imagemPara(d.larga, "fundo")} alt="" referrerPolicy="no-referrer" />
          : m.poster ? <img className="so-capa" src={imagemPara(m.poster, "capa")} alt="" referrerPolicy="no-referrer" /> : null}
        <em>{m.name}</em>
        {d.progresso != null && <i className="previa-prog"><b style={{ width: `${Math.round(Math.min(1, d.progresso) * 100)}%` }} /></i>}
      </button>
      <div className="previa-corpo">
        <div className="previa-botoes">
          <button type="button" className="previa-play" onClick={() => { aoSair(); (d.aoAssistir ?? d.aoAbrir)(); }} title="Assistir" aria-label={`Assistir ${m.name}`}><IconePlay /></button>
          <button type="button" className={`previa-redondo${lista ? " ativo" : ""}`} onClick={() => { void alternarNaLista(m).catch(() => undefined); }}
            title={lista ? "Tirar da Minha lista" : "Adicionar à Minha lista"} aria-pressed={lista}>{lista ? <IconeOk /> : <IconeMais />}</button>
          <button type="button" className="previa-redondo previa-detalhes" onClick={() => { aoSair(); d.aoAbrir(); }} title="Mais informações" aria-label="Mais informações"><IconeSeta /></button>
        </div>
        <div className="previa-meta">{meta}</div>
        {d.rotulo && <div className="previa-rotulo">{d.rotulo}</div>}
        {generos.length > 0 && <div className="previa-generos">{generos.map((g) => <span key={g}>{g}</span>)}</div>}
        {m.description && <p className="previa-sinopse">{m.description}</p>}
      </div>
    </div>
  );
}

/** Montada uma vez no App; abre com o mouse parado num cartão deitado. */
export function PreviaCartao() {
  const d = useSyncExternalStore(assinarPrevia, lerPrevia, lerPrevia);
  useEffect(() => {
    if (!d) return;
    const fechar = () => fecharPrevia();
    const aoRolar = (e: Event) => { if (!(e.target instanceof Node) || !document.querySelector(".previa")?.contains(e.target)) fechar(); };
    window.addEventListener("scroll", aoRolar, true);
    window.addEventListener("blur", fechar);
    window.addEventListener("resize", fechar);
    window.addEventListener("hashchange", fechar);
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    window.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("scroll", aoRolar, true);
      window.removeEventListener("blur", fechar);
      window.removeEventListener("resize", fechar);
      window.removeEventListener("hashchange", fechar);
      window.removeEventListener("keydown", tecla);
    };
  }, [d]);
  if (!d || !d.el.isConnected) return null;
  return createPortal(<PainelPrevia key={`${d.meta.type}|${d.meta.id}`} d={d} aoSair={() => fecharPrevia()} />, document.body);
}

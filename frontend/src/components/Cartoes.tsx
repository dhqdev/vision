/**
 * As peças das telas em fileiras (trazidas do Ovion): o destaque no alto, as
 * fileiras com setas de vidro, os cartões em pé (capa), deitados (16:9, no
 * computador) e do Top 10. Com o mouse em cima, o cartão cresce um pouco e
 * mostra o play, o nome, o ano e a nota.
 * Os dados são os mesmos de sempre: os itens dos catálogos dos add-ons.
 */
import { LogoTitulo } from "./LogoTitulo";
import { Children, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { MetaPreview } from "../types";
import { aquecer } from "../lib/aquecer";
import { IconePlay } from "./Icones";
import { NO_DEDO, SEM_MOUSE } from "./tela";
import "../styles/telas.css";
import "../styles/cartao-deitado.css";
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

/** Uma imagem que some se não carregar; `senao` é o que fica no lugar dela. */
function Imagem({ src, className, onLoad, senao = null }: { src: string; className?: string; onLoad?: () => void; senao?: ReactNode }) {
  const [quebrou, setQuebrou] = useState(false);
  if (quebrou) return senao;
  return <img className={className} src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onLoad={onLoad} onError={() => setQuebrou(true)} />;
}

export function Heroi({ item, acoes, logo }: { item: Destaque | null; acoes?: ReactNode; logo?: string | null }) {
  if (!item) return <div className="heroi heroi-vazio" />;
  const fundo = imagemPara(item.fundo, "tela") ?? null;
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
        <LogoTitulo src={logo} alt={item.titulo} envolver={(img) => <h1 className="heroi-logo">{img}</h1>} senao={<h1>{item.titulo}</h1>} />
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
  if (!item) return <div className="heroi-cartaz heroi-cartaz-vazio" aria-hidden="true"><div className="heroi-cartaz-moldura" /></div>;
  // A capa comum já traz o título desenhado: com ela, nada de logo por cima
  // (o nome aparecia duas vezes). Com a capa sem texto do TMDB, vai o logo.
  const capa = item.capa || null;
  const fundo = imagemPara(item.fundo, "tela") ?? null;
  const imagem = item.capaLimpa || fundo || item.capa || null;
  const tituloNaCapa = !item.capaLimpa && !item.fundo && !!item.capa;
  return (
    <section className={`heroi-cartaz${tituloNaCapa ? " titulo-na-capa" : ""}`}>
      {capa && <img className="heroi-cartaz-aura" src={capa} alt="" aria-hidden="true" fetchPriority="low" referrerPolicy="no-referrer" />}
      <div className="heroi-cartaz-moldura" onClick={aoAbrir} role="button" tabIndex={-1}>
        {imagem && (
          <img key={imagem} className={`heroi-cartaz-img${imagem === fundo ? "" : " heroi-cartaz-img-capa"}`} src={imagem} alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer" />
        )}
        {imagem !== fundo && fundo && (
          <img key={`l${fundo}`} className="heroi-cartaz-img heroi-cartaz-img-larga" src={fundo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        )}
        <div className="heroi-cartaz-veu" />
        <div className="heroi-cartaz-texto">
          {tituloNaCapa
            ? <h1 className="visualmente-oculto">{item.titulo}</h1>
            : <LogoTitulo className="heroi-cartaz-logo" src={logo} alt={item.titulo} senao={<h1>{item.titulo}</h1>} />}
          {!!linha?.length && <p className="heroi-cartaz-linha">{linha.map((t, i) => <span key={i}>{t}</span>)}</p>}
          {item.sinopse && <p className="heroi-cartaz-sinopse">{item.sinopse}</p>}
          {acoes && <div className="heroi-cartaz-acoes" onClick={(e) => e.stopPropagation()}>{acoes}</div>}
        </div>
      </div>
    </section>
  );
}

/** A capa de um cartão; sem ela (ou se ela não carregar), a primeira letra do título. */
function CapaOuLetra({ capa, titulo }: { capa?: string | null; titulo: string }) {
  const letra = <span aria-hidden="true">{titulo.charAt(0)}</span>;
  return capa ? <Imagem key={capa} src={imagemPara(capa, "capa") ?? capa} senao={letra} /> : letra;
}

export function CartaoRanking({ posicao, titulo, capa, aoAbrir }: { posicao: number; titulo: string; capa?: string | null; aoAbrir: () => void }) {
  return (
    <button className="cartao-ranking" onClick={aoAbrir} title={titulo} aria-label={`${posicao}º: ${titulo}`}>
      <span className="cartao-ranking-num" aria-hidden="true">{posicao}</span>
      <div className="cartao-capa-img">
        <CapaOuLetra capa={capa} titulo={titulo} />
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

/**
 * No celular e no tablet, cada fileira monta só o que cabe na tela (deitada) e
 * uma folga; o resto entra quando ela anda para o lado. São uns 8 cartões em vez
 * de 20, em dezenas de fileiras: a tela abre e troca de aba bem mais rápido.
 */
const PRIMEIROS = NO_DEDO ? Math.ceil(Math.max(window.screen.width, window.screen.height) / 150) + 2 : Infinity;

export function Fileira({ titulo, children, aoVerTodos, rotuloVerTodos = "Ver todos", className = "" }: PropsFileira) {
  const trilho = useRef<HTMLDivElement>(null);
  const [andou, setAndou] = useState(false);
  const cartoes = Children.toArray(children);
  const longa = cartoes.length > PRIMEIROS + 2;
  const cortada = longa && !andou;
  const mostrarTudo = cortada ? () => setAndou(true) : undefined;
  const [borda, setBorda] = useState({ esq: false, dir: true });
  const medir = () => {
    const el = trilho.current;
    if (!el) return;
    const esq = el.scrollLeft > 4;
    const dir = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setBorda((prev) => (prev.esq !== esq || prev.dir !== dir ? { esq, dir } : prev));
  };
  const corre = !NO_DEDO && (borda.esq || borda.dir);
  // As setas são de quem usa mouse ou controle. E só mede quando a fileira chega perto da tela: medir
  // as vinte ao abrir obrigaria o navegador a montar também as que ninguém vê.
  const perto = useRef(false);
  useEffect(() => {
    const el = trilho.current;
    if (!el || NO_DEDO) return;
    const io = new IntersectionObserver((v) => { perto.current = v[v.length - 1].isIntersecting; if (perto.current) medir(); }, { rootMargin: "300px 0px" });
    const aoMudarJanela = () => { if (perto.current) medir(); };
    io.observe(el);
    window.addEventListener("resize", aoMudarJanela);
    return () => { io.disconnect(); window.removeEventListener("resize", aoMudarJanela); };
  }, []);
  // Na busca, a fileira muda de tamanho a cada letra: a seta não pode ficar sem ter para onde ir.
  useEffect(() => { if (perto.current) medir(); }, [cartoes.length]);
  const rolar = (sentido: number) => trilho.current?.scrollBy({ left: sentido * trilho.current.clientWidth * 0.85, behavior: "smooth" });

  return (
    <section className={`fileira ${className}${longa ? " fileira-longa" : ""}`}>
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
        <div className="fileira-trilho" ref={trilho} onScroll={NO_DEDO ? mostrarTudo : medir} onFocus={mostrarTudo}>
          {cortada ? cartoes.slice(0, PRIMEIROS) : cartoes}
        </div>
        {corre && (
          <button type="button" className="fileira-seta dir" onClick={() => rolar(1)} disabled={!borda.dir} aria-label="Próximo" tabIndex={-1}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </section>
  );
}

export function CartaoCapa({ titulo, capa, rotulo, progresso, aoAbrir, aoRemover, extra, selo, formato, nota }: {
  titulo: string;
  capa?: string | null;
  rotulo?: string;
  /** A nota (IMDb) que aparece com o mouse em cima, ao lado do ano. */
  nota?: string;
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
        <CapaOuLetra capa={capa} titulo={titulo} />
        {selo && <em className="cartao-capa-selo">{selo}</em>}
        {progresso != null && <i className="cartao-capa-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
        {extra}
        {!SEM_MOUSE && !extra && capa && <SobreOCartao nome={titulo} ano={progresso != null ? rotulo : anoDe(rotulo)} nota={nota} />}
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

/* ───────────── por cima do cartão (computador) ───────────── */

/** O mouse parado no cartão: a ficha e as fontes já vão sendo pedidas. */
const ESPERA_AQUECER = 350;

/** O ano do título ("2016–2019" → "2016"). */
const anoDe = (r?: string) => r?.match(/\b(19|20)\d{2}\b/)?.[0] ?? r ?? "";

/**
 * O que aparece com o mouse em cima: o play no meio, o nome e a linha do ano
 * com a nota. O cartão só cresce um pouco (nada de painel por cima da fileira).
 */
function SobreOCartao({ nome, ano, nota, aoAssistir }: { nome: string; ano?: string; nota?: string; aoAssistir?: () => void }) {
  const play = <IconePlay tamanho={22} />;
  return (
    <span className="cartao-sobre" aria-hidden="true">
      {aoAssistir
        ? <button type="button" className="cartao-sobre-play" tabIndex={-1} title={`Assistir ${nome}`} onClick={(e) => { e.stopPropagation(); aoAssistir(); }}>{play}</button>
        : <i className="cartao-sobre-play">{play}</i>}
      <b className="cartao-sobre-nome">{nome}</b>
      {(ano || nota) && (
        <small className="cartao-sobre-linha">
          {ano && <span>{ano}</span>}
          {nota && <span className="cartao-sobre-nota"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z" /></svg>{nota}</span>}
        </small>
      )}
    </span>
  );
}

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
  const larga = meta.background || (meta.posterShape === "landscape" ? meta.poster ?? null : null);
  const capa = meta.poster || null;
  const [carregou, setCarregou] = useState(false);
  const espera = useRef(0);
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const entrar = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => aquecer(meta.type, meta.id, { ano: meta.releaseInfo }), ESPERA_AQUECER);
  };

  return (
    <div className="cartao-deitado" onPointerEnter={entrar} onPointerLeave={() => window.clearTimeout(espera.current)}>
      <button type="button" className="cartao-deitado-abrir" onClick={aoAbrir} aria-label={meta.name}>
        <span className={`cartao-deitado-img${carregou ? " carregou" : ""}`}>
          {larga ? <Imagem key={larga} src={imagemPara(larga, "cartao") ?? larga} onLoad={() => setCarregou(true)} />
            : capa ? <Imagem key={capa} className="so-capa" src={imagemPara(capa, "capa") ?? capa} onLoad={() => setCarregou(true)} /> : null}
          {progresso != null && <i className="cartao-deitado-prog"><b style={{ width: `${Math.round(Math.min(1, progresso) * 100)}%` }} /></i>}
          <em className="cartao-deitado-nome">{meta.name}</em>
        </span>
        <span className="cartao-deitado-info">
          <strong>{meta.name}</strong>
          {rotulo && <small>{rotulo}</small>}
        </span>
      </button>
      {!SEM_MOUSE && (
        <span className="cartao-deitado-sobre">
          <SobreOCartao nome={meta.name} ano={progresso != null ? rotulo : anoDe(meta.releaseInfo)} nota={meta.imdbRating} aoAssistir={aoAssistir ?? aoAbrir} />
        </span>
      )}
      {aoRemover && (
        <button type="button" className="cartao-deitado-remover" title="Remover de Continuar assistindo"
          aria-label={`Remover ${meta.name} de Continuar assistindo`} tabIndex={-1}
          onClick={(e) => { e.stopPropagation(); aoRemover(); }}>×</button>
      )}
    </div>
  );
}

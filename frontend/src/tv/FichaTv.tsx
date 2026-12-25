/**
 * A ficha de um título na TV: a imagem na tela toda, o logo, a sinopse e os
 * botões; descendo, os episódios, o áudio e a qualidade, títulos parecidos e o
 * elenco. Quem sabe tudo do título (e escolhe a fonte) é a ficha do site
 * (pages/Detail); aqui é só o desenho.
 */
import { buildQrSvg } from "../admin/qrCode";
import { LogoTitulo } from "../components/LogoTitulo";
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { pausarClima } from "../epoca/efeitos";
import { abrirTitulo } from "../lib/abrir";
import { imagemPara } from "../lib/imagens";
import { parecidosCom } from "../lib/porGenero";
import { navigate, withQuery } from "../router";
import type { MetaPreview } from "../types";
import { aoTeclar, aoVoltar } from "./controle";
import { Fila, Secoes } from "./Secoes";
import { avisarNaTv } from "./tv";
import { abrirNoYoutube, tocaYoutube } from "./youtube";

export interface EpisodioTv {
  id: string;
  numero?: number;
  nome: string;
  sinopse?: string;
  imagem?: string;
  data?: string;
  duracao?: string;
  assistido: boolean;
  fracao: number;
  /** O próximo a ver. */
  daVez: boolean;
}

export interface DadosDaFicha {
  type: string;
  id: string;
  titulo: string;
  logo?: string | null;
  fundo?: string | null;
  capa?: string | null;
  sinopse?: string;
  generos: string[];
  ano?: string;
  nota?: string;
  idade?: string;
  tempo?: string;
  /** "4K", "Dolby Vision"… */
  selos: string[];
  direcao?: string;
  /** A ficha completa ainda vem; o que a tela anterior sabia do título já aparece. */
  carregando?: boolean;
  erro?: string;
  tentar?: () => void;
  serie: boolean;
  temporadas: { n: number; nome: string }[];
  temporada: number;
  aoTemporada: (n: number) => void;
  episodios: EpisodioTv[];
  aoEpisodio: (id: string) => void;
  aoMarcarEpisodio: (id: string, visto: boolean) => void;
  /** "Assistir", "Continuar T1 E4"… */
  rotulo: string;
  fracao: number;
  faltam: number;
  podeAssistir: boolean;
  assistir: () => void;
  naLista: boolean;
  alternarLista: () => void;
  visto: boolean;
  alternarVisto?: () => void;
  trailer?: string;
  elenco: { nome: string; papel?: string; foto?: string }[];
  fontes?: ReactNode;
}

const COR_IDADE: Record<string, string> = { L: "#0a9b4a", "10": "#0f7dc2", "12": "#c99700", "14": "#e2711d", "16": "#c81d25", "18": "#111" };
const t = { viewBox: "0 0 24 24", width: 30, height: 30, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const IconeOlho = () => <svg {...t}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>;
const IconeTrailer = () => <svg {...t}><rect x="2" y="5" width="20" height="14" rx="3" /><path d="m10 9 5 3-5 3z" /></svg>;

export function FichaTv(p: DadosDaFicha) {
  const [trailer, setTrailer] = useState<"" | "aqui" | "celular">("");
  const abrirTrailer = async () => { if (tocaYoutube()) setTrailer("aqui"); else if (!(await abrirNoYoutube(p.trailer!))) setTrailer("celular"); };
  // O que está abaixo da dobra (o elenco, os parecidos) entra depois que a página apareceu, ou no primeiro toque do controle.
  const [resto, setResto] = useState(false);
  useEffect(() => {
    if (p.carregando || resto) return;
    const depois = window.setTimeout(() => setResto(true), 900);
    const tirar = aoTeclar(() => { setResto(true); return false; });
    return () => { window.clearTimeout(depois); tirar(); };
  }, [p.carregando, resto]);
  const idade = p.idade?.toUpperCase().replace(/ANOS?|LIVRE/, (x) => (x === "LIVRE" ? "L" : "")).trim();
  if (p.erro) {
    return (
      <div className="tv-ficha tv-vazia">
        <h1>Não deu para abrir este título</h1>
        <p>{p.erro}</p>
        <button type="button" className="tv-botao principal" onClick={p.tentar}>Tentar de novo</button>
      </div>
    );
  }
  return (
    <div className="tv-ficha">
      <div className="tvf-fundo" aria-hidden="true">
        {(p.fundo || p.capa) && <img key={p.fundo || p.capa} className={p.fundo ? "" : "so-capa"} src={imagemPara(p.fundo, "tela") ?? imagemPara(p.capa, "capa") ?? ""} alt="" referrerPolicy="no-referrer" />}
        <i />
      </div>
      <Secoes>
        <section className="tvf-alto">
          <LogoTitulo src={p.logo} alt={p.titulo} envolver={(img) => <h1 className="tvf-logo">{img}</h1>} senao={<h1>{p.titulo}</h1>} />
          <p className="tv-vitrine-linha">
            {p.nota && <span className="tv-nota">★ {p.nota}</span>}
            {idade && <span className="tv-idade" style={{ background: COR_IDADE[idade] ?? "#333" }}>{idade}</span>}
            {[p.ano, p.tempo].filter(Boolean).map((x) => <span key={x}>{x}</span>)}
            {p.selos.map((s) => <span key={s} className="tvf-selo">{s}</span>)}
            {p.generos.length > 0 && <span>{p.generos.slice(0, 3).join(" · ")}</span>}
          </p>
          <p className="tvf-sinopse">{p.sinopse}</p>
          {p.direcao && <p className="tvf-direcao"><span>{p.serie ? "Criação" : "Direção"}</span> {p.direcao}</p>}
          <div className="tvf-botoes" data-tv-linha="" data-tv-memoria="">
            <button type="button" className="tv-botao principal" data-tv-inicio="" disabled={!p.podeAssistir} onClick={p.assistir}>
              <IconePlay tamanho={30} /> {p.rotulo}
              {p.faltam > 0 && <small>faltam {p.faltam} min</small>}
              {p.fracao > 0 && <span className="tvf-barra" aria-hidden="true"><i style={{ width: `${Math.round(p.fracao * 100)}%` }} /></span>}
            </button>
            {!p.carregando && <button type="button" className="tv-botao" aria-pressed={p.naLista} onClick={p.alternarLista}>{p.naLista ? <IconeOk tamanho={30} /> : <IconeMais tamanho={30} />} Minha lista</button>}
            {!p.carregando && p.alternarVisto && <button type="button" className="tv-botao" onClick={p.alternarVisto}>{p.visto ? <IconeOk tamanho={30} /> : <IconeOlho />} {p.visto ? "Visto" : "Já vi"}</button>}
            {p.trailer && <button type="button" className="tv-botao" onClick={() => void abrirTrailer()}><IconeTrailer /> Trailer</button>}
          </div>
        </section>
        {p.serie && p.episodios.length > 0 && <Episodios {...p} />}
        {p.fontes}
        {resto && <Parecidos type={p.type} id={p.id} />}
        {resto && p.elenco.length > 0 && (
          <section className="tvf-bloco">
            <h2>Elenco</h2>
            <Fila className="tvf-elenco">
              {p.elenco.slice(0, 18).map((e) => (
                <button key={e.nome + e.papel} type="button" className="tvf-pessoa" onClick={() => navigate(withQuery("/search", { q: e.nome }))}>
                  <span className="tvf-foto">{e.foto ? <img src={e.foto} alt="" loading="lazy" referrerPolicy="no-referrer" /> : e.nome.charAt(0)}</span>
                  <b>{e.nome}</b>
                  {e.papel && <small>{e.papel}</small>}
                </button>
              ))}
            </Fila>
          </section>
        )}
      </Secoes>
      {trailer === "aqui" && p.trailer && <TrailerTv id={p.trailer} titulo={p.titulo} aoFechar={() => setTrailer("")} />}
      {trailer === "celular" && p.trailer && <TrailerNoCelular id={p.trailer} titulo={p.titulo} aoFechar={() => setTrailer("")} />}
    </div>
  );
}

/** Quantos episódios já estão na página além do que está em foco (cabem 3 e meio na tela). */
const EPISODIOS_ALEM = 8;

function Episodios({ temporadas, temporada, aoTemporada, episodios, aoEpisodio, aoMarcarEpisodio, fundo }: DadosDaFicha) {
  const caixa = useRef<HTMLElement>(null);
  const marcar = useRef(aoMarcarEpisodio);
  marcar.current = aoMarcarEpisodio;
  // Segurar o OK num episódio marca (ou desmarca) como visto.
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const f = (e: Event) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ep]");
      if (!b?.dataset.ep) return;
      const visto = b.dataset.visto !== "1";
      marcar.current(b.dataset.ep, visto);
      avisarNaTv(visto ? "Marcado como visto" : "Desmarcado");
    };
    el.addEventListener("tv:segurar", f);
    return () => el.removeEventListener("tv:segurar", f);
  }, []);
  const daVez = episodios.findIndex((e) => e.daVez);
  // Uma temporada pode ter mais de cem episódios: os da frente entram na página conforme o foco anda.
  const [foco, setFoco] = useState({ temporada, i: 0 });
  const ate = Math.max(daVez, foco.temporada === temporada ? foco.i : 0) + EPISODIOS_ALEM;
  const focou = (e: FocusEvent<HTMLElement>) => {
    const i = episodios.findIndex((x) => x.id === (e.target as HTMLElement).dataset.ep);
    if (i >= 0) setFoco((f) => (f.temporada === temporada && f.i >= i ? f : { temporada, i }));
  };
  return (
    <section ref={caixa} className="tvf-bloco tvf-episodios" data-tv-pilha="" data-tv-aberta="" onFocus={focou}>
      <div className="tvf-cabeca"><h2>Episódios</h2><small>Segure OK para marcar como visto</small></div>
      {temporadas.length > 1 && (
        <Fila rotulo="Temporadas" className="tvf-temporadas">
          {temporadas.map((s) => <button key={s.n} type="button" className={`tv-pilula${s.n === temporada ? " ativa" : ""}`} aria-pressed={s.n === temporada} onClick={() => aoTemporada(s.n)}>{s.nome}</button>)}
        </Fila>
      )}
      <Fila key={temporada} rotulo="Episódios">
        {episodios.slice(0, ate + 1).map((e, i) => (
          <button key={e.id} type="button" className={`tvf-ep${e.assistido ? " visto" : ""}`} data-ep={e.id} data-visto={e.assistido ? "1" : "0"} data-tv-segura=""
            aria-current={i === daVez ? "true" : undefined} onClick={() => aoEpisodio(e.id)}>
            <span className="tvf-ep-img">
              {e.imagem || fundo ? <img className={e.imagem ? "" : "fraca"} src={imagemPara(e.imagem || fundo || "", "cartao")} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : null}
              {!e.imagem && <em>{e.numero ?? "•"}</em>}
              {e.assistido ? <b className="tvf-ep-selo">✓ Visto</b> : e.daVez ? <b className="tvf-ep-selo vez">▶ Próximo</b> : null}
              {e.fracao > 0 && !e.assistido && <i className="tvc-progresso"><b style={{ width: `${Math.round(e.fracao * 100)}%` }} /></i>}
            </span>
            <strong>{e.numero !== undefined ? `${e.numero}. ` : ""}{e.nome}</strong>
            <small>{[e.data, e.duracao].filter(Boolean).join(" · ")}</small>
            <span className="tvf-ep-sinopse">{e.sinopse}</span>
          </button>
        ))}
      </Fila>
    </section>
  );
}

function Parecidos({ type, id }: { type: string; id: string }) {
  const [itens, setItens] = useState<MetaPreview[]>([]);
  useEffect(() => {
    let vivo = true;
    setItens([]);
    // Depois da ficha e das fontes: não disputa a internet com o Assistir.
    const espera = window.setTimeout(() => { void parecidosCom(type, id).then((r) => { if (vivo) setItens(r.itens.slice(0, 20)); }).catch(() => undefined); }, 400);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [type, id]);
  if (itens.length < 4) return null;
  return (
    <section className="tvf-bloco">
      <h2>Títulos parecidos</h2>
      <Fila>
        {itens.map((m) => (
          <button key={`${m.type}/${m.id}`} type="button" className="tvc tvc-capa" style={{ width: 272, height: 408, marginRight: 26 }} onClick={() => abrirTitulo(m)} aria-label={m.name}>
            <span className="tvc-img">{m.poster ? <img src={imagemPara(m.poster, "capa") ?? m.poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <em>{m.name}</em>}</span>
          </button>
        ))}
      </Fila>
    </section>
  );
}

/** O trailer (YouTube) na tela toda: OK pausa e continua, Voltar fecha. */
function TrailerTv({ id, titulo, aoFechar }: { id: string; titulo: string; aoFechar: () => void }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const tocando = useRef(true);
  useEffect(pausarClima, []);
  useEffect(() => aoVoltar(() => { aoFechar(); return true; }), [aoFechar]);
  useEffect(() => aoTeclar((tecla) => {
    if (tecla === "Enter") {
      tocando.current = !tocando.current;
      quadro.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: tocando.current ? "playVideo" : "pauseVideo", args: [] }), "*");
    }
    return true;
  }), []);
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&enablejsapi=1&rel=0&playsinline=1&hl=pt-BR&cc_lang_pref=pt&controls=0`;
  return createPortal(
    <div className="tv-trailer" role="dialog" aria-modal="true" aria-label={`Trailer de ${titulo}`} tabIndex={0} data-tv-inicio="">
      <iframe ref={quadro} src={src} title={`Trailer de ${titulo}`} allow="autoplay; encrypted-media; fullscreen" referrerPolicy="strict-origin-when-cross-origin" tabIndex={-1} />
    </div>,
    document.body,
  );
}

/** O navegador desta TV não abre o YouTube: o trailer fica para o celular. */
function TrailerNoCelular({ id, titulo, aoFechar }: { id: string; titulo: string; aoFechar: () => void }) {
  useEffect(() => aoVoltar(() => { aoFechar(); return true; }), [aoFechar]);
  return createPortal(
    <div className="tv-tela tv-entrar tv-trailer" role="dialog" aria-modal="true" aria-label={`Trailer de ${titulo}`}>
      <div className="tv-entrar-codigo">
        <div className="tv-entrar-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: buildQrSvg(`https://youtu.be/${encodeURIComponent(id)}`, 420) }} />
        <div className="tv-entrar-passos">
          <h1>Veja o trailer no celular</h1>
          <p>Aponte a câmera do celular para o código ao lado. O navegador desta TV não abre mais o YouTube.</p>
          <button type="button" className="tv-botao principal" data-tv-inicio="" onClick={aoFechar}>Voltar</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

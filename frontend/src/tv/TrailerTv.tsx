/**
 * O trailer na ficha da TV (FichaTv.tsx). Um instante depois de a ficha abrir, ele começa atrás do que
 * está escrito, no lugar da imagem; sem ninguém mexer no controle, o texto sai e ficam o vídeo, o logo e
 * os botões. Descendo a página ele para, e volta com ela. O botão Trailer mostra o mesmo vídeo sozinho
 * na tela, desde o começo.
 *
 * Nas LG e nas Samsung o vídeo passa por trás da página, num buraco aberto nela: por isso é sempre a
 * imagem que aparece e some por cima dele, nunca o contrário. E a TV só toca um vídeo por vez: o do
 * trailer sai antes de o filme abrir.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { buildQrSvg } from "../admin/qrCode";
import { VideoDoTrailer, type ControleDoTrailer, type EstadoDoTrailer } from "../trailer/VideoDoTrailer";
import { VISTO_EM, buscarTrailers, jaPassou, modoDoTrailer, passou } from "../trailer/trailer";
import { aoTeclar, aoVoltar } from "./controle";
import { aoApertarMidia, avisarNaTv } from "./tv";
import { abrirNoYoutube, youtubeAqui } from "./youtube";

/** A imagem fica na tela este tempo antes de o trailer entrar. */
const ESPERA = 1200;
/** Na TV antiga, abrir o player segura o controle por uns segundos: ele espera a pessoa parar de mexer. */
const ESPERA_NA_LENTA = 3500;
/** Sem ninguém mexer no controle por este tempo, o texto sai da frente. */
const QUIETA = 5000;
/** A imagem cobre o vídeo antes de ele sair da página. */
const SAIDA = 500;
/** Quanto as setas andam no trailer. */
const PULO = 10;

/** O que a ficha manda no trailer dela. */
export interface MandoDoTrailer {
  /** Sozinho na tela, desde o começo (o botão Trailer). */
  abrir: () => void;
  /** O alto da ficha está à vista: é só ali que ele toca. */
  noAlto: (sim: boolean) => void;
}
interface Props {
  type: string;
  id: string;
  titulo: string;
  /** Os do YouTube que a ficha trouxe, o melhor primeiro. */
  trailers: string[];
  /** Os dados do título já chegaram. */
  pronta: boolean;
  /** O filme (ou o episódio) está abrindo. */
  abrindo: boolean;
  assistir: () => void;
  mando: RefObject<MandoDoTrailer | null>;
  /** O servidor achou um trailer que a ficha não trouxe. */
  aoAchar: () => void;
  /** O trailer passaria sozinho, mas não há vídeo que toque nesta TV. */
  aoFicarSem: () => void;
}
interface Tela { modo: "" | "fundo" | "cheio" | "saindo"; fontes: string[]; vez: number }

export function TrailerDaFicha({ type, id, titulo, trailers, pronta, abrindo, assistir, mando, aoAchar, aoFicarSem }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const controle = useRef<ControleDoTrailer | null>(null);
  const [achados, setAchados] = useState<string[]>([]);
  const [tela, setTela] = useState<Tela>({ modo: "", fontes: [], vez: 0 });
  const [estado, setEstado] = useState<EstadoDoTrailer>("abrindo");
  const [noAlto, setNoAlto] = useState(true);
  const [quieta, setQuieta] = useState(false);
  const [celular, setCelular] = useState(false);
  /** Ainda vai começar sozinho. */
  const [sozinho, setSozinho] = useState(() => modoDoTrailer() !== "nao" && !jaPassou(type, id));
  const { modo, fontes } = tela;
  const montado = !!modo && fontes.length > 0 && !abrindo;
  const visto = montado && (modo === "cheio" ? estado === "entrando" || estado === "tocando" || estado === "pausado" : modo === "fundo" && noAlto && estado === "tocando");
  const limpa = quieta && visto && modo === "fundo";

  useEffect(() => {
    if (!pronta || (type !== "movie" && type !== "series")) return;
    let vivo = true;
    void buscarTrailers(type, id, trailers).then((l) => { if (!vivo) return; if (l.length) { setAchados(l); aoAchar(); } else semVideo(); });
    return () => { vivo = false; };
  }, [type, id, pronta]); // eslint-disable-line react-hooks/exhaustive-deps

  const semVideo = () => { if (modoDoTrailer() !== "nao") aoFicarSem(); };
  const naoVolta = () => { passou(type, id); setSozinho(false); };
  const sair = () => { setQuieta(false); setTela((t) => ({ modo: "", fontes: [], vez: t.vez })); };
  const fechar = () => {
    controle.current?.pausar();
    setQuieta(false);
    setTela((t) => (t.modo && t.modo !== "saindo" ? { ...t, modo: "saindo" } : t));
  };
  useEffect(() => {
    if (modo !== "saindo") return;
    const r = window.setTimeout(sair, SAIDA);
    return () => window.clearTimeout(r);
  }, [modo]);

  // Sozinho, com a ficha no alto.
  const comeca = sozinho && achados.length > 0 && noAlto && !modo && !abrindo;
  useEffect(() => {
    if (!comeca) return;
    const lenta = document.documentElement.classList.contains("tv-lenta") || youtubeAqui() === "talvez";
    let r = 0;
    const contar = () => {
      window.clearTimeout(r);
      r = window.setTimeout(() => { setSozinho(false); setEstado("abrindo"); setTela((t) => ({ modo: "fundo", fontes: achados, vez: t.vez + 1 })); }, lenta ? ESPERA_NA_LENTA : ESPERA);
    };
    contar();
    const tirar = lenta ? aoTeclar(() => { contar(); return false; }) : undefined;
    return () => { window.clearTimeout(r); tirar?.(); };
  }, [comeca]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!visto || modo !== "fundo") return;
    const r = window.setTimeout(() => passou(type, id), VISTO_EM);
    return () => window.clearTimeout(r);
  }, [visto, modo]); // eslint-disable-line react-hooks/exhaustive-deps
  // Descendo a página ele para; subindo, continua.
  useEffect(() => {
    if (modo !== "fundo") return;
    if (noAlto) controle.current?.tocar(); else controle.current?.pausar();
  }, [noAlto]); // eslint-disable-line react-hooks/exhaustive-deps
  // O filme vai abrir, ou a TV foi para outro app: o vídeo sai na hora.
  useEffect(() => { if (abrindo) { naoVolta(); sair(); } }, [abrindo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = () => { if (document.hidden) sair(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  /** Nenhum dos vídeos toca neste navegador: o app do YouTube da TV; sem ele, o celular. */
  const foraDaqui = async () => {
    const abriu = trailers.length > 0 && await abrirNoYoutube(trailers[0]);
    sair();
    if (abriu) return;
    if (trailers.length) setCelular(true); else avisarNaTv("O trailer deste título não abriu");
  };
  const abrir = () => {
    naoVolta();
    setQuieta(false);
    if (montado && modo === "fundo") {
      // O vídeo já está na página: volta ao começo e ganha a tela.
      if (estado !== "abrindo") controle.current?.irPara(0);
      controle.current?.som(true);
      controle.current?.tocar();
      setTela((t) => ({ ...t, modo: "cheio" }));
      return;
    }
    setEstado("abrindo");
    setTela((t) => ({ modo: "cheio", fontes: [], vez: t.vez + 1 }));
    void buscarTrailers(type, id, trailers).then((l) => { if (l.length) setTela((t) => (t.modo === "cheio" && !t.fontes.length ? { ...t, fontes: l } : t)); else void foraDaqui(); });
  };
  const mudou = (e: EstadoDoTrailer) => {
    setEstado(e);
    if (e === "fim") { passou(type, id); fechar(); }
    else if (e === "falhou") { if (modo === "cheio") void foraDaqui(); else { sair(); semVideo(); } }
  };
  useLayoutEffect(() => { mando.current = { abrir, noAlto: setNoAlto }; });

  // O texto sai quando o controle descansa; qualquer tecla (ou o ponteiro da LG) traz de volta, e faz o que faria.
  useEffect(() => {
    if (!visto || modo !== "fundo") return;
    let relogio = 0;
    const mexeu = () => { setQuieta(false); window.clearTimeout(relogio); relogio = window.setTimeout(() => setQuieta(true), QUIETA); };
    mexeu();
    const tirar = aoTeclar(() => { mexeu(); return false; });
    document.addEventListener("mousemove", mexeu, { passive: true });
    return () => { window.clearTimeout(relogio); tirar(); document.removeEventListener("mousemove", mexeu); };
  }, [visto, modo]);

  // O ▶ do controle é do filme, não do trailer que está atrás; o de pausa tira o trailer.
  const agora = useRef({ assistir, fechar, montado });
  agora.current = { assistir, fechar, montado };
  useEffect(() => aoApertarMidia((a) => {
    if (a === "play" || a === "alternar") { agora.current.assistir(); return true; }
    if ((a === "pausa" || a === "parar") && agora.current.montado) { agora.current.fechar(); return true; }
    return agora.current.montado;
  }), []);

  // As classes vão direto na ficha: desenhar a página inteira de novo a cada passo do vídeo pesava na TV antiga.
  useLayoutEffect(() => {
    const ficha = caixa.current?.parentElement;
    if (!ficha) return;
    ficha.classList.toggle("com-trailer", visto);
    ficha.classList.toggle("trailer-cheio", modo === "cheio");
    ficha.classList.toggle("so-trailer", limpa);
    // O logo desce até os botões, no lugar do texto que saiu.
    const alto = ficha.querySelector<HTMLElement>(".tvf-alto"), logo = alto?.firstElementChild as HTMLElement | null, botoes = alto?.lastElementChild as HTMLElement | null;
    if (logo && botoes) logo.style.transform = limpa ? `translate3d(0,${Math.max(0, botoes.offsetTop - logo.offsetTop - logo.offsetHeight - 30)}px,0)` : "";
  }, [visto, modo, limpa]);

  return (
    <>
      <div ref={caixa} className="tvf-video" aria-hidden="true">
        {montado && <VideoDoTrailer key={tela.vez} fontes={fontes} titulo={titulo} som={modo === "cheio" || modoDoTrailer() === "som"} controle={controle} aoEstado={mudou} />}
      </div>
      {modo === "cheio" && !abrindo && createPortal(<Cheio titulo={titulo} estado={estado} controle={controle} aoFechar={fechar} />, document.body)}
      {celular && <TrailerNoCelular id={trailers[0]} titulo={titulo} aoFechar={() => setCelular(false)} />}
    </>
  );
}

const minutos = (s: number) => `${Math.floor(s / 60)}:${`0${Math.floor(s % 60)}`.slice(-2)}`;

/** O trailer sozinho na tela: OK pausa e continua, as setas dos lados andam 10 segundos, Voltar fecha. A barra some sozinha. */
function Cheio({ titulo, estado, controle, aoFechar }: { titulo: string; estado: EstadoDoTrailer; controle: RefObject<ControleDoTrailer | null>; aoFechar: () => void }) {
  const [barra, setBarra] = useState(true);
  const [tempo, setTempo] = useState({ agora: 0, total: 0 });
  const vale = useRef({ estado, aoFechar });
  vale.current = { estado, aoFechar };
  useEffect(() => aoVoltar(() => { vale.current.aoFechar(); return true; }), []);
  useEffect(() => {
    let some = 0, pula = 0;
    let alvo: number | null = null; // apertando a seta várias vezes, o vídeo só procura no fim
    const ler = () => { const t = controle.current?.tempo(); if (t) setTempo(alvo === null ? t : { agora: alvo, total: t.total }); };
    const mostrar = () => { setBarra(true); window.clearTimeout(some); some = window.setTimeout(() => setBarra(false), 3500); };
    const tocar = (sim: boolean) => { if (sim) controle.current?.tocar(); else controle.current?.pausar(); };
    const pular = (s: number) => {
      const t = controle.current?.tempo();
      if (!t?.total) return;
      alvo = Math.max(0, Math.min(t.total - 1, (alvo ?? t.agora) + s));
      ler();
      window.clearTimeout(pula);
      pula = window.setTimeout(() => { if (alvo !== null) controle.current?.irPara(alvo); alvo = null; }, 300);
    };
    const tirarTeclas = aoTeclar((tecla) => {
      if (tecla === "Enter") tocar(vale.current.estado === "pausado");
      else if (tecla === "ArrowLeft") pular(-PULO);
      else if (tecla === "ArrowRight") pular(PULO);
      mostrar();
      return true;
    });
    const tirarMidia = aoApertarMidia((a) => {
      if (a === "parar") { vale.current.aoFechar(); return true; }
      if (a === "avancar" || a === "retroceder") pular(a === "avancar" ? PULO : -PULO);
      else tocar(a === "play" || (a === "alternar" && vale.current.estado === "pausado"));
      mostrar();
      return true;
    });
    const relogio = window.setInterval(ler, 500);
    mostrar();
    return () => { tirarTeclas(); tirarMidia(); window.clearInterval(relogio); window.clearTimeout(some); window.clearTimeout(pula); };
  }, [controle]);
  const abrindo = estado === "abrindo";
  return (
    <div className="tv-trailer" role="dialog" aria-modal="true" aria-label={`Trailer de ${titulo}`} tabIndex={0} data-tv-inicio="">
      {abrindo && <div className="tv-trailer-espera"><span className="pv-anel" aria-hidden="true" /><p>Abrindo o trailer…</p></div>}
      <div className={`tv-trailer-barra${!abrindo && (barra || estado === "pausado") ? " visivel" : ""}`}>
        <p><b>Trailer</b> {titulo}</p>
        <div className="tv-trailer-trilho"><i style={{ transform: `scaleX(${tempo.total ? Math.min(1, tempo.agora / tempo.total) : 0})` }} /></div>
        <div className="tv-trailer-pe">
          <span>{minutos(tempo.agora)}{tempo.total ? ` / ${minutos(tempo.total)}` : ""}</span>
          <span><b>OK</b> {estado === "pausado" ? "continua" : "pausa"} <b>◀ ▶</b> {PULO} segundos <b>Voltar</b> fecha</span>
        </div>
      </div>
    </div>
  );
}

/** Nem o navegador nem o app do YouTube desta TV abrem o trailer: ele fica para o celular. */
function TrailerNoCelular({ id, titulo, aoFechar }: { id: string; titulo: string; aoFechar: () => void }) {
  useEffect(() => aoVoltar(() => { aoFechar(); return true; }), [aoFechar]);
  return createPortal(
    <div className="tv-tela tv-entrar tv-trailer-celular" role="dialog" aria-modal="true" aria-label={`Trailer de ${titulo}`}>
      <div className="tv-entrar-codigo">
        <div className="tv-entrar-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: buildQrSvg(`https://youtu.be/${encodeURIComponent(id)}`, 420) }} />
        <div className="tv-entrar-passos">
          <h1>Veja o trailer no celular</h1>
          <p>Aponte a câmera do celular para o código ao lado. O trailer está no YouTube, que não toca dentro do navegador desta TV.</p>
          <button type="button" className="tv-botao principal" data-tv-inicio="" onClick={aoFechar}>Voltar</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

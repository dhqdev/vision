/**
 * O trailer na ficha do tablet: um instante depois de ela abrir, ele passa no lugar da imagem do alto,
 * sem som até a pessoa tocar no alto-falante. Rolando a ficha ele para; no fim, a imagem volta.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { poucoMovimento, useConsulta } from "../components/tela";
import { ehTv } from "../tv/tv";
import { VideoDoTrailer, type ControleDoTrailer, type EstadoDoTrailer } from "./VideoDoTrailer";
import { VISTO_EM, buscarTrailers, jaPassou, passou, useModoDoTrailer, type Fonte } from "./trailer";
import "./trailer.css";

/** Tela de toque com 600 px ou mais dos dois lados: o tablet, em pé ou deitado. O celular fica de fora. */
export const CONSULTA_TABLET = "(pointer: coarse) and (min-width: 600px) and (min-height: 600px)";
export const useEhTablet = () => useConsulta(CONSULTA_TABLET) && !ehTv();

const ESPERA = 1200;
const economiza = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

interface Props {
  type: string;
  id: string;
  titulo: string;
  trailers: string[];
  /** Os dados do título já chegaram. */
  pronta: boolean;
  /** O filme está abrindo, ou o trailer abriu na janela dele. */
  ocupada: boolean;
}

/** `video` vai dentro do banner, por cima da imagem; `botao`, no alto dele. `tem`: há o que tocar, mesmo sem nada do YouTube. */
export function useTrailerNoTablet({ type, id, titulo, trailers, pronta, ocupada }: Props): { video: ReactNode; botao: ReactNode; tem: boolean } {
  const tablet = useEhTablet();
  const modo = useModoDoTrailer();
  const chave = `${type}/${id}`;
  const caixa = useRef<HTMLDivElement>(null);
  const controle = useRef<ControleDoTrailer | null>(null);
  const [achados, setAchados] = useState<{ chave: string; fontes: Fonte[] }>({ chave: "", fontes: [] });
  const [passando, setPassando] = useState<{ chave: string; vez: number } | null>(null);
  const [estado, setEstado] = useState<EstadoDoTrailer>("abrindo");
  const [som, setSom] = useState(false);
  const [acabou, setAcabou] = useState("");
  const fontes = achados.chave === chave ? achados.fontes : [];
  const serve = tablet && (type === "movie" || type === "series");
  const montado = !!passando && passando.chave === chave && !ocupada;

  useEffect(() => {
    if (!serve || !pronta) return;
    let vivo = true;
    // Atrás do título, sem som, o arquivo fica melhor que o player do YouTube: vem sem nada escrito por cima.
    void buscarTrailers(type, id, trailers).then((l) => { if (vivo) setAchados({ chave, fontes: [...l.filter((f) => f.arquivo), ...l.filter((f) => f.youtube)] }); });
    return () => { vivo = false; };
  }, [serve, pronta, chave]); // eslint-disable-line react-hooks/exhaustive-deps

  const comecar = () => { setAcabou(""); setEstado("abrindo"); setPassando((p) => ({ chave, vez: (p?.vez ?? 0) + 1 })); };
  const sozinho = fontes.length > 0 && !passando && !ocupada && modo !== "nao" && !poucoMovimento() && !economiza() && !jaPassou(type, id);
  useEffect(() => {
    if (!sozinho) return;
    const r = window.setTimeout(comecar, ESPERA);
    return () => window.clearTimeout(r);
  }, [sozinho, chave]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ocupada) { passou(type, id); setPassando(null); } }, [ocupada]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fora da vista (a ficha rolou), ou com o app atrás de outro, ele espera.
  useEffect(() => {
    const el = caixa.current;
    if (!montado || !el) return;
    let aVista = true;
    const ver = () => { if (aVista && !document.hidden) controle.current?.tocar(); else controle.current?.pausar(); };
    const vigia = new IntersectionObserver((e) => { const sim = e[e.length - 1].intersectionRatio > 0.3; if (sim !== aVista) { aVista = sim; ver(); } }, { threshold: [0, 0.3, 0.6] });
    vigia.observe(el);
    document.addEventListener("visibilitychange", ver);
    return () => { vigia.disconnect(); document.removeEventListener("visibilitychange", ver); };
  }, [montado]);

  const mudou = (e: EstadoDoTrailer) => {
    setEstado(e);
    if (e === "falhou") passou(type, id); // nenhum abriu: não fica tentando
    if (e === "fim" || e === "falhou") { setPassando(null); if (e === "fim") { passou(type, id); setAcabou(chave); } }
  };
  const alternarSom = () => { setSom(!som); controle.current?.som(!som); };
  const visto = montado && (estado === "tocando" || estado === "pausado");
  useEffect(() => {
    if (!montado || estado !== "tocando") return;
    const r = window.setTimeout(() => passou(type, id), VISTO_EM);
    return () => window.clearTimeout(r);
  }, [montado, estado]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    tem: fontes.length > 0,
    video: montado ? (
      <div ref={caixa} className={`trailer-fundo${visto ? " visivel" : ""}`} aria-hidden="true">
        <VideoDoTrailer key={passando.vez} fontes={fontes} titulo={titulo} som={som} controle={controle} aoEstado={mudou} aoEmudecer={() => setSom(false)} />
      </div>
    ) : null,
    botao: visto || (montado && estado === "entrando") ? (
      <button type="button" className="trailer-som" onClick={alternarSom} aria-pressed={som} aria-label={som ? "Tirar o som do trailer" : "Ligar o som do trailer"}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 9.5v5h3.6L12.5 19V5L7.6 9.5z" />{som ? <path d="M16 9a4.4 4.4 0 0 1 0 6M18.7 6.4a8 8 0 0 1 0 11.2" /> : <path d="m16.5 9.5 5 5M21.5 9.5l-5 5" />}
        </svg>
      </button>
    ) : acabou === chave && !ocupada ? (
      <button type="button" className="trailer-som" onClick={comecar} aria-label="Ver o trailer de novo">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" /></svg>
      </button>
    ) : null,
  };
}

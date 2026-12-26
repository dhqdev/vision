/**
 * O vídeo de um trailer (ou de um canal que transmite pelo YouTube), sozinho, no player do YouTube. Se um não
 * abre, tenta o próximo. Quem usa cuida do resto (a ficha da TV, o banner do tablet, a janela do site, a TV ao vivo).
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { guardarYoutube, youtubeAqui } from "../tv/youtube";

/** "entrando": já toca, mas com o nome do vídeo e do canal por cima. */
export type EstadoDoTrailer = "abrindo" | "entrando" | "tocando" | "pausado" | "fim" | "falhou";
/** O que a tela manda no vídeo que está nela. */
export interface ControleDoTrailer {
  tocar: () => void;
  pausar: () => void;
  som: (sim: boolean) => void;
  /** De 0 a 1. */
  volume: (v: number) => void;
  irPara: (segundos: number) => void;
  tempo: () => { agora: number; total: number };
}
interface Props {
  /** Os vídeos do YouTube para tentar, o melhor primeiro. */
  fontes: string[];
  titulo: string;
  som: boolean;
  /** Com os botões do próprio player (a janela do site). */
  botoes?: boolean;
  /** Um canal ao vivo: se ele estiver fora do ar, a culpa não é desta TV. */
  aoVivo?: boolean;
  controle: RefObject<ControleDoTrailer | null>;
  /** `n`: qual das fontes. "falhou": nenhuma abriu. */
  aoEstado: (e: EstadoDoTrailer, n: number) => void;
  /** O navegador só deixou começar sem som. */
  aoEmudecer?: () => void;
}
type PropsDoVideo = Omit<Props, "fontes" | "aoEstado"> & { video: string; aoEstado: (e: EstadoDoTrailer) => void };

/** Sem imagem depois disto, é a vez do próximo. */
const PACIENCIA = 14_000;

export function VideoDoTrailer({ fontes, aoEstado, ...resto }: Props) {
  const [n, setN] = useState(0);
  const avisar = useRef(aoEstado);
  avisar.current = aoEstado;
  const fonte = fontes[n];
  useEffect(() => { if (!fonte) avisar.current("falhou", n); }, [fonte, n]);
  if (!fonte) return null;
  return (
    <VideoDoYoutube key={n} {...resto} video={fonte}
      aoEstado={(e) => { if (e === "falhou" && n + 1 < fontes.length && youtubeAqui() !== "nao") { avisar.current("abrindo", n + 1); setN(n + 1); } else avisar.current(e, n); }} />
  );
}

/** O nome do vídeo e do canal, que o YouTube põe por cima ao começar, some depois disto. */
const NOME_DO_YOUTUBE = 2600;
const DO_YOUTUBE = /^https:\/\/www\.youtube(-nocookie)?\.com$/;

/** O player do YouTube conversa por mensagens: https://developers.google.com/youtube/iframe_api_reference */
function VideoDoYoutube({ video, titulo, som, botoes, aoVivo, controle, aoEstado, aoEmudecer }: PropsDoVideo) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const avisar = useRef({ aoEstado, aoEmudecer });
  avisar.current = { aoEstado, aoEmudecer };
  // O que vale é o de quando o vídeo abriu: mudar o endereço recomeçava o trailer.
  const [src] = useState(() => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video)}?autoplay=1&enablejsapi=1&rel=0&playsinline=1&hl=pt-BR&cc_lang_pref=pt&iv_load_policy=3`
    + `&controls=${botoes ? 1 : 0}&fs=${botoes ? 1 : 0}&disablekb=${botoes ? 0 : 1}&mute=${som ? 0 : 1}&origin=${encodeURIComponent(window.location.origin)}`);
  useEffect(() => {
    let vivo = true, atendeu = false, comecou = false, estado = -1, mudo = !som;
    let agora = 0, total = 0, em = 0, revelar = 0, parado = false;
    const mandar = (o: object) => quadro.current?.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: "widget", ...o }), "*");
    const pedir = (func: string, ...args: unknown[]) => mandar({ event: "command", func, args });
    const falhar = () => { if (vivo) { vivo = false; avisar.current.aoEstado("falhou"); } };
    // Nem começou: nesta TV, o player do YouTube não toca.
    const desistir = () => { if (!aoVivo || !atendeu) guardarYoutube(false); falhar(); };
    let prazo = window.setTimeout(desistir, PACIENCIA);
    // Ele só responde depois de abrir, e não avisa quando: a pergunta se repete até a primeira resposta.
    const chamar = window.setInterval(() => mandar({ event: "listening" }), 250);
    // Pronto e parado: o navegador não deixou começar com som.
    let semSom = 0;
    const mudou = (novo: number) => {
      if (novo === estado) return;
      estado = novo;
      window.clearTimeout(revelar);
      if (novo === 1) {
        window.clearTimeout(prazo);
        window.clearTimeout(semSom);
        comecou = true;
        guardarYoutube(true);
        avisar.current.aoEstado(botoes ? "tocando" : "entrando");
        if (!botoes) revelar = window.setTimeout(() => { if (vivo) avisar.current.aoEstado("tocando"); }, NOME_DO_YOUTUBE);
      } else if (novo === 2 && comecou) avisar.current.aoEstado("pausado");
      else if (novo === 0 && comecou) avisar.current.aoEstado("fim");
    };
    const ouvir = (e: MessageEvent) => {
      if (!vivo || e.source !== quadro.current?.contentWindow || !DO_YOUTUBE.test(e.origin) || typeof e.data !== "string") return;
      let r: { event?: string; info?: number | { currentTime?: number; duration?: number; playerState?: number } | null };
      try { r = JSON.parse(e.data) as typeof r; } catch { return; }
      if (!atendeu) {
        atendeu = true;
        window.clearInterval(chamar);
        pedir("addEventListener", "onStateChange");
        pedir("addEventListener", "onError");
        // Com os botões à vista, quem dá o play é a pessoa.
        if (botoes) window.clearTimeout(prazo);
        else semSom = window.setTimeout(() => {
          if (!vivo || comecou || parado) return;
          if (!mudo) { mudo = true; pedir("mute"); avisar.current.aoEmudecer?.(); }
          pedir("playVideo");
        }, 2500);
      }
      if (r.event === "onError") { if (r.info === 5) desistir(); else falhar(); return; } // 5: o navegador não deu conta; os outros são do vídeo
      if (r.event === "onStateChange" && typeof r.info === "number") { mudou(r.info); return; }
      const i = r.info;
      if (!i || typeof i !== "object") return;
      if (typeof i.duration === "number" && i.duration > 0) total = i.duration;
      if (typeof i.currentTime === "number") { agora = i.currentTime; em = Date.now(); }
      if (typeof i.playerState === "number") mudou(i.playerState);
    };
    window.addEventListener("message", ouvir);
    controle.current = {
      tocar: () => { parado = false; if (!comecou && !botoes) { window.clearTimeout(prazo); prazo = window.setTimeout(desistir, PACIENCIA); } pedir("playVideo"); },
      pausar: () => { parado = true; window.clearTimeout(prazo); pedir("pauseVideo"); },
      som: (sim) => { mudo = !sim; pedir(sim ? "unMute" : "mute"); if (sim) pedir("setVolume", 100); },
      volume: (v) => pedir("setVolume", Math.round(v * 100)),
      irPara: (s) => { agora = Math.max(0, total ? Math.min(s, total - 0.5) : s); em = Date.now(); pedir("seekTo", agora, true); },
      tempo: () => ({ agora: Math.min(total || Infinity, agora + (estado === 1 && em ? (Date.now() - em) / 1000 : 0)), total }),
    };
    return () => {
      vivo = false;
      [prazo, revelar, semSom].forEach((r) => window.clearTimeout(r));
      window.clearInterval(chamar);
      window.removeEventListener("message", ouvir);
      controle.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <iframe ref={quadro} className="trailer-video" src={src} title={aoVivo ? `${titulo} ao vivo` : `Trailer de ${titulo}`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen={botoes}
      referrerPolicy="strict-origin-when-cross-origin" tabIndex={botoes ? 0 : -1} />
  );
}

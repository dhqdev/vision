/**
 * O vídeo de um trailer, sozinho: um arquivo comum ou o player do YouTube. Se um não abre, tenta o
 * próximo. Quem usa cuida do resto (a ficha da TV, o banner do tablet, a janela do site).
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Fonte } from "./trailer";

/** "entrando": já toca, mas com o nome do vídeo e do canal por cima (só o do YouTube). */
export type EstadoDoTrailer = "abrindo" | "entrando" | "tocando" | "pausado" | "fim" | "falhou";
/** O que a tela manda no vídeo que está nela. */
export interface ControleDoTrailer {
  tocar: () => void;
  pausar: () => void;
  som: (sim: boolean) => void;
  irPara: (segundos: number) => void;
  tempo: () => { agora: number; total: number };
}
interface Props {
  fontes: Fonte[];
  titulo: string;
  som: boolean;
  /** Com os botões do próprio player (a janela do site). */
  botoes?: boolean;
  controle: RefObject<ControleDoTrailer | null>;
  /** `n`: qual das fontes. "falhou": nenhuma abriu. */
  aoEstado: (e: EstadoDoTrailer, n: number) => void;
  /** O navegador só deixou começar sem som. */
  aoEmudecer?: () => void;
}
type PropsDoVideo = Omit<Props, "fontes" | "aoEstado"> & { endereco: string; aoEstado: (e: EstadoDoTrailer) => void };

/** Sem imagem depois disto, é a vez do próximo. */
const PACIENCIA = 14_000;

export function VideoDoTrailer({ fontes, aoEstado, ...resto }: Props) {
  const [n, setN] = useState(0);
  const avisar = useRef(aoEstado);
  avisar.current = aoEstado;
  const fonte = fontes[n];
  useEffect(() => { if (!fonte) avisar.current("falhou", n); }, [fonte, n]);
  if (!fonte) return null;
  const Video = fonte.youtube ? VideoDoYoutube : Arquivo;
  return (
    <Video key={n} {...resto} endereco={fonte.youtube ?? fonte.arquivo ?? ""}
      aoEstado={(e) => { if (e === "falhou" && n + 1 < fontes.length) { avisar.current("abrindo", n + 1); setN(n + 1); } else avisar.current(e, n); }} />
  );
}

function Arquivo({ endereco, titulo, som, botoes, controle, aoEstado, aoEmudecer }: PropsDoVideo) {
  const video = useRef<HTMLVideoElement>(null);
  const avisar = useRef({ aoEstado, aoEmudecer });
  avisar.current = { aoEstado, aoEmudecer };
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let vivo = true, comecou = false, prazo = 0;
    const falhar = () => { if (vivo && !comecou) { vivo = false; avisar.current.aoEstado("falhou"); } };
    // Antes do Chrome 50 (TV antiga), play() não devolve nada: quem conta que não deu é o evento de erro.
    const tocar = () => {
      window.clearTimeout(prazo);
      if (!comecou) prazo = window.setTimeout(falhar, PACIENCIA);
      const p = v.play() as Promise<void> | undefined;
      p?.catch((e: Error) => {
        if (!vivo || e.name !== "NotAllowedError") return; // interrompido por uma pausa, ou o erro que vem no evento
        if (v.muted) { falhar(); return; }
        v.muted = true;
        avisar.current.aoEmudecer?.();
        tocar();
      });
    };
    const ouvir: Record<string, () => void> = {
      playing: () => { comecou = true; window.clearTimeout(prazo); avisar.current.aoEstado("tocando"); },
      pause: () => { if (comecou && !v.ended) avisar.current.aoEstado("pausado"); },
      ended: () => avisar.current.aoEstado("fim"),
      error: falhar,
    };
    const nomes = Object.keys(ouvir);
    nomes.forEach((nome) => v.addEventListener(nome, ouvir[nome]));
    controle.current = {
      tocar, pausar: () => { window.clearTimeout(prazo); v.pause(); }, som: (sim) => { v.muted = !sim; },
      irPara: (s) => { try { v.currentTime = Math.max(0, Math.min(s, (v.duration || s) - 0.3)); } catch { /* ainda sem os dados do vídeo */ } },
      tempo: () => ({ agora: v.currentTime || 0, total: isFinite(v.duration) ? v.duration : 0 }),
    };
    v.muted = !som;
    v.src = endereco;
    tocar();
    return () => {
      vivo = false;
      window.clearTimeout(prazo);
      nomes.forEach((nome) => v.removeEventListener(nome, ouvir[nome]));
      controle.current = null;
      // A TV só tem um lugar para vídeo: ele fica livre para o filme na hora.
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, [endereco]); // eslint-disable-line react-hooks/exhaustive-deps
  return <video ref={video} className="trailer-video" playsInline preload="auto" controls={botoes} aria-label={`Trailer de ${titulo}`} />;
}

/** O nome do vídeo e do canal, que o YouTube põe por cima ao começar, some depois disto. */
const NOME_DO_YOUTUBE = 2600;
const DO_YOUTUBE = /^https:\/\/www\.youtube(-nocookie)?\.com$/;

/** O player do YouTube conversa por mensagens: https://developers.google.com/youtube/iframe_api_reference */
function VideoDoYoutube({ endereco, titulo, som, botoes, controle, aoEstado, aoEmudecer }: PropsDoVideo) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const avisar = useRef({ aoEstado, aoEmudecer });
  avisar.current = { aoEstado, aoEmudecer };
  // O que vale é o de quando o vídeo abriu: mudar o endereço recomeçava o trailer.
  const [src] = useState(() => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(endereco)}?autoplay=1&enablejsapi=1&rel=0&playsinline=1&hl=pt-BR&cc_lang_pref=pt&iv_load_policy=3`
    + `&controls=${botoes ? 1 : 0}&fs=${botoes ? 1 : 0}&disablekb=${botoes ? 0 : 1}&mute=${som ? 0 : 1}&origin=${encodeURIComponent(window.location.origin)}`);
  useEffect(() => {
    let vivo = true, comecou = false, estado = -1, mudo = !som;
    let agora = 0, total = 0, em = 0, revelar = 0, parado = false;
    const mandar = (o: object) => quadro.current?.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: "widget", ...o }), "*");
    const pedir = (func: string, ...args: unknown[]) => mandar({ event: "command", func, args });
    const falhar = () => { if (vivo) { vivo = false; avisar.current.aoEstado("falhou"); } };
    let prazo = window.setTimeout(falhar, PACIENCIA);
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
        avisar.current.aoEstado(botoes ? "tocando" : "entrando");
        if (!botoes) revelar = window.setTimeout(() => { if (vivo) avisar.current.aoEstado("tocando"); }, NOME_DO_YOUTUBE);
      } else if (novo === 2 && comecou) avisar.current.aoEstado("pausado");
      else if (novo === 0 && comecou) avisar.current.aoEstado("fim");
    };
    let atendeu = false;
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
      if (r.event === "onError") { falhar(); return; }
      if (r.event === "onStateChange" && typeof r.info === "number") { mudou(r.info); return; }
      const i = r.info;
      if (!i || typeof i !== "object") return;
      if (typeof i.duration === "number" && i.duration > 0) total = i.duration;
      if (typeof i.currentTime === "number") { agora = i.currentTime; em = Date.now(); }
      if (typeof i.playerState === "number") mudou(i.playerState);
    };
    window.addEventListener("message", ouvir);
    controle.current = {
      tocar: () => { parado = false; if (!comecou && !botoes) { window.clearTimeout(prazo); prazo = window.setTimeout(falhar, PACIENCIA); } pedir("playVideo"); },
      pausar: () => { parado = true; window.clearTimeout(prazo); pedir("pauseVideo"); },
      som: (sim) => { mudo = !sim; pedir(sim ? "unMute" : "mute"); if (sim) pedir("setVolume", 100); },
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
    <iframe ref={quadro} className="trailer-video" src={src} title={`Trailer de ${titulo}`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen={botoes}
      referrerPolicy="strict-origin-when-cross-origin" tabIndex={botoes ? 0 : -1} />
  );
}

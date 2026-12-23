/**
 * A miniatura da barra de tempo: um segundo <video>, mudo e invisível, da
 * mesma fonte, que pula para o ponto apontado e mostra aquele quadro.
 *
 * Só nasce na primeira vez que a pessoa passa o mouse ou o dedo na barra (até
 * lá não baixa nada). Os pulos não se acumulam: enquanto um quadro decodifica,
 * guarda só o último ponto pedido e vai para ele depois, então o arraste fica
 * fluido mesmo numa conexão lenta. Quando dá (mesma origem ou CORS), o quadro
 * vai para um canvas e fica guardado em memória por trecho: voltar a um ponto
 * já visto é instantâneo.
 */
import { useEffect, useRef, useState } from "react";

export interface FontePrevia {
  src: string;
  /** "hls": playlist (hls.js); "progressivo": MP4/WebM/MKV por faixa de bytes. */
  tipo: "hls" | "progressivo";
  /** Pedir com CORS (a fonte é a API do Vision): deixa guardar os quadros. */
  cors: boolean;
}

const TRECHO = 5; // segundos por quadro guardado
const MAX_GUARDADOS = 160;

interface HlsMin { destroy(): void; loadSource(s: string): void; attachMedia(v: HTMLVideoElement): void; currentLevel: number; on(e: string, f: () => void): void }

export function PreviaQuadro({ fonte, tempo, ativa }: { fonte: FontePrevia; tempo: number; ativa: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ligada, setLigada] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [temQuadro, setTemQuadro] = useState(false);
  const [semCanvas, setSemCanvas] = useState(!fonte.cors);
  const [falhou, setFalhou] = useState(false);
  const estado = useRef({ ocupado: false, pendente: null as number | null, vigia: 0 });
  const guardados = useRef(new Map<number, ImageBitmap | HTMLCanvasElement>());

  // Liga na primeira vez que a barra é usada.
  useEffect(() => { if (ativa) setLigada(true); }, [ativa]);
  // Outra fonte (troca de qualidade, via servidor): tenta de novo.
  useEffect(() => { setFalhou(false); setSemCanvas(!fonte.cors); }, [fonte.src, fonte.cors]);

  // Anexa a fonte (hls.js sob demanda para playlists).
  useEffect(() => {
    const v = videoRef.current;
    if (!ligada || !v || falhou) return;
    setTemQuadro(false);
    guardados.current.clear();
    let hls: HlsMin | null = null;
    let vivo = true;
    if (fonte.tipo === "hls") {
      import("hls.js").then(({ default: Hls }) => {
        if (!vivo) return;
        if (!Hls.isSupported()) {
          if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = fonte.src; v.load(); }
          else setFalhou(true);
          return;
        }
        const inteiro = new Hls({ startLevel: 0, maxBufferLength: 2, maxMaxBufferLength: 4, backBufferLength: 0, capLevelToPlayerSize: false });
        // Os erros do vídeo o hls.js resolve sozinho; só os sem jeito desligam a miniatura.
        inteiro.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) setFalhou(true); });
        const h = inteiro as unknown as HlsMin;
        hls = h;
        h.loadSource(fonte.src);
        h.attachMedia(v);
        // A menor qualidade basta para uma miniatura e chega bem mais rápido.
        h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = 0; });
      }).catch(() => setFalhou(true));
    } else {
      v.src = fonte.src;
      v.load();
    }
    return () => {
      vivo = false;
      hls?.destroy();
      v.removeAttribute("src");
      v.load();
    };
  }, [ligada, fonte.src, fonte.tipo, falhou]);

  const desenhar = (t: number) => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c || semCanvas || !v.videoWidth) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    try {
      ctx.drawImage(v, 0, 0, c.width, c.height);
      // Testa se o canvas pode ser lido (fonte sem CORS deixa o canvas "sujo").
      ctx.getImageData(0, 0, 1, 1);
      const copia = document.createElement("canvas");
      copia.width = c.width;
      copia.height = c.height;
      copia.getContext("2d")?.drawImage(c, 0, 0);
      const g = guardados.current;
      g.set(Math.floor(t / TRECHO), copia);
      if (g.size > MAX_GUARDADOS) g.delete(g.keys().next().value as number);
    } catch {
      setSemCanvas(true);
    }
  };

  const puxar = () => {
    const v = videoRef.current;
    const e = estado.current;
    if (!v || e.ocupado || e.pendente === null || v.readyState < 1) return;
    const t = e.pendente;
    e.pendente = null;
    if (Math.abs(v.currentTime - t) < 0.4 && temQuadro) return;
    e.ocupado = true;
    setBuscando(true);
    window.clearTimeout(e.vigia);
    // Um quadro que nunca chega não pode travar a prévia.
    e.vigia = window.setTimeout(() => { e.ocupado = false; setBuscando(false); puxar(); }, 4000);
    const comRapido = v as HTMLVideoElement & { fastSeek?: (t: number) => void };
    if (typeof comRapido.fastSeek === "function") comRapido.fastSeek(t);
    else v.currentTime = t;
  };

  // Cada ponto novo: mostra o quadro guardado na hora (se houver) e pede o exato.
  useEffect(() => {
    if (!ligada || !ativa) return;
    const g = guardados.current.get(Math.floor(tempo / TRECHO));
    const c = canvasRef.current;
    if (g && c) c.getContext("2d")?.drawImage(g, 0, 0, c.width, c.height);
    estado.current.pendente = tempo;
    puxar();
  }, [tempo, ativa, ligada]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => window.clearTimeout(estado.current.vigia), []);

  if (falhou) return null;
  return (
    <div className={`pv-previa-quadro${buscando ? " buscando" : ""}${temQuadro ? " com-quadro" : ""}`} aria-hidden="true">
      {ligada && (
        <video
          ref={videoRef}
          className={`pv-previa-video${semCanvas ? " visivel" : ""}`}
          muted
          playsInline
          preload="metadata"
          disablePictureInPicture
          crossOrigin={fonte.cors ? "anonymous" : undefined}
          onLoadedMetadata={() => puxar()}
          onSeeked={(e) => {
            const s = estado.current;
            window.clearTimeout(s.vigia);
            s.ocupado = false;
            desenhar(e.currentTarget.currentTime);
            setTemQuadro(true);
            setBuscando(false);
            puxar();
          }}
          onError={(e) => { if (fonte.tipo !== "hls" && e.currentTarget.error) setFalhou(true); }}
        />
      )}
      <canvas ref={canvasRef} className={`pv-previa-canvas${semCanvas ? " escondido" : ""}`} width={320} height={180} />
      <span className="pv-previa-girando" />
    </div>
  );
}

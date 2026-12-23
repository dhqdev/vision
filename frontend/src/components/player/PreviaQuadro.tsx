/**
 * A miniatura da barra de tempo: um segundo <video>, mudo e invisível, da
 * mesma fonte, que pula para perto do ponto apontado e mostra aquele quadro.
 *
 * O que a deixa rápida:
 * - `aquecida`: a pessoa mexeu no player, então a fonte já abre (só o índice do
 *   arquivo) antes de ela chegar na barra;
 * - só para em quadros-chave (o servidor lê onde estão no índice do arquivo):
 *   em outro ponto, o navegador baixa e decodifica tudo desde o anterior;
 * - cada quadro fica guardado num canvas por trecho do filme: voltar a um ponto
 *   já visto é instantâneo, e num ponto novo aparece na hora o guardado mais
 *   próximo enquanto o exato chega;
 * - parada num ponto, busca os vizinhos; com o filme folgado, também uma grade
 *   de pontos espalhados pelo filme (menos no celular, e nada disso em torrent
 *   ou com economia de dados).
 *
 * O canvas nunca é lido, só desenhado: por isso serve para qualquer fonte,
 * mesmo de outro site sem CORS.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { get } from "../../api";
import { ehSafariApple } from "../../lib/safari";

export interface FontePrevia {
  src: string;
  /** "hls": playlist (hls.js); "progressivo": MP4/WebM/MKV por faixa de bytes. */
  tipo: "hls" | "progressivo";
  /** Pedir com CORS (a fonte é a API do Vision). */
  cors: boolean;
  /** Onde o servidor conta os quadros-chave do arquivo ({keyframes: segundos[]}). */
  indice?: string;
  /** Cada quadro sai caro (torrent): adianta só os vizinhos mais próximos. */
  poupar?: boolean;
}

const MAX_GUARDADOS = 260;
/** Até onde (s) um quadro guardado serve de amostra do ponto apontado. */
const PERTO = 90;
/** Parou o ponteiro por este tempo: larga o quadro a caminho e vai direto para onde ele está. */
const DESCANSO = 130;
/** A grade espalhada: quantos pontos antes de usar a barra e depois. */
const GRADE = { mouse: [24, 64], toque: [0, 12], poupar: [0, 0] };
const VIZINHOS = { mouse: 4, toque: 2, poupar: 1 };
/** No Safari, quanto esperar (ms) pelo quadro novo depois de o vídeo dizer que chegou. */
const ESPERA_DO_QUADRO = 150;
/** Até que distância (s) do ponto pedido um quadro ainda é o dele. */
const MESMO_QUADRO = 0.6;

/** Dados do celular ou economia de dados ligada (onde o navegador conta). */
function internetMedida(): boolean {
  const rede = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  return !!rede && (!!rede.saveData || rede.type === "cellular");
}

interface HlsMin { destroy(): void; loadSource(s: string): void; attachMedia(v: HTMLVideoElement): void; currentLevel: number; on(e: string, f: () => void): void }

/** Segundos por quadro guardado: 4 num episódio curto, 10 num filme (e nunca mais de 3000 pontos). */
const passoDe = (total: number) => Math.max(4, Math.min(10, total / 400), total / 3000);

/** O maior i com lista[i] <= t (0 quando nenhum). */
function ate(lista: number[], t: number): number {
  let a = 0, b = lista.length - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (lista[m] <= t) a = m; else b = m - 1;
  }
  return a;
}

/** 1/2, 1/4, 3/4, 1/8…: cada ponto novo cai no meio do maior buraco. */
function espalhado(n: number): number {
  let f = 0.5, r = 0;
  for (let k = n + 1; k > 0; k = Math.floor(k / 2), f /= 2) r += (k % 2) * f;
  return r;
}

export function PreviaQuadro({ fonte, tempo, total, ativa, aquecida, toque, folga }: {
  fonte: FontePrevia;
  tempo: number;
  total: number;
  ativa: boolean;
  /** Já pode abrir a fonte, antes de a barra ser usada. */
  aquecida: boolean;
  toque: boolean;
  /** O filme tem reserva para a prévia adiantar quadros sem atrapalhar? */
  folga: () => boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ligada, setLigada] = useState(false);
  /** exato: o quadro deste ponto; perto: um vizinho; longe: ainda o de antes. */
  const [mostrando, setMostrando] = useState<"nada" | "longe" | "perto" | "exato">("nada");
  const [semCanvas, setSemCanvas] = useState(false);
  const [falhou, setFalhou] = useState(false);
  /** Quadros já vistos, pelo ponto do filme (s). */
  const guardados = useRef(new Map<number, HTMLCanvasElement>());
  const [chaves, setChaves] = useState<number[]>([]);
  const e = useRef({
    quer: null as number | null, // o ponto (s) que a pessoa quer ver agora
    voo: null as number | null, // o ponto que está carregando
    naTela: null as number | null, // sem canvas: o ponto que o próprio vídeo mostra
    quadro: -1, // o tempo do último quadro pronto (só no Safari)
    aoQuadro: null as (() => void) | null, // quem espera o próximo quadro
    adiantado: false, // o do voo ninguém pediu ainda
    rumo: 1,
    usada: false,
    vigia: 0,
    descanso: 0,
    espera: 0,
    esperaQuadro: 0,
  }).current;
  const apple = useMemo(ehSafariApple, []);
  /** Os pontos do filme que têm miniatura: um quadro-chave por trecho ou, sem a lista deles, o meio de cada trecho. */
  const pontos = useMemo(() => {
    const lista: number[] = [];
    if (!(total > 0) || !isFinite(total)) return lista;
    const passo = passoDe(total);
    if (chaves.length > 1) {
      for (const t of chaves) if (t < total && (!lista.length || t >= lista[lista.length - 1] + passo * 0.8)) lista.push(t);
    } else for (let t = passo / 2; t < total; t += passo) lista.push(t);
    return lista;
  }, [chaves, total]);
  const pontoDe = (t: number): number | null => {
    if (!pontos.length) return null;
    const i = ate(pontos, t);
    return pontos[i + 1] !== undefined && pontos[i + 1] - t < t - pontos[i] ? pontos[i + 1] : pontos[i];
  };
  const jeito: keyof typeof GRADE = fonte.poupar || internetMedida() ? "poupar" : toque ? "toque" : "mouse";
  const agora = useRef({ pontos, pontoDe, total, ativa, jeito, folga, semCanvas, temChaves: false });
  agora.current = { pontos, pontoDe, total, ativa, jeito, folga, semCanvas, temChaves: chaves.length > 1 };

  useEffect(() => { if (ativa || aquecida) setLigada(true); }, [ativa, aquecida]);
  // Outra fonte (troca de qualidade, via servidor): tenta de novo.
  useEffect(() => { setFalhou(false); setSemCanvas(false); }, [fonte.src, fonte.cors]);

  const pararRelogios = () => {
    window.clearTimeout(e.vigia);
    window.clearTimeout(e.descanso);
    window.clearTimeout(e.espera);
    window.clearTimeout(e.esperaQuadro);
    e.aoQuadro = null;
  };

  // Anexa a fonte (hls.js sob demanda para playlists).
  useEffect(() => {
    const v = videoRef.current;
    if (!ligada || !v || falhou) return;
    setMostrando("nada");
    setChaves([]);
    guardados.current.clear();
    e.voo = e.naTela = null;
    e.quadro = -1;
    let hls: HlsMin | null = null;
    let vivo = true;
    if (fonte.indice) {
      get<{ keyframes?: number[] }>(fonte.indice).then((r) => { if (vivo) setChaves(r.keyframes ?? []); }).catch(() => undefined);
    }
    if (fonte.tipo === "hls") {
      import("hls.js").then(({ default: Hls }) => {
        if (!vivo) return;
        if (!Hls.isSupported()) {
          if (v.canPlayType("application/vnd.apple.mpegurl")) {
            // HLS do próprio Safari: o canvas pode sair preto; mostra o vídeo.
            if (!fonte.cors) setSemCanvas(true);
            v.src = fonte.src;
            v.load();
          } else setFalhou(true);
          return;
        }
        const inteiro = new Hls({ startLevel: 0, maxBufferLength: 2, maxMaxBufferLength: 4, backBufferLength: 0, capLevelToPlayerSize: false });
        // Os erros do vídeo o hls.js resolve sozinho; só os sem jeito desligam a miniatura.
        inteiro.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) setFalhou(true); });
        // Cada pedaço da lista começa num quadro-chave.
        inteiro.on(Hls.Events.LEVEL_LOADED, (_e, d) => setChaves((antes) => (antes.length ? antes : d.details.fragments.map((f) => f.start))));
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
      pararRelogios();
      hls?.destroy();
      v.removeAttribute("src");
      v.load();
    };
  }, [ligada, fonte.src, fonte.tipo, falhou]); // eslint-disable-line react-hooks/exhaustive-deps

  // Safari: conta qual quadro está pronto para desenhar (ver aoChegar).
  useEffect(() => {
    const v = videoRef.current;
    if (!apple || !ligada || !v || falhou || !("requestVideoFrameCallback" in v)) return;
    let id = 0;
    const veio: VideoFrameRequestCallback = (_agora, q) => {
      id = v.requestVideoFrameCallback(veio);
      e.quadro = q.mediaTime;
      // Pode ser um atrasado, do pulo anterior: esse não serve.
      if (Math.abs(e.quadro - v.currentTime) < MESMO_QUADRO) e.aoQuadro?.();
    };
    id = v.requestVideoFrameCallback(veio);
    return () => v.cancelVideoFrameCallback(id);
  }, [apple, ligada, falhou]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Já temos o quadro deste ponto? */
  const tem = (ponto: number) => (agora.current.semCanvas ? e.naTela === ponto : guardados.current.has(ponto));

  /** Põe na tela o quadro do ponto apontado ou o guardado mais próximo. */
  const mostrar = () => {
    if (e.quer === null) return;
    if (agora.current.semCanvas) {
      const certo = tem(e.quer);
      setMostrando((m) => (certo ? "exato" : m === "nada" ? m : "longe"));
      return;
    }
    const g = guardados.current;
    let melhor = g.has(e.quer) ? e.quer : null;
    if (melhor === null) for (const t of g.keys()) if (melhor === null || Math.abs(t - e.quer) < Math.abs(melhor - e.quer)) melhor = t;
    if (melhor === null) { setMostrando((m) => (m === "nada" ? m : "longe")); return; }
    const c = canvasRef.current;
    c?.getContext("2d")?.drawImage(g.get(melhor)!, 0, 0);
    setMostrando(melhor === e.quer ? "exato" : Math.abs(melhor - e.quer) <= Math.max(PERTO, agora.current.total / 60) ? "perto" : "longe");
  };

  const guardar = (t: number) => {
    const v = videoRef.current;
    if (!v?.videoWidth) return;
    const copia = document.createElement("canvas");
    copia.width = 320;
    copia.height = 180;
    // Preenche o 16:9 sem esticar (filme 2.39:1 perde as pontas).
    const escala = Math.max(copia.width / v.videoWidth, copia.height / v.videoHeight);
    const [l, a] = [v.videoWidth * escala, v.videoHeight * escala];
    copia.getContext("2d")?.drawImage(v, (copia.width - l) / 2, (copia.height - a) / 2, l, a);
    const g = guardados.current;
    g.set(t, copia);
    if (g.size > MAX_GUARDADOS) g.delete(g.keys().next().value as number);
  };

  const buscar = (ponto: number, adiantado: boolean) => {
    const v = videoRef.current;
    if (!v) return;
    const { total, temChaves } = agora.current;
    e.voo = ponto;
    e.adiantado = adiantado;
    window.clearTimeout(e.vigia);
    window.clearTimeout(e.esperaQuadro);
    e.aoQuadro = null;
    // Um quadro que nunca chega não pode travar a prévia.
    e.vigia = window.setTimeout(() => { e.voo = null; if (!adiantado) proximo(); }, 6000);
    // Um tiquinho depois do quadro-chave: antes dele, valeria o grupo anterior inteiro.
    const t = Math.max(0, Math.min((v.duration || total) - 0.5, ponto + (temChaves ? 0.08 : 0)));
    const comRapido = v as HTMLVideoElement & { fastSeek?: (t: number) => void };
    if (!temChaves && typeof comRapido.fastSeek === "function") comRapido.fastSeek(t);
    else v.currentTime = t;
  };

  /** Ninguém está esperando um quadro: qual vale adiantar? */
  const paraAdiantar = (): number | null => {
    const { pontos, pontoDe, total, ativa, jeito } = agora.current;
    const g = guardados.current;
    const aqui = ativa && e.quer !== null ? ate(pontos, e.quer) : -1;
    const vizinho = (alcance: number): number | null => {
      if (aqui < 0) return null;
      for (let d = 1; d <= alcance; d++) {
        for (const t of [pontos[aqui + d * e.rumo], pontos[aqui - d * e.rumo]]) if (t !== undefined && !g.has(t)) return t;
      }
      return null;
    };
    const daGrade = (quantos: number): number | null => {
      for (let n = 0; n < quantos; n++) {
        const t = pontoDe(espalhado(n) * total);
        if (t !== null && !g.has(t)) return t;
      }
      return null;
    };
    const [antes, depois] = GRADE[jeito];
    return vizinho(1) ?? daGrade(antes) ?? vizinho(VIZINHOS[jeito]) ?? (e.usada ? daGrade(depois) : null);
  };

  const proximo = () => {
    const v = videoRef.current;
    if (!v || v.readyState < 1 || e.voo !== null) return;
    window.clearTimeout(e.espera);
    if (agora.current.ativa && e.quer !== null && !tem(e.quer)) { buscar(e.quer, false); return; }
    if (agora.current.semCanvas) return;
    const ponto = paraAdiantar();
    if (ponto === null) return;
    if (agora.current.folga()) buscar(ponto, true);
    else e.espera = window.setTimeout(proximo, 4000);
  };

  /** O vídeo está no ponto pedido: guarda o quadro, mostra e vê o que falta. */
  const receber = () => {
    const v = videoRef.current;
    const ponto = e.voo;
    if (!v || v.seeking || ponto === null) return;
    window.clearTimeout(e.vigia);
    window.clearTimeout(e.descanso);
    e.voo = null;
    if (agora.current.semCanvas) e.naTela = ponto;
    // Só o som toca neste navegador (HEVC, por exemplo): não há o que mostrar.
    else if (!v.videoWidth) { setFalhou(true); return; }
    else guardar(ponto);
    if (agora.current.ativa) mostrar();
    proximo();
  };

  /**
   * O fim do pulo. No Safari ele às vezes vem antes de o quadro novo estar
   * pronto, e o canvas guardaria o de antes: espera o quadro (ou um instante).
   */
  const aoChegar = () => {
    const v = videoRef.current;
    if (!v || e.voo === null) return;
    if (!apple || !("requestVideoFrameCallback" in v) || Math.abs(e.quadro - v.currentTime) < MESMO_QUADRO) { receber(); return; }
    const pronto = () => { window.clearTimeout(e.esperaQuadro); e.aoQuadro = null; receber(); };
    window.clearTimeout(e.esperaQuadro);
    e.aoQuadro = pronto;
    e.esperaQuadro = window.setTimeout(pronto, ESPERA_DO_QUADRO);
  };

  // Cada ponto novo: mostra na hora o que houver e pede o exato.
  const alvo = pontoDe(tempo);
  useEffect(() => {
    if (!ligada || !ativa || alvo === null) return;
    e.usada = true;
    if (e.quer !== null && alvo !== e.quer) e.rumo = alvo > e.quer ? 1 : -1;
    e.quer = alvo;
    mostrar();
    window.clearTimeout(e.descanso);
    if (e.voo === null) { proximo(); return; }
    if (e.voo === alvo) { e.adiantado = false; return; }
    if (tem(alvo)) return;
    // Um quadro adiantado dá a vez na hora; um pedido, só se a pessoa parou aqui
    // (largar a cada movimento não deixaria nenhum chegar durante o arraste).
    if (e.adiantado) buscar(alvo, false);
    else e.descanso = window.setTimeout(() => { if (e.voo !== null && e.voo !== alvo) buscar(alvo, false); }, DESCANSO);
  }, [alvo, ativa, ligada]); // eslint-disable-line react-hooks/exhaustive-deps

  if (falhou) return null;
  return (
    <div className={`pv-previa-quadro ${mostrando}`} aria-hidden="true">
      {ligada && (
        <video
          ref={videoRef}
          className={`pv-previa-video${semCanvas ? " visivel" : ""}`}
          muted
          playsInline
          preload="metadata"
          disablePictureInPicture
          crossOrigin={fonte.cors ? "anonymous" : undefined}
          onLoadedMetadata={() => proximo()}
          onSeeked={aoChegar}
          onError={(ev) => { if (fonte.tipo !== "hls" && ev.currentTarget.error) setFalhou(true); }}
        />
      )}
      <canvas ref={canvasRef} className={`pv-previa-canvas${semCanvas ? " escondido" : ""}`} width={320} height={180} />
      <span className="pv-previa-girando" />
    </div>
  );
}

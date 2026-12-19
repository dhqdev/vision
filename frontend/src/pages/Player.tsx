/**
 * O player do Vision com a cara do player do Ovion: vídeo na tela inteira,
 * barra de cima (voltar, título), botões no meio no toque, barra de progresso
 * e controles embaixo, ajustes (legendas, modo de reprodução, link) num painel.
 *
 * A lógica de reprodução é a mesma de antes: fonte direta ou transcodificada
 * (ffmpeg), sonda de duração, hls.js sob demanda, relato ao servidor se a fonte
 * tocou (ranking dos add-ons), troca automática para a próxima melhor fonte,
 * progresso a cada 10 s na biblioteca, próximo episódio, legendas dos add-ons.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { absoluteUrl, enc, get, mediaUrl, post } from "../api";
import { Toast, copyText, formatDuration, useLoad } from "../components/ui";
import { CuboCarregando } from "../components/Carregando";
import { ehToque } from "../components/tela";
import { goBack, href, replaceRoute, withQuery } from "../router";
import type { LibraryItem, Settings, StreamsResponse, SubtitleItem } from "../types";
import { alternativesFor, startPlayback, type PlayState } from "./Detail";
import "../styles/player.css";
import "../styles/player-vs.css";

function isApiUrl(u: string): boolean {
  if (!u) return false;
  try {
    return new URL(u, window.location.href).href.startsWith(new URL(mediaUrl("/api/"), window.location.href).href);
  } catch {
    return false;
  }
}

function loadState(): PlayState | null {
  try {
    const raw = sessionStorage.getItem("vision.play");
    return raw ? (JSON.parse(raw) as PlayState) : null;
  } catch {
    return null;
  }
}

const tempo = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

const voltarParaFicha = (state: PlayState) =>
  withQuery(href("detail", state.type, state.id).slice(1), { video: state.type === "movie" ? undefined : state.videoId });

export default function Player() {
  const state = useMemo(loadState, []);
  if (!state) {
    return (
      <div className="movie-player-overlay">
        <div className="player-overlay aviso" style={{ display: "flex" }}>
          <h3>Nada para reproduzir</h3>
          <p className="aviso-texto">Escolha um título e toque em Assistir.</p>
          <button className="vs-player-botao" onClick={() => goBack("/")}>Voltar</button>
        </div>
      </div>
    );
  }
  return <PlayerView key={state.videoId + (state.item.playback.url ?? "")} state={state} />;
}

const SKIP = 10;

function PlayerView({ state }: { state: PlayState }) {
  const pb = state.item.playback;
  const raiz = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const barraRef = useRef<HTMLDivElement>(null);
  const settings = useLoad(() => get<Settings>("/api/settings"), []);
  const library = useLoad(
    () => get<LibraryItem>(`/api/library/${enc(state.type)}/${enc(state.id)}`).catch(() => null),
    [state.type, state.id],
  );
  const subs = useLoad(
    () => get<{ subtitles: SubtitleItem[] }>(`/api/subtitles/${enc(state.type)}/${enc(state.videoId)}`).catch(() => ({ subtitles: [] })),
    [state.type, state.videoId],
  );
  const [mode, setMode] = useState<"direct" | "transcode">("direct");
  /** A fonte direta falhou: tenta a mesma pelo servidor do Vision (cabeçalhos, CORS, http) antes de trocar. */
  const [viaServidor, setViaServidor] = useState(false);
  const podeViaServidor = (pb.kind === "hls" || pb.kind === "http") && !!pb.proxyUrl && pb.proxyUrl !== pb.url;
  /** Canal ou estação ao vivo: sem barra de tempo, sem pular, sem progresso salvo. */
  const [infinito, setInfinito] = useState(false);
  const aoVivo = ["tv", "channel", "events", "radio", "music"].includes(state.type) || infinito;
  const [transcodeStart, setTranscodeStart] = useState(0);
  const [probeDuration, setProbeDuration] = useState(0);
  const [probeWarning, setProbeWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState<string>("");
  const [ended, setEnded] = useState(false);
  const resumeApplied = useRef(false);
  const lastReport = useRef(0);
  const started = useRef(false); // playback really started
  const failed = useRef(false); // already switched away from this stream

  // Estado só da interface (não muda nada na reprodução).
  const [tocando, setTocando] = useState(false);
  const [carregando, setCarregando] = useState(pb.kind !== "youtube");
  const [atual, setAtual] = useState(0);
  const [carregado, setCarregado] = useState(0);
  const [volume, setVolume] = useState(1);
  const [mudo, setMudo] = useState(false);
  const [controles, setControles] = useState(true);
  const [ajustes, setAjustes] = useState(false);
  const [telaCheia, setTelaCheia] = useState(false);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sinal, setSinal] = useState<{ tipo: "play" | "pause" | "volta" | "avanca"; n: number } | null>(null);
  const toque = useMemo(ehToque, []);
  const esconder = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tells the server whether this add-on's stream played: it feeds the
  // automatic ranking of the add-ons.
  const reportPlayback = useCallback(
    (ok: boolean) => {
      if (state.item.addon.key) void post("/api/streams/report", { addonKey: state.item.addon.key, type: state.type, ok }).catch(() => undefined);
    },
    [state.item.addon.key, state.type],
  );

  // The stream failed: report it and move to the next best one by itself.
  const fallback = useCallback(
    (why: string) => {
      if (failed.current || started.current) return;
      if (podeViaServidor && !viaServidor && mode === "direct") {
        setMessage(`${why} Tentando a mesma fonte pelo servidor do Vision…`);
        setViaServidor(true);
        return;
      }
      failed.current = true;
      reportPlayback(false);
      const alts = state.alternatives ?? [];
      if (alts.length === 0) {
        setMessage(`${why} Nenhuma outra fonte disponível agora: tente mais tarde ou copie o link para o VLC.`);
        setCarregando(false);
        return;
      }
      setMessage(`${why} Trocando automaticamente para a próxima melhor fonte (${alts[0].addon.name})…`);
      setTimeout(() => {
        startPlayback({ ...state, item: alts[0], alternatives: alts.slice(1) });
        window.location.reload();
      }, 1200);
    },
    [state, reportPlayback, podeViaServidor, viaServidor, mode],
  );

  function onStarted() {
    if (started.current) return;
    const v = videoRef.current;
    if (v && v.currentTime > 2) {
      started.current = true;
      reportPlayback(true);
    }
  }

  // A stream that never starts counts as a failure (torrents get longer to find peers).
  useEffect(() => {
    if (pb.kind === "youtube") return;
    const limit = pb.kind === "torrent" ? 90_000 : aoVivo ? 20_000 : 30_000;
    const t = setTimeout(() => {
      if (!started.current && !(videoRef.current && videoRef.current.currentTime > 0)) fallback("A fonte não começou a tocar.");
    }, limit);
    return () => clearTimeout(t);
  }, [pb.kind, fallback, viaServidor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Choose the initial mode once settings are known.
  useEffect(() => {
    if (settings.data?.preferTranscode && pb.transcodeUrl && pb.kind !== "hls") setMode("transcode");
  }, [settings.data, pb.transcodeUrl, pb.kind]);

  const resumeAt = useMemo(() => {
    const st = library.data?.state;
    if (st && st.videoId === state.videoId && st.timeOffset > 0) return st.timeOffset / 1000;
    return 0;
  }, [library.data, state.videoId]);

  const src = useMemo(() => {
    if (pb.kind === "youtube") return "";
    if (mode === "transcode" && pb.transcodeUrl) return mediaUrl(pb.transcodeUrl) + (transcodeStart > 0 ? `&t=${Math.floor(transcodeStart)}` : "");
    return mediaUrl(viaServidor && pb.proxyUrl ? pb.proxyUrl : pb.url);
  }, [pb, mode, transcodeStart, viaServidor]);

  // Attach the source (hls.js for HLS when the browser lacks native support).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    setMessage(null);
    if (pb.kind === "hls" && mode === "direct") {
      // hls.js (carregado sob demanda) sempre que houver MSE: o HLS nativo de alguns
      // Chromium diz "maybe" e falha. Nativo só como reserva (iPhone sem MSE).
      let destroyed = false;
      let destroy = () => {};
      import("hls.js").then(({ default: Hls }) => {
        if (destroyed) return;
        if (!Hls.isSupported()) {
          if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = src;
            video.load();
            destroy = () => { video.removeAttribute("src"); video.load(); };
          } else setMessage("Este navegador não suporta HLS.");
          return;
        }
        const hls = new Hls(aoVivo ? { liveDurationInfinity: true, lowLatencyMode: true } : {});
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) fallback(`Erro no canal/stream (${data.details}).`);
        });
        destroy = () => hls.destroy();
      });
      return () => {
        destroyed = true;
        destroy();
      };
    }
    video.src = src;
    video.load();
    return () => {
      video.removeAttribute("src");
      video.load();
    };
  }, [src, pb.kind, mode, fallback]);

  // Duration for transcoded streams comes from ffprobe (the MP4 is fragmented).
  useEffect(() => {
    if (mode !== "transcode" || !pb.probeUrl || probeDuration) return;
    get<{ duration: number; videoCopy: boolean; streams: { type: string; codec: string }[] }>(pb.probeUrl)
      .then((p) => {
        setProbeDuration(p.duration);
        const video = p.streams.find((s) => s.type === "video");
        if (video && p.videoCopy && !["h264", "vp8", "vp9", "av1"].includes(video.codec)) {
          setProbeWarning(
            `O vídeo é ${video.codec.toUpperCase()} e o servidor só converte o áudio (VISION_TRANSCODE_VIDEO=false). ` +
              "Se a imagem não aparecer, use um navegador com suporte a esse codec, copie o link para o VLC ou ative a transcodificação de vídeo no servidor.",
          );
        }
      })
      .catch(() => undefined);
  }, [mode, pb.probeUrl, probeDuration]);

  const position = useCallback(() => {
    const v = videoRef.current;
    if (!v) return 0;
    return mode === "transcode" ? transcodeStart + v.currentTime : v.currentTime;
  }, [mode, transcodeStart]);

  const duration = useCallback(() => {
    const v = videoRef.current;
    if (mode === "transcode") return probeDuration;
    return v && isFinite(v.duration) ? v.duration : 0;
  }, [mode, probeDuration]);

  const report = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastReport.current < 10_000) return;
      const d = duration();
      const t = position();
      if (!d || t <= 0) return;
      lastReport.current = now;
      try {
        await post(`/api/library/${enc(state.type)}/${enc(state.id)}/progress`, {
          name: state.name,
          poster: state.poster,
          posterShape: state.posterShape,
          videoId: state.videoId,
          timeOffset: Math.floor(t * 1000),
          duration: Math.floor(d * 1000),
          stream: state.item.stream,
        });
      } catch {
        /* progress is best effort */
      }
    },
    [duration, position, state],
  );

  // Report progress when leaving the page.
  useEffect(() => () => void report(true), [report]);

  function onLoadedMetadata() {
    const v = videoRef.current;
    if (v && v.duration === Infinity) setInfinito(true);
    if (!v || aoVivo || resumeApplied.current || !resumeAt) return;
    resumeApplied.current = true;
    if (mode === "direct") v.currentTime = resumeAt;
    else if (transcodeStart === 0) setTranscodeStart(resumeAt);
    setToast(`Retomando em ${formatDuration(resumeAt * 1000)}`);
  }

  function onError() {
    if (mode === "direct" && podeViaServidor && !viaServidor && !started.current) {
      fallback("A fonte não abriu direto no navegador.");
    } else if (mode === "direct" && pb.transcodeUrl && !aoVivo) {
      setMessage("O navegador não conseguiu reproduzir este formato. Tentando com transcodificação (ffmpeg)…");
      setTranscodeStart(position());
      setMode("transcode");
    } else {
      fallback("Falha ao reproduzir esta fonte.");
    }
  }

  async function onEnded() {
    setEnded(true);
    await report(true);
    if (state.next && settings.data?.autoplayNextEpisode) await playNext();
  }

  async function playNext() {
    if (!state.next) return;
    setToast("Procurando a mesma fonte para o próximo episódio…");
    try {
      const r = await get<StreamsResponse>(`/api/streams/${enc(state.type)}/${enc(state.next.videoId)}?limit=40`);
      const binge = state.item.stream.behaviorHints?.bingeGroup;
      const playable = r.streams.filter((s) => ["http", "hls"].includes(s.playback.kind) || (s.playback.kind === "torrent" && s.playback.url));
      const pick = (binge && playable.find((s) => s.stream.behaviorHints?.bingeGroup === binge)) || r.recommended || playable[0];
      if (!pick) {
        replaceRoute(withQuery(href("detail", state.type, state.id).slice(1), { video: state.next.videoId }));
        return;
      }
      startPlayback({
        ...state,
        videoId: state.next.videoId,
        episodeLabel: state.next.label,
        item: pick,
        alternatives: alternativesFor(r, pick),
        next: undefined,
      });
      window.location.reload();
    } catch {
      replaceRoute(withQuery(href("detail", state.type, state.id).slice(1), { video: state.next.videoId }));
    }
  }

  const allSubs: SubtitleItem[] = useMemo(() => [...(state.item.subtitles ?? []), ...(subs.data?.subtitles ?? [])], [state.item.subtitles, subs.data]);
  const rotuloLegenda = (s: SubtitleItem, i: number) => `${s.lang}${s.addon ? " · " + s.addon.name : ""} #${i + 1}`;

  // Show the chosen subtitle track.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (const track of Array.from(v.textTracks)) track.mode = track.label === subtitle ? "showing" : "disabled";
  }, [subtitle, allSubs]);

  const subtitleSize = settings.data?.subtitleSize ?? 100;

  /* ───────────── controles (só interface) ───────────── */

  const mostrarControles = useCallback(() => {
    setControles(true);
    if (esconder.current) clearTimeout(esconder.current);
    esconder.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused) setControles(false);
    }, 3200);
  }, []);
  useEffect(() => { mostrarControles(); return () => { if (esconder.current) clearTimeout(esconder.current); }; }, [mostrarControles]);
  useEffect(() => { if (!tocando || ajustes) setControles(true); else mostrarControles(); }, [tocando, ajustes, mostrarControles]);

  const avisar = (tipo: "play" | "pause" | "volta" | "avanca") => setSinal((s) => ({ tipo, n: (s?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!sinal) return;
    const t = setTimeout(() => setSinal(null), 650);
    return () => clearTimeout(t);
  }, [sinal]);

  const alternarPlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { void v.play().catch(() => undefined); avisar("play"); }
    else { v.pause(); avisar("pause"); }
  }, []);

  /** Pula para um ponto do título (em segundos do título inteiro). */
  const irPara = useCallback((alvo: number) => {
    const v = videoRef.current;
    if (!v) return;
    const d = duration();
    const t = Math.max(0, d ? Math.min(alvo, d - 1) : alvo);
    if (mode === "transcode") {
      // Transcodificado: o servidor recomeça do ponto pedido.
      setTranscodeStart(t);
    } else {
      v.currentTime = t;
    }
    setAtual(t);
  }, [duration, mode]);

  const pular = useCallback((s: number) => {
    irPara(position() + s);
    avisar(s < 0 ? "volta" : "avanca");
  }, [irPara, position]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = mudo;
  }, [volume, mudo]);

  const alternarTelaCheia = useCallback(() => {
    const el = raiz.current;
    const v = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) { void document.exitFullscreen().catch(() => undefined); return; }
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.();
  }, []);
  useEffect(() => {
    const f = () => setTelaCheia(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  const sair = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    goBack(voltarParaFicha(state));
  }, [state]);

  // Teclado (notebook): espaço/K, setas, M, F, Esc.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (e.key === " " || e.key === "k" || e.key === "K") { e.preventDefault(); alternarPlay(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); pular(-SKIP); }
      else if (e.key === "ArrowRight") { e.preventDefault(); pular(SKIP); }
      else if (e.key === "m" || e.key === "M") setMudo((m) => !m);
      else if (e.key === "f" || e.key === "F") alternarTelaCheia();
      else if (e.key === "Escape" && !document.fullscreenElement) { if (ajustes) setAjustes(false); else sair(); }
      else return;
      mostrarControles();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [alternarPlay, pular, alternarTelaCheia, sair, ajustes, mostrarControles]);

  // Arrastar a barra de progresso (mouse e dedo).
  const fracaoDe = (x: number) => {
    const r = barraRef.current?.getBoundingClientRect();
    if (!r || !r.width) return 0;
    return Math.max(0, Math.min(1, (x - r.left) / r.width));
  };
  const total = duration();
  const mostrado = arrastando !== null ? arrastando * total : atual;
  const porcento = total ? Math.min(100, (mostrado / total) * 100) : 0;

  const aoClicarTela = () => {
    if (ajustes) { setAjustes(false); return; }
    if (toque) {
      if (controles) setControles(false);
      else mostrarControles();
      return;
    }
    alternarPlay();
    mostrarControles();
  };

  const ePlayerYoutube = pb.kind === "youtube" && !!pb.embedUrl;
  const subtitulo = state.episodeLabel ?? [state.item.addon.name, state.item.info.quality].filter(Boolean).join(" · ");

  return (
    <div className="movie-player-overlay">
      <div className="movie-player-container">
        <div
          ref={raiz}
          className={`movie-player${telaCheia ? " fullscreen" : ""}${controles || carregando ? "" : " hide-cursor"}${toque ? " toque" : ""}`}
          onPointerMove={(e) => { if (e.pointerType === "mouse") mostrarControles(); }}
          onClick={ePlayerYoutube ? undefined : aoClicarTela}
        >
          <div className="video-container">
            {ePlayerYoutube ? (
              <iframe className="movie-video vs-player-youtube" src={pb.embedUrl} allow="autoplay; encrypted-media; fullscreen" allowFullScreen title={state.name} />
            ) : (
              <video
                ref={videoRef}
                className="movie-video"
                autoPlay
                playsInline
                // Only ask for CORS when the media comes from the Vision API (tracks
                // need it when the API is on another origin); third-party CDNs
                // usually send no CORS headers and would refuse to play.
                crossOrigin={isApiUrl(src) ? "anonymous" : undefined}
                style={{ ["--cue-escala" as string]: String(subtitleSize / 100) }}
                onLoadedMetadata={onLoadedMetadata}
                onTimeUpdate={() => {
                  onStarted();
                  void report();
                  setAtual(position());
                }}
                onProgress={(e) => {
                  const v = e.currentTarget;
                  if (v.buffered.length && isFinite(v.duration) && v.duration > 0) setCarregado((v.buffered.end(v.buffered.length - 1) / v.duration) * 100);
                }}
                onPlay={() => setTocando(true)}
                onPause={() => { setTocando(false); void report(true); }}
                onWaiting={() => setCarregando(true)}
                onPlaying={() => { setCarregando(false); setTocando(true); }}
                onCanPlay={() => setCarregando(false)}
                onVolumeChange={(e) => { setVolume(e.currentTarget.volume); setMudo(e.currentTarget.muted); }}
                onError={onError}
                onEnded={onEnded}
              >
                {allSubs.map((s, i) => (
                  <track key={i} kind="subtitles" src={mediaUrl(s.vttUrl)} srcLang={s.lang} label={rotuloLegenda(s, i)} />
                ))}
              </video>
            )}
          </div>

          {sinal && (
            <div key={sinal.n} className={`player-sinal ${sinal.tipo}`} aria-hidden="true">
              <span className="player-sinal-bola">
                {sinal.tipo === "pause" && <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2" /><rect x="13.9" y="5" width="3.6" height="14" rx="1.2" /></svg>}
                {sinal.tipo === "play" && <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.3v13.4a.9.9 0 0 0 1.4.8l10.4-6.7a.9.9 0 0 0 0-1.6L9.4 4.5A.9.9 0 0 0 8 5.3z" /></svg>}
                {(sinal.tipo === "volta" || sinal.tipo === "avanca") && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                    style={sinal.tipo === "volta" ? { transform: "scaleX(-1)" } : undefined}><path d="M5 6l6 6-6 6M12 6l6 6-6 6" /></svg>
                )}
              </span>
              {(sinal.tipo === "volta" || sinal.tipo === "avanca") && <span className="player-sinal-texto">{SKIP} s</span>}
            </div>
          )}

          {carregando && !message && !ePlayerYoutube && (
            <div className="player-overlay loading" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <CuboCarregando tamanho="tela" className="cubo-no-player" texto={pb.kind === "torrent" ? "Procurando fontes do torrent…" : undefined} />
            </div>
          )}

          {(message || (mode === "transcode" && probeWarning)) && (
            <div className="vs-player-aviso" role="status" onClick={(e) => e.stopPropagation()}>
              {message && <p>{message}</p>}
              {mode === "transcode" && probeWarning && <p>{probeWarning}</p>}
            </div>
          )}

          {ended && state.next && !settings.data?.autoplayNextEpisode && (
            <div className="next-episode-overlay" onClick={(e) => e.stopPropagation()}>
              <div className="next-episode-card">
                <div className="next-episode-info">
                  <span className="next-label">Próximo episódio</span>
                  <h4>{state.next.label}</h4>
                </div>
                <button className="next-episode-btn" onClick={playNext} autoFocus>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
                  <span>Reproduzir</span>
                </button>
              </div>
            </div>
          )}
          {ended && !state.next && (
            <div className="vs-player-aviso fim" role="status" onClick={(e) => e.stopPropagation()}>
              <p>Fim. O progresso foi salvo na sua lista.</p>
            </div>
          )}

          <div className={`player-controls${controles || carregando || ajustes || ePlayerYoutube ? " visible" : ""}${ePlayerYoutube ? " so-topo" : ""}`}
            onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) aoClicarTela(); }}>
            <div className="controls-top">
              <button className="control-btn back-btn" onClick={sair} title="Voltar (Esc)" aria-label="Voltar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
              </button>
              <div className="movie-title-bar">
                <h2>{state.name}</h2>
                <span className="movie-category">{subtitulo}</span>
              </div>
              <div className="top-actions" />
            </div>

            {toque && !ePlayerYoutube && !aoVivo && (
              <div className="controles-centro">
                <button className="centro-btn" onClick={(e) => { e.stopPropagation(); pular(-SKIP); mostrarControles(); }} aria-label={`Voltar ${SKIP} segundos`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 3.8v3.4h3.4" />
                    <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{SKIP}</text>
                  </svg>
                </button>
                <button className={`centro-btn centro-play${carregando ? " carregando" : ""}`} onClick={(e) => { e.stopPropagation(); alternarPlay(); mostrarControles(); }}
                  aria-label={tocando ? "Pausar" : "Reproduzir"}>
                  {tocando
                    ? <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
                    : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>}
                </button>
                <button className="centro-btn" onClick={(e) => { e.stopPropagation(); pular(SKIP); mostrarControles(); }} aria-label={`Avançar ${SKIP} segundos`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 3.8v3.4h-3.4" />
                    <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{SKIP}</text>
                  </svg>
                </button>
              </div>
            )}

            {!ePlayerYoutube && (
              <div className="controls-bottom" onClick={(e) => e.stopPropagation()}>
                {aoVivo ? <div className="vs-player-aovivo"><span><i /> AO VIVO</span></div> : <div
                  ref={barraRef}
                  className={`progress-container${arrastando !== null ? " arrastando" : ""}`}
                  role="slider"
                  aria-label="Progresso"
                  tabIndex={0}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(total)}
                  aria-valuenow={Math.round(mostrado)}
                  onPointerDown={(e) => {
                    if (!total) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setArrastando(fracaoDe(e.clientX));
                  }}
                  onPointerMove={(e) => { if (arrastando !== null) setArrastando(fracaoDe(e.clientX)); }}
                  onPointerUp={(e) => {
                    if (arrastando === null) return;
                    irPara(fracaoDe(e.clientX) * total);
                    setArrastando(null);
                  }}
                  onPointerCancel={() => setArrastando(null)}
                >
                  <div className="progress-buffered" style={{ width: `${mode === "direct" ? carregado : 0}%` }} />
                  <div className="progress-played" style={{ width: `${porcento}%` }} />
                  <div className="progress-thumb" style={{ left: `${porcento}%` }} />
                </div>}

                <div className="controls-row">
                  <div className="controls-left">
                    <button className="control-btn" onClick={alternarPlay} title={tocando ? "Pausar (K)" : "Reproduzir (K)"}>
                      {tocando
                        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="5" width="3.5" height="14" rx="1" /><rect x="14" y="5" width="3.5" height="14" rx="1" /></svg>
                        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z" /></svg>}
                    </button>
                    {!toque && (
                      <>
                        {!aoVivo && <><button className="control-btn" onClick={() => pular(-SKIP)} title={`Voltar ${SKIP}s (←)`}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 3.8v3.4h3.4" />
                            <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{SKIP}</text>
                          </svg>
                        </button>
                        <button className="control-btn" onClick={() => pular(SKIP)} title={`Avançar ${SKIP}s (→)`}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 3.8v3.4h-3.4" />
                            <text x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{SKIP}</text>
                          </svg>
                        </button></>}
                        <div className="volume-control">
                          <button className="control-btn" onClick={() => setMudo((m) => !m)} title="Mudo (M)">
                            {mudo || volume === 0
                              ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 5L6 9H2v6h4l5 4V5z" /><path d="M23 9l-6 6M17 9l6 6" /></svg>
                              : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 5L6 9H2v6h4l5 4V5z" /><path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" /></svg>}
                          </button>
                          <input type="range" min="0" max="1" step="0.05" value={mudo ? 0 : volume} className="volume-slider"
                            onChange={(e) => { setVolume(parseFloat(e.target.value)); setMudo(false); }} aria-label="Volume" />
                        </div>
                      </>
                    )}
                    <div className="time-resolution-display">
                      {aoVivo ? <span className="time-display vs-tempo-aovivo">Ao vivo · {state.item.addon.name}</span> : <span className="time-display">{tempo(mostrado)} / {tempo(total)}</span>}
                      {(state.item.info.quality || mode === "transcode") && (
                        <span className="video-resolution">{[state.item.info.quality, mode === "transcode" ? "transcodificado" : ""].filter(Boolean).join(" · ")}</span>
                      )}
                    </div>
                  </div>

                  <div className="controls-right">
                    {state.next && (
                      <button className="control-btn next-ep-btn" onClick={playNext} title={`Próximo: ${state.next.label}`}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
                      </button>
                    )}
                    <button className={`control-btn ajustes-btn${ajustes ? " active" : ""}`} onClick={() => setAjustes((v) => !v)}
                      title="Ajustes do vídeo: legendas, reprodução e link" aria-label="Ajustes do vídeo" aria-expanded={ajustes}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z" />
                      </svg>
                      {subtitle && <span className="ajustes-btn-cc" aria-hidden="true">CC</span>}
                    </button>
                    <button className="control-btn" onClick={alternarTelaCheia} title={telaCheia ? "Sair da tela cheia (F)" : "Tela cheia (F)"}>
                      {telaCheia
                        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 3v3a2 2 0 01-2 2H3m18 0h-3a2 2 0 01-2-2V3m0 18v-3a2 2 0 012-2h3M3 16h3a2 2 0 012 2v3" /></svg>
                        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3" /></svg>}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {ajustes && (
            <div className="vs-player-ajustes" role="dialog" aria-label="Ajustes do vídeo" onClick={(e) => e.stopPropagation()}>
              <header>
                <strong>Ajustes do vídeo</strong>
                <button onClick={() => setAjustes(false)} aria-label="Fechar">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </button>
              </header>
              <section>
                <h4>Legendas</h4>
                <div className="vs-player-opcoes">
                  <button className={subtitle === "" ? "on" : ""} onClick={() => setSubtitle("")}>Desligadas</button>
                  {allSubs.map((s, i) => {
                    const label = rotuloLegenda(s, i);
                    return <button key={i} className={subtitle === label ? "on" : ""} onClick={() => setSubtitle(label)}>{label}</button>;
                  })}
                </div>
                {subs.loading && <small>Procurando legendas nos add-ons…</small>}
                {!subs.loading && allSubs.length === 0 && <small>Nenhuma legenda encontrada para este título.</small>}
              </section>
              {pb.transcodeUrl && pb.kind !== "hls" && (
                <section>
                  <h4>Reprodução</h4>
                  <div className="vs-player-opcoes">
                    <button className={mode === "direct" ? "on" : ""} onClick={() => { if (mode !== "direct") { setTranscodeStart(0); setMode("direct"); } }}>Direta</button>
                    <button className={mode === "transcode" ? "on" : ""} onClick={() => { if (mode !== "transcode") { setTranscodeStart(position()); setMode("transcode"); } }}>Transcodificada (ffmpeg)</button>
                  </div>
                  <small>Use a transcodificação quando o vídeo não aparece ou fica sem som neste navegador.</small>
                </section>
              )}
              <section>
                <h4>Fonte</h4>
                <p className="vs-player-fonte">
                  {state.item.addon.name}{state.item.info.quality ? ` · ${state.item.info.quality}` : ""}{state.item.p2p ? " · P2P" : ""} · {pb.kind}
                </p>
                {pb.kind === "torrent" && <small>Torrent {pb.infoHash}: o servidor baixa as partes sob demanda. A primeira reprodução pode demorar enquanto encontra peers.</small>}
                <div className="vs-player-opcoes">
                  {pb.url && (
                    <button onClick={async () => (await copyText(absoluteUrl(pb.url))) && setToast("Link copiado — abra no VLC/mpv")}>Copiar link (VLC)</button>
                  )}
                  {state.next && <button onClick={playNext}>Próximo: {state.next.label}</button>}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

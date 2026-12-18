import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { absoluteUrl, enc, get, mediaUrl, post } from "../api";
import { Toast, copyText, formatDuration, useLoad } from "../components/ui";
import { href, withQuery } from "../router";
import type { LibraryItem, Settings, StreamsResponse, SubtitleItem } from "../types";
import { alternativesFor, startPlayback, type PlayState } from "./Detail";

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

export default function Player() {
  const state = useMemo(loadState, []);
  if (!state) {
    return (
      <div className="page">
        <p>Nada para reproduzir. Escolha um título e uma fonte.</p>
        <a className="btn" href="#/">
          Voltar
        </a>
      </div>
    );
  }
  return <PlayerView key={state.videoId + (state.item.playback.url ?? "")} state={state} />;
}

function PlayerView({ state }: { state: PlayState }) {
  const pb = state.item.playback;
  const videoRef = useRef<HTMLVideoElement>(null);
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
      failed.current = true;
      reportPlayback(false);
      const alts = state.alternatives ?? [];
      if (alts.length === 0) {
        setMessage(`${why} Nenhuma outra fonte disponível agora: tente mais tarde ou copie o link para o VLC.`);
        return;
      }
      setMessage(`${why} Trocando automaticamente para a próxima melhor fonte (${alts[0].addon.name})…`);
      setTimeout(() => {
        startPlayback({ ...state, item: alts[0], alternatives: alts.slice(1) });
        window.location.reload();
      }, 1200);
    },
    [state, reportPlayback],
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
    const limit = pb.kind === "torrent" ? 90_000 : 30_000;
    const t = setTimeout(() => {
      if (!started.current && !(videoRef.current && videoRef.current.currentTime > 0)) fallback("A fonte não começou a tocar.");
    }, limit);
    return () => clearTimeout(t);
  }, [pb.kind, fallback]);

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
    return mediaUrl(pb.url);
  }, [pb, mode, transcodeStart]);

  // Attach the source (hls.js for HLS when the browser lacks native support).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    setMessage(null);
    if (pb.kind === "hls" && mode === "direct" && !video.canPlayType("application/vnd.apple.mpegurl")) {
      // hls.js is loaded on demand so the main bundle stays small.
      let destroyed = false;
      let destroy = () => {};
      import("hls.js").then(({ default: Hls }) => {
        if (destroyed) return;
        if (!Hls.isSupported()) {
          setMessage("Este navegador não suporta HLS.");
          return;
        }
        const hls = new Hls();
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
    if (!v || resumeApplied.current || !resumeAt) return;
    resumeApplied.current = true;
    if (mode === "direct") v.currentTime = resumeAt;
    else if (transcodeStart === 0) setTranscodeStart(resumeAt);
    setToast(`Retomando em ${formatDuration(resumeAt * 1000)}`);
  }

  function onError() {
    if (mode === "direct" && pb.transcodeUrl) {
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
      const r = await get<StreamsResponse>(`/api/streams/${enc(state.type)}/${enc(state.next.videoId)}`);
      const binge = state.item.stream.behaviorHints?.bingeGroup;
      const playable = r.streams.filter((s) => ["http", "hls"].includes(s.playback.kind) || (s.playback.kind === "torrent" && s.playback.url));
      const pick = (binge && playable.find((s) => s.stream.behaviorHints?.bingeGroup === binge)) || r.recommended || playable[0];
      if (!pick) {
        window.location.hash = withQuery(href("detail", state.type, state.id), { video: state.next.videoId });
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
      window.location.hash = withQuery(href("detail", state.type, state.id), { video: state.next.videoId });
    }
  }

  const allSubs: SubtitleItem[] = useMemo(() => [...(state.item.subtitles ?? []), ...(subs.data?.subtitles ?? [])], [state.item.subtitles, subs.data]);

  // Show the chosen subtitle track.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    for (const track of Array.from(v.textTracks)) track.mode = track.label === subtitle ? "showing" : "disabled";
  }, [subtitle, allSubs]);

  const subtitleSize = settings.data?.subtitleSize ?? 100;

  return (
    <div className="player-page">
      <div className="player-top">
        <a className="btn ghost" href={withQuery(href("detail", state.type, state.id), { video: state.type === "movie" ? undefined : state.videoId })}>
          ← Voltar
        </a>
        <div className="player-title">
          <b>{state.name}</b> {state.episodeLabel && <span className="muted">· {state.episodeLabel}</span>}
          <div className="muted small">
            {state.item.addon.name} · {state.item.info.quality ?? ""} {state.item.p2p ? "· P2P" : ""} · modo: {mode === "direct" ? "direto" : "transcodificado"}
          </div>
        </div>
      </div>

      {pb.kind === "youtube" && pb.embedUrl ? (
        <iframe className="player-video" src={pb.embedUrl} allow="autoplay; encrypted-media; fullscreen" allowFullScreen title={state.name} />
      ) : (
        <video
          ref={videoRef}
          className="player-video"
          controls
          autoPlay
          playsInline
          // Only ask for CORS when the media comes from the Vision API (tracks
          // need it when the API is on another origin); third-party CDNs
          // usually send no CORS headers and would refuse to play.
          crossOrigin={isApiUrl(src) ? "anonymous" : undefined}
          style={{ ["--cue-size" as string]: `${subtitleSize}%` }}
          onLoadedMetadata={onLoadedMetadata}
          onTimeUpdate={() => {
            onStarted();
            void report();
          }}
          onPause={() => void report(true)}
          onError={onError}
          onEnded={onEnded}
        >
          {allSubs.map((s, i) => (
            <track key={i} kind="subtitles" src={mediaUrl(s.vttUrl)} srcLang={s.lang} label={`${s.lang}${s.addon ? " · " + s.addon.name : ""} #${i + 1}`} />
          ))}
        </video>
      )}

      {message && <div className="alert info">{message}</div>}
      {mode === "transcode" && probeWarning && <div className="alert info">{probeWarning}</div>}

      <div className="player-controls">
        <label>
          Legenda
          <select value={subtitle} onChange={(e) => setSubtitle(e.target.value)}>
            <option value="">Desligada</option>
            {allSubs.map((s, i) => {
              const label = `${s.lang}${s.addon ? " · " + s.addon.name : ""} #${i + 1}`;
              return (
                <option key={i} value={label}>
                  {label}
                </option>
              );
            })}
          </select>
        </label>
        {pb.transcodeUrl && pb.kind !== "hls" && (
          <button
            className="btn"
            onClick={() => {
              setTranscodeStart(mode === "direct" ? position() : 0);
              setMode(mode === "direct" ? "transcode" : "direct");
            }}
          >
            {mode === "direct" ? "Usar transcodificação" : "Usar reprodução direta"}
          </button>
        )}
        {mode === "transcode" && (
          <label>
            Pular para (min)
            <input
              type="number"
              min={0}
              step={1}
              style={{ width: 90 }}
              onKeyDown={(e) => {
                if (e.key === "Enter") setTranscodeStart(Number((e.target as HTMLInputElement).value) * 60);
              }}
              placeholder={probeDuration ? `de ${Math.round(probeDuration / 60)}` : ""}
            />
          </label>
        )}
        {pb.url && (
          <button className="btn" onClick={async () => (await copyText(absoluteUrl(pb.url))) && setToast("Link copiado — abra no VLC/mpv")}>
            Copiar link (VLC)
          </button>
        )}
        {state.next && (
          <button className="btn primary" onClick={playNext}>
            Próximo: {state.next.label} →
          </button>
        )}
      </div>
      {ended && !state.next && <div className="alert info">Fim. O progresso foi salvo na biblioteca.</div>}
      {pb.kind === "torrent" && (
        <p className="muted small">
          Torrent {pb.infoHash}: o servidor baixa as partes sob demanda. A primeira reprodução pode demorar enquanto encontra peers.
        </p>
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

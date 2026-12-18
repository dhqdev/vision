import { useMemo, useState } from "react";
import { absoluteUrl, enc, errorMessage, get, post, put, del } from "../api";
import { Empty, ErrorBox, Spinner, Toast, copyText, formatBytes, useLoad } from "../components/ui";
import { href, navigate, withQuery, type Route } from "../router";
import type { AddonRef, LibraryItem, Meta, StreamItem, StreamsResponse, Video } from "../types";

export interface PlayState {
  type: string;
  id: string;
  videoId: string;
  name: string;
  episodeLabel?: string;
  poster?: string;
  posterShape?: string;
  item: StreamItem;
  next?: { videoId: string; label: string };
}

export function startPlayback(s: PlayState) {
  sessionStorage.setItem("vision.play", JSON.stringify(s));
  navigate(`/player`);
}

function episodeLabel(v: Video) {
  if (v.season !== undefined && v.episode !== undefined) return `T${v.season}E${v.episode}${v.title || v.name ? " · " + (v.title ?? v.name) : ""}`;
  return v.title ?? v.name ?? v.id;
}

export default function Detail({ route }: { route: Route }) {
  const [, type, id] = route.parts;
  const videoParam = route.query.get("video") ?? "";
  const [toast, setToast] = useState<string | null>(null);

  const meta = useLoad(
    () => get<{ meta: Meta; addon: AddonRef; libraryItem: LibraryItem | null }>(`/api/meta/${enc(type)}/${enc(id)}`),
    [type, id],
  );
  const m = meta.data?.meta;
  const lib = meta.data?.libraryItem;
  const inLibrary = !!lib && !lib.removed;

  const videos = useMemo(() => m?.videos ?? [], [m]);
  const seasons = useMemo(() => Array.from(new Set(videos.map((v) => v.season ?? 0))).sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b)), [videos]);
  const isSeries = videos.length > 0 && type !== "movie";
  const defaultVideo = m?.behaviorHints?.defaultVideoId;
  const videoId = videoParam || (isSeries ? "" : defaultVideo || id);
  const currentVideo = videos.find((v) => v.id === videoId);
  const [season, setSeason] = useState<number | null>(null);
  const activeSeason = season ?? currentVideo?.season ?? (lib?.state.videoId ? videos.find((v) => v.id === lib.state.videoId)?.season : undefined) ?? seasons[0] ?? 1;

  const watched = new Set(lib?.state.watchedVideos ?? []);

  async function toggleLibrary() {
    if (!m) return;
    try {
      if (inLibrary) await del(`/api/library/${enc(type)}/${enc(id)}`);
      else await put(`/api/library/${enc(type)}/${enc(id)}`, { name: m.name, poster: m.poster, posterShape: m.posterShape });
      meta.reload();
      setToast(inLibrary ? "Removido da biblioteca" : "Adicionado à biblioteca");
    } catch (e) {
      setToast(errorMessage(e));
    }
  }

  async function markWatched(videoIds: string[], value: boolean) {
    if (!m) return;
    try {
      await post(`/api/library/${enc(type)}/${enc(id)}/watched`, { name: m.name, poster: m.poster, posterShape: m.posterShape, videoIds, watched: value });
      meta.reload();
    } catch (e) {
      setToast(errorMessage(e));
    }
  }

  if (meta.loading) return <Spinner label="Buscando metadados nos add-ons…" />;
  if (meta.error || !m) return <div className="page"><ErrorBox error={meta.error ?? "não encontrado"} onRetry={meta.reload} /></div>;

  const nextOf = (vid: string) => {
    const i = videos.findIndex((v) => v.id === vid);
    const n = i >= 0 ? videos[i + 1] : undefined;
    return n && (n.season ?? 0) !== 0 ? { videoId: n.id, label: episodeLabel(n) } : undefined;
  };

  return (
    <div className="page detail">
      {m.background && <div className="backdrop" style={{ backgroundImage: `url(${m.background})` }} />}
      <div className="detail-head">
        {m.poster && <img className="detail-poster" src={m.poster} alt="" />}
        <div className="detail-info">
          {m.logo ? <img className="detail-logo" src={m.logo} alt={m.name} /> : <h1>{m.name}</h1>}
          <div className="meta-line">
            {m.releaseInfo && <span>{m.releaseInfo}</span>}
            {m.runtime && <span>{m.runtime}</span>}
            {m.imdbRating && <span>★ {m.imdbRating}</span>}
            {m.genres?.map((g) => <span key={g} className="tag">{g}</span>)}
          </div>
          {m.description && <p className="description">{m.description}</p>}
          {m.cast && m.cast.length > 0 && <p className="muted small">Elenco: {m.cast.slice(0, 8).join(", ")}</p>}
          {m.director && m.director.length > 0 && <p className="muted small">Direção: {m.director.join(", ")}</p>}
          <div className="actions">
            <button className="btn" onClick={toggleLibrary}>
              {inLibrary ? "✓ Na biblioteca" : "+ Biblioteca"}
            </button>
            {!isSeries && (
              <button className="btn" onClick={() => markWatched([], !(lib && lib.state.timesWatched > 0))}>
                {lib && lib.state.timesWatched > 0 ? "Marcar como não assistido" : "Marcar como assistido"}
              </button>
            )}
            {m.trailers?.[0] && (
              <a className="btn" href={`https://www.youtube.com/watch?v=${enc(m.trailers[0].source)}`} target="_blank" rel="noreferrer">
                ▶ Trailer
              </a>
            )}
          </div>
          <p className="muted small">Metadados de: {meta.data?.addon.name}</p>
        </div>
      </div>

      {isSeries && (
        <section className="episodes">
          <div className="chips">
            {seasons.map((s) => (
              <button key={s} className={s === activeSeason ? "chip active" : "chip"} onClick={() => setSeason(s)}>
                {s === 0 ? "Especiais" : `Temporada ${s}`}
              </button>
            ))}
          </div>
          <div className="episode-list">
            {videos
              .filter((v) => (v.season ?? 0) === activeSeason)
              .map((v) => (
                <div key={v.id} className={"episode" + (v.id === videoId ? " active" : "")}>
                  <a href={withQuery(href("detail", type, id), { video: v.id })} className="episode-main">
                    {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" />}
                    <div>
                      <div className="episode-title">
                        {watched.has(v.id) && <span className="watched-dot" title="Assistido">●</span>} {episodeLabel(v)}
                      </div>
                      {v.released && <div className="muted small">{new Date(v.released).toLocaleDateString("pt-BR")}</div>}
                      {v.overview && <div className="muted small clamp">{v.overview}</div>}
                    </div>
                  </a>
                  <button className="btn small ghost" onClick={() => markWatched([v.id], !watched.has(v.id))} title="Alternar assistido">
                    {watched.has(v.id) ? "✓" : "○"}
                  </button>
                </div>
              ))}
          </div>
        </section>
      )}

      {videoId ? (
        <Streams
          type={type}
          videoId={videoId}
          title={currentVideo ? episodeLabel(currentVideo) : m.name}
          onPlay={(item) =>
            startPlayback({
              type,
              id,
              videoId,
              name: m.name,
              episodeLabel: currentVideo ? episodeLabel(currentVideo) : undefined,
              poster: m.poster,
              posterShape: m.posterShape,
              item,
              next: isSeries ? nextOf(videoId) : undefined,
            })
          }
          onToast={setToast}
        />
      ) : (
        isSeries && <Empty>Escolha um episódio para ver as fontes.</Empty>
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function Streams({ type, videoId, title, onPlay, onToast }: { type: string; videoId: string; title: string; onPlay: (s: StreamItem) => void; onToast: (m: string) => void }) {
  const [sort, setSort] = useState("");
  const [quality, setQuality] = useState("");
  const [hideP2P, setHideP2P] = useState<string>("");
  const streams = useLoad(
    () => get<StreamsResponse>(withQuery(`/api/streams/${enc(type)}/${enc(videoId)}`, { sort, quality, hideP2P })),
    [type, videoId, sort, quality, hideP2P],
  );

  return (
    <section className="streams">
      <div className="row-head">
        <h2>Fontes · {title}</h2>
        <div className="filters inline">
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="">Ordem: padrão</option>
            <option value="addon">Ordem dos add-ons</option>
            <option value="quality">Qualidade</option>
            <option value="seeders">Seeders</option>
            <option value="size">Tamanho</option>
          </select>
          <select value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option value="">Todas as qualidades</option>
            <option>4K</option>
            <option>1080p</option>
            <option>720p</option>
            <option>480p</option>
          </select>
          <select value={hideP2P} onChange={(e) => setHideP2P(e.target.value)}>
            <option value="">P2P: padrão</option>
            <option value="true">Ocultar P2P</option>
            <option value="false">Mostrar P2P</option>
          </select>
        </div>
      </div>
      {streams.loading && <Spinner label="Consultando add-ons de streams…" />}
      {streams.error && <ErrorBox error={streams.error} onRetry={streams.reload} />}
      {streams.data && (
        <>
          <div className="addon-summary">
            {streams.data.addons.map((a) => (
              <span key={a.addon.key} className={"tag" + (a.error ? " bad" : "")} title={a.error ?? `${a.durationMs} ms`}>
                {a.addon.name}: {a.error ? a.error : a.count}
              </span>
            ))}
          </div>
          {streams.data.noAddon && <Empty>Nenhum add-on de streams instalado para este conteúdo. Veja o registro em <a href="#/addons">Add-ons</a>.</Empty>}
          {!streams.data.noAddon && streams.data.streams.length === 0 && <Empty>Nenhuma fonte encontrada.</Empty>}
          <div className="stream-list">
            {streams.data.streams.map((s, i) => (
              <StreamCard key={i} item={s} onPlay={() => onPlay(s)} onToast={onToast} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function StreamCard({ item, onPlay, onToast }: { item: StreamItem; onPlay: () => void; onToast: (m: string) => void }) {
  const { stream, playback: pb, info } = item;
  const lines = [stream.title ?? stream.description ?? ""].join("\n").split("\n").filter(Boolean);
  const playable = pb.kind === "http" || pb.kind === "hls" || (pb.kind === "torrent" && !!pb.url);
  return (
    <div className="stream-card">
      <div className="stream-name">
        <b>{(stream.name ?? item.addon.name).split("\n").join(" ")}</b>
        <span className="muted small">{item.addon.name}</span>
      </div>
      <div className="stream-desc">
        {lines.slice(0, 3).map((l, i) => (
          <div key={i}>{l}</div>
        ))}
        <div className="tags">
          {info.quality && <span className="tag">{info.quality}</span>}
          {info.hdr?.map((h) => <span key={h} className="tag">{h}</span>)}
          {info.codec && <span className="tag">{info.codec}</span>}
          {info.size ? <span className="tag">{formatBytes(info.size)}</span> : null}
          {info.seeders ? <span className="tag">👤 {info.seeders}</span> : null}
          {info.cached && <span className="tag good">⚡ cache</span>}
          {info.languages?.map((l) => <span key={l} className="tag">{l}</span>)}
          {item.p2p && <span className="tag warn">P2P</span>}
          <span className="tag">{pb.kind}</span>
          {!pb.webReady && playable && <span className="tag warn" title="Pode precisar de transcodificação no navegador">talvez não toque no navegador</span>}
        </div>
        {pb.reason && <div className="muted small">{pb.reason}</div>}
      </div>
      <div className="stream-actions">
        {playable && (
          <button className="btn primary" onClick={onPlay}>
            ▶ Assistir
          </button>
        )}
        {pb.kind === "youtube" && (
          <button className="btn primary" onClick={onPlay}>
            ▶ YouTube
          </button>
        )}
        {(pb.kind === "external" || pb.kind === "youtube") && pb.externalUrl && (
          <a className="btn" href={pb.externalUrl} target="_blank" rel="noreferrer">
            Abrir ↗
          </a>
        )}
        {pb.url && (
          <button className="btn small" onClick={async () => (await copyText(absoluteUrl(pb.url))) && onToast("Link copiado (VLC/mpv)")}>
            Copiar link
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A ficha de um título com a cara da ficha do Ovion: uma janela por cima da
 * tela de onde veio (no celular, uma folha que sobe de baixo e fecha ao
 * arrastar para baixo), com o banner, a capa, os selos, Assistir, Minha lista,
 * os episódios e as fontes.
 *
 * Os dados e as chamadas são os mesmos do Vision: /api/meta, /api/streams
 * (ordem, qualidade e P2P), a escolha automática da melhor fonte com as
 * alternativas para o player trocar sozinho, a biblioteca e os assistidos.
 */
import { LogoTitulo } from "../components/LogoTitulo";
import { encerrarJanela, janelaAberta } from "../lib/janelaFlutuante";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { absoluteUrl, currentUser, enc, errorMessage, get, patch, post, put, del, veFontes } from "../api";
import { Toast, copyText, formatBytes, useLoad } from "../components/ui";
import { useConsulta, useEhCelular } from "../components/tela";
import { Comentarios } from "../components/Comentarios";
import { MaisDoGenero } from "../components/MaisDoGenero";
import { Estudios, FichaInfo, duracao } from "../components/FichaInfo";
import { marcarNaLista } from "../lib/biblioteca";
import { aquecer, aquecerVideo, aquecido, esquecerAquecidos, urlDaFicha, urlDasFontes } from "../lib/aquecer";
import { previaGuardada, rotaFicha, type PreviaDaFicha } from "../lib/abrir";
import { buscaDaPessoa } from "../lib/buscar";
import { idiomaDoTitulo, lembrarIdioma, nomeIdioma, rotuloDoIdioma, valeParaTodos } from "../lib/idiomas";
import { imagemPara } from "../lib/imagens";
import { Bandeira } from "../components/Bandeira";
import { goBack, href, navigate, replaceRoute, withQuery, type Route } from "../router";
import { JanelaDoTrailer } from "../trailer/JanelaDoTrailer";
import { useTrailerNoTablet } from "../trailer/noTablet";
import { pecasDaTv } from "../tv/pecas";
import type { AddonRef, LibraryItem, Meta, StreamItem, StreamsResponse, TmdbDetails, TmdbEpisode, Video } from "../types";
import "../styles/vod.css";
import "../styles/ficha-vs.css";
import "../styles/ficha-pagina.css";

export interface PlayState {
  type: string;
  id: string;
  videoId: string;
  name: string;
  episodeLabel?: string;
  poster?: string;
  posterShape?: string;
  item: StreamItem;
  /** Next best streams: the player switches to them by itself if one fails. */
  alternatives?: StreamItem[];
  next?: { videoId: string; label: string };
  /** Onde começar (segundos), já sabido pela ficha: o vídeo não espera a biblioteca. */
  resumeAt?: number;
  /** Imagem larga e logo do título: a tela de abertura do player enquanto o vídeo chega. */
  fundo?: string;
  logo?: string;
  /**
   * Uma troca que a pessoa pediu no meio do vídeo (idioma, servidor, qualidade):
   * o que tocava antes. Se a nova fonte não abrir logo, o player volta para ela,
   * do mesmo ponto, em vez de ficar carregando.
   */
  voltarPara?: { item: StreamItem; alternatives?: StreamItem[]; /** "Inglês", "outra fonte"… */ rotulo: string; falhas?: number };
  /** Veio de uma troca no meio do vídeo: resumeAt é o ponto exato (vale mais que a biblioteca). */
  noMeio?: boolean;
  /** O idioma de áudio pedido ("pt-BR", "original", "es"…): o player põe a faixa do arquivo nesse idioma. */
  idioma?: string;
  /** A língua original do título (TMDB: "en", "ja"…): qual faixa é a do "Original · Legendado". */
  linguaOriginal?: string;
  /** Veio do celular para a TV: o perfil de quem mandou (o que foi visto fica com ele). */
  perfil?: string;
  /** Um aviso para mostrar quando esta fonte abrir ("Esta versão veio sem áudio em Francês…"). */
  aviso?: string;
}

/** O player já aberto troca de vídeo na hora (fonte, qualidade, próximo episódio). */
export const EVENTO_PLAY = "vision-play";

/** O endereço de agora é o do player (ele ainda fica um instante na tela depois de fechar). */
export const noPlayer = () => /^#\/player(\/|\?|$)/.test(window.location.hash);

export function startPlayback(s: PlayState) {
  sessionStorage.setItem("vision.play", JSON.stringify(s));
  if (noPlayer()) window.dispatchEvent(new Event(EVENTO_PLAY));
  else {
    encerrarJanela(); // o que tocava na janela flutuante dá lugar a este
    navigate(`/player`);
  }
}

/**
 * O próprio player troca de vídeo (outra fonte, próximo episódio). Tocando na
 * janela flutuante, troca nela, sem tirar a pessoa da tela onde está; e, se ela
 * já saiu do player, não o traz de volta.
 */
export function trocarNoPlayer(s: PlayState) {
  if (!noPlayer() && !janelaAberta()) return;
  sessionStorage.setItem("vision.play", JSON.stringify(s));
  window.dispatchEvent(new Event(EVENTO_PLAY));
}

/** Segundos onde a pessoa parou neste vídeo (0: do começo; quase no fim também recomeça). */
export function pontoDeRetomada(lib: LibraryItem | null | undefined, videoId: string): number {
  const st = lib?.state;
  if (!st || st.videoId !== videoId || st.timeOffset <= 0) return 0;
  if (st.duration > 0 && st.timeOffset / st.duration > 0.95) return 0;
  return st.timeOffset / 1000;
}

function episodeLabel(v: Video) {
  if (v.season !== undefined && v.episode !== undefined) return `T${v.season}E${v.episode}${v.title || v.name ? " · " + (v.title ?? v.name) : ""}`;
  return v.title ?? v.name ?? v.id;
}

/**
 * O episódio depois deste, na ordem da ficha. Os especiais ficam no fim da
 * lista e não são continuação; o que ainda não estreou não tem o que tocar.
 */
export function episodioSeguinte(videos: Video[], videoId: string): PlayState["next"] {
  const i = videos.findIndex((v) => v.id === videoId);
  const n = i >= 0 ? videos[i + 1] : undefined;
  if (!n || (n.released && Date.parse(n.released) > Date.now())) return undefined;
  // Sem temporada: é um especial, a não ser que a série inteira venha assim (alguns animes).
  if (!n.season && videos.some((v) => v.season)) return undefined;
  return { videoId: n.id, label: episodeLabel(n) };
}

const AO_VIVO = new Set(["tv", "channel", "events"]);
const TIPO: Record<string, string> = { movie: "FILME", series: "SÉRIE", anime: "ANIME", channel: "CANAL", tv: "TV" };
const rotaDaFicha = (type: string, id: string, video?: string) => withQuery(href("detail", type, id).slice(1), { video });

/** "136" → "2h 16min". */

/**
 * A ficha enquanto os dados chegam: o que o cartão já sabia (fundo, capa, logo
 * ou nome, ano, nota, sinopse) no lugar exato da ficha pronta, e um brilho
 * correndo só onde ainda falta. Sem pulo quando a ficha chega.
 */
function FichaCarregando({ previa, type, aoFechar }: { previa: PreviaDaFicha | null; type: string; aoFechar: () => void }) {
  const fundo = imagemPara(previa?.background, "tela");
  const capa = previa?.poster;
  return (
    <>
      <div className="vod-ficha-hero com-fundo vs-ficha-carregando" aria-busy="true">
        <div className={`vod-ficha-banner${fundo ? "" : " esperando"}`}>
          {capa && <img className="vod-ficha-banner-reserva" src={capa} alt="" referrerPolicy="no-referrer" />}
          {fundo && <img className="vod-ficha-banner-img" src={fundo} alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer"
            ref={(el) => { if (el?.complete && el.naturalWidth) el.classList.add("carregou", "ja"); }}
            onLoad={(e) => e.currentTarget.classList.add("carregou")} />}
        </div>
        <div className="vod-ficha-hero-veu" />
        <button className="vod-btn-fechar" onClick={aoFechar} aria-label="Fechar">×</button>
        <div className="vod-ficha-hero-corpo">
          <div className="vod-ficha-hero-capa">{capa ? <img src={capa} alt="" referrerPolicy="no-referrer" /> : <span className="vs-brilho vs-brilho-capa" />}</div>
          <div className="vod-ficha-hero-detalhes">
            <span className="vod-ficha-tag-tipo">{TIPO[type] ?? type.toUpperCase()}</span>
            <LogoTitulo src={previa?.logo} alt={previa?.name ?? ""} envolver={(img) => <h2 className="vod-ficha-titulo vs-ficha-logo">{img}</h2>}
              senao={previa?.name ? <h2 className="vod-ficha-titulo">{previa.name}</h2> : <span className="vs-brilho vs-brilho-titulo" />} />
            <div className="vod-ficha-selos">
              {previa?.imdbRating && Number(previa.imdbRating) > 0 && <span className="vod-selo-nota">★ {previa.imdbRating}</span>}
              {previa?.releaseInfo && <span className="vod-selo">{previa.releaseInfo}</span>}
              <span className="vs-brilho vs-brilho-selo" /><span className="vs-brilho vs-brilho-selo" />
            </div>
            {previa?.genres?.length ? <p className="vod-ficha-generos-linha">{previa.genres.slice(0, 3).join("  ·  ")}</p> : null}
            <div className="vod-ficha-botoes">
              <span className="vod-btn-assistir vs-btn-esperando" aria-hidden="true"><span className="vs-ficha-pontos"><i /><i /><i /></span></span>
              <div className="vod-ficha-icones" aria-hidden="true">
                {[0, 1, 2].map((i) => <span key={i} className="vod-acao-icone"><span className="vod-acao-icone-bola vs-brilho" /></span>)}
              </div>
            </div>
            {previa?.description
              ? <div className="vs-ficha-sinopse-caixa"><p className="vod-ficha-sinopse">{previa.description}</p></div>
              : <div className="vs-brilho-linhas" aria-hidden="true"><span className="vs-brilho" /><span className="vs-brilho" /><span className="vs-brilho" /></div>}
          </div>
        </div>
      </div>
      <div className="vod-ficha-corpo"><span className="visualmente-oculto" role="status">Buscando os dados de {previa?.name ?? "o título"}…</span></div>
    </>
  );
}

/** Classificação indicativa do Brasil, com a cor oficial. */
function Classificacao({ valor }: { valor: string }) {
  const v = valor.toUpperCase().replace(/ANOS?/, "").trim();
  const classe = v === "L" || v === "LIVRE" ? "livre" : `c${v.replace(/\D/g, "")}`;
  return <span className={`vs-classificacao ${classe}`} title={v === "L" || v === "LIVRE" ? "Livre para todos os públicos" : `Não recomendado para menores de ${v} anos`}>{v === "LIVRE" ? "L" : v}</span>;
}

export default function Detail({ route }: { route: Route }) {
  const [, type, id] = route.parts;
  const videoParam = route.query.get("video") ?? "";
  const [toast, setToast] = useState<string | null>(null);
  const celular = useEhCelular();
  /** Computador: a ficha vira a página inteira do título (banner de ponta a ponta, cartão de informações). */
  const pagina = useConsulta("(min-width: 1024px) and (hover: hover) and (pointer: fine)");
  const [sinopseAberta, setSinopseAberta] = useState(false);
  /** A melhor imagem e o HDR que as fontes do título têm (selos 4K / HDR). */
  const [imagem, setImagem] = useState<{ res: number; hdr: string } | null>(null);
  const janela = useRef<HTMLElement>(null);
  const fontesRef = useRef<HTMLDivElement>(null);
  /** Dar o play assim que as fontes deste vídeo chegarem (Assistir, episódio, ?play=1). */
  const [tocarAo, setTocarAo] = useState<string | null>(null);
  /**
   * Do toque em Assistir até o player abrir, a tela já é a abertura do vídeo
   * (a imagem do título, o logo e a linha correndo, iguais às do player): nada
   * de ver a ficha carregando no meio do caminho.
   */
  const [abrindo, setAbrindo] = useState(() => route.query.get("play") === "1");

  type RespostaFicha = { meta: Meta; addon: AddonRef; libraryItem: LibraryItem | null; details?: TmdbDetails };
  const chaveDaFicha = `${type}/${id}`;
  const meta = useLoad(async () => {
    // As fontes já saem junto com a ficha (não esperam ela chegar).
    aquecer(type, id, { video: videoParam || undefined });
    const r = await (aquecido<RespostaFicha>(urlDaFicha(type, id)) ?? get<RespostaFicha>(urlDaFicha(type, id)));
    return { ...r, chave: chaveDaFicha };
  }, [type, id]);
  /**
   * A primeira carga deste título. Recarregar (pôs na lista, marcou como visto)
   * só troca os dados: a tela não volta ao esqueleto, e as fontes não recarregam.
   */
  const jaVeio = meta.data?.chave === chaveDaFicha;
  const carregandoFicha = meta.loading && !jaVeio;
  const m = meta.data?.meta;
  /** A ficha do TMDB em português (sinopse, elenco com fotos, trailer, logo), quando há. */
  const d = meta.data?.details;
  const lib = meta.data?.libraryItem;
  const inLibrary = !!lib && !lib.removed;

  const videos = useMemo(() => m?.videos ?? [], [m]);
  const seasons = useMemo(() => Array.from(new Set(videos.map((v) => v.season ?? 0))).sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b)), [videos]);
  const isSeries = videos.length > 0 && type !== "movie";
  const defaultVideo = m?.behaviorHints?.defaultVideoId;
  /** Na TV (tv/FichaTv.tsx), a série já abre com as fontes do episódio da vez. */
  const FichaTv = pecasDaTv.Ficha;
  const daVez = FichaTv && isSeries ? (videos.find((v) => v.id === lib?.state.videoId) ?? videos.find((v) => (v.season ?? 0) !== 0) ?? videos[0])?.id : undefined;
  const videoId = videoParam || (isSeries ? daVez ?? "" : defaultVideo || id);
  const currentVideo = videos.find((v) => v.id === videoId);
  const [season, setSeason] = useState<number | null>(null);
  const activeSeason = season ?? currentVideo?.season ?? (lib?.state.videoId ? videos.find((v) => v.id === lib.state.videoId)?.season : undefined) ?? seasons.find((s) => s !== 0) ?? seasons[0] ?? 1;

  const watched = new Set(lib?.state.watchedVideos ?? []);

  // ?play=1 (Assistir no Início, Continuar assistindo): toca a melhor fonte assim que a ficha abrir.
  const pediuPlay = route.query.get("play") === "1";
  useEffect(() => {
    if (!pediuPlay || !m) return;
    let alvo = videoParam;
    if (!alvo && isSeries) {
      const retomar = lib?.state.videoId && videos.some((v) => v.id === lib.state.videoId) ? lib.state.videoId : undefined;
      alvo = retomar ?? (videos.find((v) => (v.season ?? 0) !== 0) ?? videos[0])?.id ?? "";
    }
    if (!alvo && !isSeries) alvo = defaultVideo || id;
    setTocarAo(alvo || null);
    if (!alvo) setAbrindo(false);
    replaceRoute(rotaDaFicha(type, id, isSeries ? alvo : videoParam || undefined));
  }, [pediuPlay, m]); // eslint-disable-line react-hooks/exhaustive-deps

  const fechar = useCallback(() => goBack("/"), []);
  useEffect(() => { if (meta.error) setAbrindo(false); }, [meta.error]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".movie-player-overlay")) { e.preventDefault(); fechar(); } };
    window.addEventListener("keydown", k);
    document.documentElement.classList.add("ficha-aberta");
    return () => { window.removeEventListener("keydown", k); document.documentElement.classList.remove("ficha-aberta"); };
  }, [fechar]);

  // A janela começa do topo a cada título novo.
  useEffect(() => { janela.current?.scrollTo({ top: 0 }); setSeason(null); setSinopseAberta(false); setImagem(null); }, [type, id]);

  // Celular e tablet: arrastar para baixo (com a ficha no topo) fecha, como nos apps.
  const arrasto = useRef<{ y: number; x: number; dy: number; ativo: boolean } | null>(null);
  const aoTocar = (e: React.TouchEvent) => {
    const el = janela.current;
    if (!el || el.scrollTop > 2 || !celular || e.touches.length > 1 || (e.target as Element).closest("textarea, input")) { arrasto.current = null; return; }
    const t = e.touches[0];
    arrasto.current = { y: t.clientY, x: t.clientX, dy: 0, ativo: false };
  };
  const aoArrastar = (e: React.TouchEvent) => {
    const a = arrasto.current;
    const el = janela.current;
    if (!a || !el) return;
    const t = e.touches[0];
    const dy = t.clientY - a.y;
    if (!a.ativo) {
      if (Math.abs(t.clientX - a.x) > Math.abs(dy) || dy <= 6) { if (dy < 0 || Math.abs(t.clientX - a.x) > 10) arrasto.current = null; return; }
      a.ativo = true;
    }
    a.dy = Math.max(0, dy);
    el.style.transition = "none";
    el.style.transform = `translateY(${a.dy}px)`;
  };
  const aoSoltar = () => {
    const a = arrasto.current;
    const el = janela.current;
    arrasto.current = null;
    if (!a || !el || !a.ativo) return;
    el.style.transition = "transform 0.22s ease";
    if (a.dy > 110) {
      el.style.transform = "translateY(100%)";
      window.setTimeout(() => flushSync(() => fechar()), 200);
    } else {
      el.style.transform = "";
    }
  };

  async function toggleLibrary() {
    if (!m) return;
    try {
      if (inLibrary) await del(`/api/library/${enc(type)}/${enc(id)}`);
      else await put(`/api/library/${enc(type)}/${enc(id)}`, { name: m.name, poster: m.poster, posterShape: m.posterShape });
      marcarNaLista(type, id, !inLibrary);
      meta.reload();
      setToast(inLibrary ? "Removido da Minha lista" : "Adicionado à Minha lista");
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

  const escolherEpisodio = (v: Video, tocar: boolean) => {
    if (tocar) { setTocarAo(v.id); setAbrindo(true); }
    replaceRoute(rotaDaFicha(type, id, v.id));
  };

  /** Super admin: põe esta fonte na fila do canal do Telegram (painel › Telegram). */
  const guardarNoTelegram = async (item: StreamItem) => {
    if (!m) return;
    try {
      const r = await post<{ queued: boolean; file: { status: string } }>("/api/superadmin/telegram/files", {
        type, id, videoId, title: m.name, poster: m.poster, category: m.genres?.[0] ?? "", original: d?.originalLanguage, stream: item.stream,
      });
      setToast(r.queued ? "Na fila do Telegram: acompanhe em /admin › Telegram" : r.file.status === "concluido" ? "Este já está no canal do Telegram" : "Este já está na fila do Telegram");
    } catch (e) {
      setToast(errorMessage(e));
    }
  };

  const tocar = (item: StreamItem, alternatives: StreamItem[], idioma?: string) => {
    if (!m) return;
    // O player abre por cima e cobre a abertura; ela sai logo depois, por baixo dele.
    window.setTimeout(() => setAbrindo(false), 900);
    startPlayback({
      type,
      id,
      videoId,
      name: titulo || m.name, // em português, como na ficha
      episodeLabel: currentVideo ? episodeLabel(currentVideo) : undefined,
      poster: m.poster,
      posterShape: m.posterShape,
      item,
      alternatives,
      next: isSeries && !AO_VIVO.has(type) ? episodioSeguinte(videos, videoId) : undefined,
      resumeAt: pontoDeRetomada(lib, videoId),
      fundo: d?.backdrop || imagemPara(m.background, "tela"),
      logo: d?.logo || m.logo || undefined,
      idioma,
      linguaOriginal: d?.originalLanguage || undefined,
    });
  };

  // Assistir: filme toca a melhor fonte; série continua de onde parou (ou do primeiro episódio).
  const partida = useMemo(() => {
    if (!isSeries) return null;
    const st = lib?.state;
    const retomar = st?.videoId ? videos.find((v) => v.id === st.videoId) : undefined;
    if (retomar) {
      const fracao = st && st.duration > 0 ? Math.min(1, st.timeOffset / st.duration) : 0;
      return { v: retomar, comecado: fracao > 0.01, fracao, faltam: st && st.duration > 0 ? Math.max(0, Math.round((st.duration - st.timeOffset) / 60000)) : 0 };
    }
    const primeiro = videos.find((v) => (v.season ?? 0) !== 0) ?? videos[0];
    return primeiro ? { v: primeiro, comecado: false, fracao: 0, faltam: 0 } : null;
  }, [isSeries, lib, videos]);

  // Série: as fontes do episódio que Assistir vai tocar já são pedidas com a ficha aberta.
  useEffect(() => { if (partida) aquecer(type, id, { video: partida.v.id }); }, [partida?.v.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const andamentoFilme = useMemo(() => {
    const st = lib?.state;
    if (isSeries || !st || !st.duration || st.timeOffset <= 0) return null;
    const fracao = Math.min(1, st.timeOffset / st.duration);
    if (fracao > 0.95) return null;
    return { fracao, faltam: Math.max(0, Math.round((st.duration - st.timeOffset) / 60000)) };
  }, [isSeries, lib]);

  const assistir = () => {
    // OK antes de a ficha chegar (a TV já mostra o botão): toca assim que ela chegar.
    if (!m) { setAbrindo(true); replaceRoute(rotaFicha(type, id, { video: videoParam || undefined, play: true })); return; }
    if (isSeries) {
      if (partida) escolherEpisodio(partida.v, true);
      return;
    }
    setTocarAo(videoId);
    setAbrindo(true);
  };

  const compartilhar = () => {
    if (!m) return;
    const texto = `${m.name} no Vision`;
    const url = window.location.href;
    if (navigator.share) { void navigator.share({ title: texto, text: texto, url }).catch(() => undefined); return; }
    void copyText(url).then((ok) => ok && setToast("Link copiado"));
  };

  const fundo = d?.backdrop || imagemPara(m?.background, "tela") || null;
  const capa = d?.poster || m?.poster || null;
  const titulo = d?.title || m?.name || "";
  const logo = d?.logo || m?.logo;
  const sinopse = d?.overview || m?.description;
  const generos = d?.genres?.length ? d.genres : m?.genres;
  /** Os do YouTube que a ficha trouxe, o do TMDB (em português) primeiro. O servidor pode achar mais (trailer/trailer.ts). */
  const trailers = Array.from(new Set([d?.trailer, ...(m?.trailers ?? []).map((t) => t.source)].filter((v): v is string => !!v)));

  const [vendoTrailer, setVendoTrailer] = useState(false);
  const doTablet = useTrailerNoTablet({ type, id, titulo, trailers, pronta: !carregandoFicha && !!m, ocupada: abrindo || vendoTrailer });

  // Os nomes e as sinopses dos episódios em português (TMDB), por temporada.
  const temporadaTmdb = useLoad(async () => {
    if (!d || !isSeries || !activeSeason) return null;
    return get<{ episodes: TmdbEpisode[] }>(`/api/details/series/${enc(id)}/season/${activeSeason}`).catch(() => null);
  }, [d?.tmdbId, isSeries, activeSeason, id]);
  const epPt = useMemo(() => new Map((temporadaTmdb.data?.episodes ?? []).map((e) => [e.episode, e])), [temporadaTmdb.data]);
  const assistiuFilme = !!lib && lib.state.timesWatched > 0;
  const episodiosDaTemporada = videos.filter((v) => (v.season ?? 0) === activeSeason);
  const trilha = useRef<HTMLDivElement>(null);

  const fontes = m && videoId ? (
    <Streams
      type={type}
      id={id}
      videoId={videoId}
      title={currentVideo ? episodeLabel(currentVideo) : m.name}
      year={type === "movie" ? Number(String(m.releaseInfo ?? "").match(/\b(19|20)\d{2}\b/)?.[0]) || undefined : undefined}
      tocarAgora={tocarAo === videoId}
      aoTocarAgora={() => setTocarAo(null)}
      naoAbriu={() => setAbrindo(false)}
      semFonteDireta={() => {
        setToast("Nenhuma fonte toca direto no navegador: escolha uma abaixo.");
        fontesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }}
      onPlay={tocar}
      onToast={setToast}
      onArchive={currentUser()?.superAdmin ? guardarNoTelegram : undefined}
      aoCarregar={(r) => setImagem(melhorImagem(r))}
    />
  ) : null;

  let corpo;
  if (FichaTv) {
    const previa = carregandoFicha ? previaGuardada(type, id) : null;
    // A vitrine de onde a pessoa veio já tinha a ficha em português: a página nasce com ela.
    const dp = d ?? previa?.details;
    const nTemporadas = seasons.filter((s) => s !== 0).length || (carregandoFicha ? dp?.seasons ?? 0 : 0);
    corpo = (
      <FichaTv
        type={type} id={id} titulo={titulo || dp?.title || previa?.name || ""} logo={logo || dp?.logo || previa?.logo} fundo={fundo || dp?.backdrop || previa?.background} cenas={dp?.scenes} capa={capa || dp?.poster || previa?.poster}
        carregando={carregandoFicha} erro={!carregandoFicha && !jaVeio ? meta.error || "Não conseguimos carregar este título agora. Tente de novo em instantes." : undefined} tentar={meta.reload}
        sinopse={sinopse || dp?.overview} generos={generos ?? (dp?.genres?.length ? dp.genres : previa?.genres) ?? []} ano={m?.releaseInfo || previa?.releaseInfo || (dp?.year ? String(dp.year) : "")}
        nota={Number(m?.imdbRating) > 0 ? m?.imdbRating : Number(previa?.imdbRating) > 0 ? previa?.imdbRating : dp?.rating ? dp.rating.toFixed(1) : undefined} idade={dp?.certification}
        tempo={(isSeries || (carregandoFicha && type === "series")) && nTemporadas ? `${nTemporadas} temporada${nTemporadas > 1 ? "s" : ""}` : dp?.runtime ? duracao(dp.runtime) : m?.runtime}
        selos={[imagem && imagem.res >= 2160 ? "4K" : "", imagem?.hdr ?? ""].filter(Boolean)}
        direcao={(dp?.signature?.length ? dp.signature : m?.director ?? []).slice(0, 2).join(", ") || undefined}
        serie={isSeries || (carregandoFicha && type === "series")} temporadas={seasons.map((n) => ({ n, nome: n === 0 ? "Especiais" : `Temporada ${n}` }))} temporada={activeSeason} aoTemporada={setSeason}
        episodios={episodiosDaTemporada.map((v) => {
          const pt = v.episode !== undefined ? epPt.get(v.episode) : undefined;
          const st = lib?.state;
          return {
            id: v.id, numero: v.episode, nome: pt?.name || v.title || v.name || `Episódio ${v.episode ?? ""}`, sinopse: pt?.overview || v.overview, imagem: v.thumbnail || pt?.still,
            data: v.released ? new Date(v.released).toLocaleDateString("pt-BR") : undefined, duracao: pt?.runtime ? `${pt.runtime} min` : undefined,
            assistido: watched.has(v.id), daVez: partida?.v.id === v.id, fracao: st && st.videoId === v.id && st.duration > 0 ? Math.min(1, st.timeOffset / st.duration) : 0,
          };
        })}
        aoEpisodio={(ep) => { const v = videos.find((x) => x.id === ep); if (v) escolherEpisodio(v, true); }} aoMarcarEpisodio={(ep, visto) => void markWatched([ep], visto)}
        rotulo={isSeries ? (partida ? `${partida.comecado ? "Continuar" : "Assistir"} ${partida.v.season ? `T${partida.v.season} E${partida.v.episode ?? ""}` : ""}`.trim() : "Assistir") : andamentoFilme ? "Continuar" : "Assistir"}
        fracao={partida?.fracao || andamentoFilme?.fracao || 0} faltam={(partida?.comecado ? partida.faltam : andamentoFilme?.faltam) ?? 0}
        podeAssistir={carregandoFicha || (!!m && (!isSeries || !!partida))} assistir={assistir}
        naLista={inLibrary} alternarLista={() => void toggleLibrary()} visto={assistiuFilme} alternarVisto={isSeries ? undefined : () => void markWatched([], !assistiuFilme)}
        trailers={trailers} abrindo={abrindo} elenco={d?.cast?.length ? d.cast.map((c) => ({ nome: c.name, papel: c.role, foto: c.photo })) : (m?.cast ?? []).map((nome) => ({ nome }))}
        fontes={fontes}
      />
    );
  } else if (carregandoFicha) {
    corpo = <FichaCarregando previa={previaGuardada(type, id)} type={type} aoFechar={fechar} />;
  } else if (!m || !jaVeio) {
    corpo = (
      <div className="vs-ficha-erro">
        <button className="vod-btn-fechar" onClick={fechar} aria-label="Fechar">×</button>
        <h2>Não deu para abrir este título</h2>
        <p>{veFontes() ? (meta.error ?? "Nenhum add-on respondeu com os dados dele.") : (meta.error && /internet|conex|servidor|wi-fi/i.test(meta.error) ? meta.error : "Não conseguimos carregar este título agora. Tente de novo em instantes.")}</p>
        <button className="vod-btn-assistir" onClick={meta.reload}>Tentar de novo</button>
      </div>
    );
  } else {
    corpo = (
      <>
        <div className={`vod-ficha-hero${fundo ? " com-fundo" : ""}`}>
          {fundo ? (
            <div className="vod-ficha-banner">
              {capa && <img className="vod-ficha-banner-reserva" src={capa} alt="" referrerPolicy="no-referrer" />}
              <img key={fundo} className="vod-ficha-banner-img" src={fundo} alt="" decoding="async" fetchPriority="high" referrerPolicy="no-referrer"
                ref={(el) => { if (el?.complete && el.naturalWidth) el.classList.add("carregou", "ja"); }}
                onLoad={(e) => e.currentTarget.classList.add("carregou")} />
              {doTablet.video}
            </div>
          ) : capa ? (
            <img className="vod-ficha-hero-fundo borrado" src={capa} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <div className="vod-ficha-hero-veu" />
          <button className="vod-btn-fechar" onClick={fechar} aria-label="Fechar">×</button>
          {fundo && doTablet.botao}

          <div className="vod-ficha-hero-corpo">
            <div className="vod-ficha-hero-capa">
              {capa ? <img src={capa} alt="" decoding="async" referrerPolicy="no-referrer" /> : <span className="vod-poster-letra-grande">{titulo.charAt(0)}</span>}
            </div>
            <div className="vod-ficha-hero-detalhes">
              <span className="vod-ficha-tag-tipo">{TIPO[type] ?? type.toUpperCase()}</span>
              <LogoTitulo src={logo} alt={titulo} envolver={(img) => <h2 className="vod-ficha-titulo vs-ficha-logo">{img}</h2>}
                senao={<h2 className="vod-ficha-titulo">{titulo}</h2>} />
              {d?.originalTitle && d.originalTitle !== titulo && <p className="vs-ficha-original">{d.originalTitle}</p>}

              <div className="vod-ficha-selos">
                {d?.certification && <Classificacao valor={d.certification} />}
                {m.imdbRating && Number(m.imdbRating) > 0 ? <span className="vod-selo-nota">★ {m.imdbRating}</span>
                  : d?.rating ? <span className="vod-selo-nota" title={`${d.votes ?? 0} votos no TMDB`}>★ {d.rating.toFixed(1)}</span> : null}
                {(m.releaseInfo || d?.year) && <span className="vod-selo">{m.releaseInfo || d?.year}</span>}
                {(m.runtime || d?.runtime) && <span className="vod-selo">{d?.runtime ? duracao(d.runtime) : m.runtime}</span>}
                {isSeries && seasons.filter((s) => s !== 0).length > 0 && (
                  <span className="vod-selo">{seasons.filter((s) => s !== 0).length} temporada{seasons.filter((s) => s !== 0).length > 1 ? "s" : ""}</span>
                )}
                {imagem && imagem.res >= 2160 && <span className="vod-selo vs-selo-imagem">4K</span>}
                {imagem?.hdr && <span className="vod-selo vs-selo-imagem">{imagem.hdr}</span>}
              </div>
              {generos && generos.length > 0 && <p className="vod-ficha-generos-linha">{generos.join("  ·  ")}</p>}

              <div className="vod-ficha-botoes">
                <button className="vod-btn-assistir" onClick={assistir} disabled={isSeries && !partida}>
                  ▶ {isSeries
                    ? partida ? `${partida.comecado ? "Continuar" : "Assistir"} ${partida.v.season ? `T${partida.v.season} E${partida.v.episode ?? ""}` : ""}`.trim() : "Assistir"
                    : andamentoFilme ? "Continuar" : "Assistir"}
                  {(partida?.comecado && partida.faltam > 0) && <small className="vod-btn-assistir-resto">· faltam {partida.faltam} min</small>}
                  {andamentoFilme && andamentoFilme.faltam > 0 && <small className="vod-btn-assistir-resto">· faltam {andamentoFilme.faltam} min</small>}
                  {(partida?.comecado || andamentoFilme) && (
                    <span className="vod-btn-assistir-barra" aria-hidden="true"><i style={{ width: `${Math.round((partida?.fracao || andamentoFilme?.fracao || 0) * 100)}%` }} /></span>
                  )}
                </button>
                <div className="vod-ficha-icones">
                  <button type="button" className={`vod-acao-icone${inLibrary ? " ativo" : ""}`} onClick={toggleLibrary} aria-pressed={inLibrary}
                    title={inLibrary ? "Tirar da Minha lista" : "Pôr na Minha lista"}>
                    <span className="vod-acao-icone-bola">
                      {inLibrary
                        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
                        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>}
                    </span>
                    <span className="vod-acao-icone-rotulo">Minha lista</span>
                  </button>
                  {!isSeries && (
                    <button type="button" className={`vod-acao-icone${assistiuFilme ? " ativo" : ""}`} onClick={() => markWatched([], !assistiuFilme)} aria-pressed={assistiuFilme}
                      title={assistiuFilme ? "Marcar como não assistido" : "Marcar como assistido"}>
                      <span className="vod-acao-icone-bola">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
                        </svg>
                      </span>
                      <span className="vod-acao-icone-rotulo">{assistiuFilme ? "Assistido" : "Já vi"}</span>
                    </button>
                  )}
                  {(trailers.length > 0 || doTablet.tem) && (
                    <button type="button" className="vod-acao-icone" onClick={() => setVendoTrailer(true)} title="Trailer">
                      <span className="vod-acao-icone-bola">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3" /><path d="m10 9 5 3-5 3z" /></svg>
                      </span>
                      <span className="vod-acao-icone-rotulo">Trailer</span>
                    </button>
                  )}
                  <button type="button" className="vod-acao-icone" onClick={compartilhar} title="Compartilhar">
                    <span className="vod-acao-icone-bola">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7Z" /></svg>
                    </span>
                    <span className="vod-acao-icone-rotulo">Compartilhar</span>
                  </button>
                </div>
              </div>

              {d?.tagline && <p className="vs-ficha-frase">“{d.tagline}”</p>}
              {(d?.signature?.length || m.director?.length) ? (
                <p className="vs-ficha-direcao">
                  <span>{isSeries ? "Criação" : "Direção"}</span>
                  {(d?.signature?.length ? d.signature : m.director ?? []).slice(0, 2).map((n, i) => (
                    <button key={n} type="button" onClick={() => navigate(withQuery("/search", { q: buscaDaPessoa(n) }))} title={buscaDaPessoa(n)}>{i > 0 ? ", " : ""}{n}</button>
                  ))}
                </p>
              ) : null}
              {sinopse && (
                <div className={`vs-ficha-sinopse-caixa${sinopseAberta ? " aberta" : ""}`}>
                  <p className="vod-ficha-sinopse">{sinopse}</p>
                  {sinopse.length > 180 && (
                    <button type="button" className="vs-ler-mais" onClick={() => setSinopseAberta((v) => !v)} aria-expanded={sinopseAberta}>
                      {sinopseAberta ? "Ler menos" : "Ler mais"}
                    </button>
                  )}
                </div>
              )}
              <dl className="vod-ficha-creditos">
                {d?.signature?.length ? (<><dt>{isSeries ? "Criação" : "Direção"}</dt><dd>{d.signature.join(", ")}</dd></>)
                  : m.director && m.director.length > 0 ? (<><dt>Direção</dt><dd>{m.director.join(", ")}</dd></>) : null}
                {d?.writers && d.writers.length > 0 && (<><dt>Roteiro</dt><dd>{d.writers.slice(0, 4).join(", ")}</dd></>)}
                {d?.studio && (<><dt>{isSeries ? "Canal" : "Estúdio"}</dt><dd>{d.studio}</dd></>)}
                {meta.data?.addon && (<><dt>Dados de</dt><dd>{meta.data.addon.name}{d ? " e TMDB" : ""}</dd></>)}
              </dl>
              {d?.providers && d.providers.length > 0 && (
                <div className="vs-onde-assistir">
                  <span>Também em</span>
                  {d.providers.slice(0, 6).map((p) => (
                    <a key={p.name + p.kind} href={d.providersLink || "#"} target="_blank" rel="noreferrer" title={`${p.name}${p.kind === "rent" ? " (aluguel)" : p.kind === "buy" ? " (compra)" : ""}`}>
                      {p.logo ? <img src={p.logo} alt={p.name} referrerPolicy="no-referrer" /> : p.name}
                    </a>
                  ))}
                </div>
              )}
            </div>
            {pagina && d && <FichaInfo d={d} serie={isSeries} faltam={andamentoFilme?.faltam} temporadas={seasons.filter((s) => s !== 0).length || undefined} />}
          </div>
        </div>

        <div className="vod-ficha-corpo">
          {pagina && d?.companies && d.companies.length > 0 && <Estudios lista={d.companies} />}
          {isSeries && (
            <div className="vod-episodios-bloco">
              <div className="vod-episodios-cabecalho">
                <div>
                  <h3>Episódios</h3>
                  <small>{episodiosDaTemporada.length} episódio{episodiosDaTemporada.length === 1 ? "" : "s"}</small>
                </div>
                <div className="vod-episodios-acoes-topo">
                  <div className="vod-episodios-setas">
                    <button type="button" className="vod-seta-btn" onClick={() => trilha.current?.scrollBy({ left: -580, behavior: "smooth" })} aria-label="Episódios anteriores">‹</button>
                    <button type="button" className="vod-seta-btn" onClick={() => trilha.current?.scrollBy({ left: 580, behavior: "smooth" })} aria-label="Próximos episódios">›</button>
                  </div>
                </div>
              </div>
              {seasons.length > 1 && (
                <div className="vod-pilulas-grupo" role="tablist">
                  {seasons.map((s) => (
                    <button key={s} type="button" role="tab" aria-selected={s === activeSeason} className={`vod-pilula${s === activeSeason ? " ativa" : ""}`} onClick={() => setSeason(s)}>
                      {s === 0 ? "Especiais" : `Temporada ${s}`} ({videos.filter((v) => (v.season ?? 0) === s).length})
                    </button>
                  ))}
                </div>
              )}
              {/* A roda do mouse rola a ficha, mesmo em cima dos episódios (de lado: as setas, o trackpad ou Shift). */}
              <div className="vod-episodios-trilha" ref={trilha}>
                {episodiosDaTemporada.map((v) => {
                  const pt = v.episode !== undefined ? epPt.get(v.episode) : undefined;
                  const assistido = watched.has(v.id);
                  const destaque = partida?.v.id === v.id;
                  const escolhido = v.id === videoId;
                  const st = lib?.state;
                  const fracao = st && st.videoId === v.id && st.duration > 0 ? Math.min(1, st.timeOffset / st.duration) : 0;
                  return (
                    <button key={v.id} type="button" className={`vod-ep-card${destaque ? " destaque" : ""}${escolhido ? " no-player" : ""}`} onClick={() => escolherEpisodio(v, true)}>
                      <div className="vod-ep-thumb">
                        {v.thumbnail || pt?.still ? <img src={v.thumbnail || pt?.still} alt="" loading="lazy" referrerPolicy="no-referrer" />
                          : <>{fundo && <img className="vod-ep-thumb-reserva" src={fundo} alt="" loading="lazy" referrerPolicy="no-referrer" />}<span className="vod-ep-numero-grande">{v.episode ?? "•"}</span></>}
                        {destaque && <span className="vod-ep-badge continuar">{partida?.comecado ? "▶ Continuar" : "▶ Comece aqui"}</span>}
                        {assistido && <span className="vod-ep-badge assistido">✓ Assistido</span>}
                        <span role="button" tabIndex={0} className={`vod-ep-marcar${assistido ? " ativo" : ""}`}
                          title={assistido ? "Desmarcar como assistido" : "Marcar como assistido"} aria-pressed={assistido}
                          onClick={(ev) => { ev.stopPropagation(); void markWatched([v.id], !assistido); }}
                          onKeyDown={(ev) => { if (ev.key !== "Enter" && ev.key !== " ") return; ev.preventDefault(); ev.stopPropagation(); void markWatched([v.id], !assistido); }}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                        </span>
                        {fracao > 0 && !assistido && <div className="vod-ep-progresso-trilho"><div className="vod-ep-progresso-barra" style={{ width: `${Math.round(fracao * 100)}%` }} /></div>}
                        <div className="vod-ep-play-overlay" aria-hidden="true">
                          <div className="vod-ep-play-circulo">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z" /></svg>
                          </div>
                        </div>
                      </div>
                      <div className="vod-ep-info">
                        <h4 className="vod-ep-titulo">{v.episode !== undefined ? `${v.episode}. ` : ""}{pt?.name || v.title || v.name || `Episódio ${v.episode ?? ""}`}</h4>
                        <span className="vod-ep-meta">{[v.released ? new Date(v.released).toLocaleDateString("pt-BR") : "", pt?.runtime ? `${pt.runtime} min` : ""].filter(Boolean).join(" · ")}</span>
                        {(pt?.overview || v.overview) && <p className="vod-ep-sinopse">{pt?.overview || v.overview}</p>}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div ref={fontesRef}>
            {videoId ? (
              fontes
            ) : (
              isSeries && <p className="vs-fontes-dica">Escolha um episódio para ver as fontes.</p>
            )}
          </div>

          {d?.cast && d.cast.length > 0 ? (
            <div className="vod-ficha-elenco">
              <h3>Elenco</h3>
              <ul>
                {d.cast.slice(0, 18).map((p) => (
                  <li key={p.id}>
                    <button onClick={() => navigate(withQuery("/search", { q: buscaDaPessoa(p.name) }))} title={buscaDaPessoa(p.name)}>
                      {p.photo ? <img className="vs-elenco-foto" src={p.photo} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="vod-ficha-sem-foto">{p.name.charAt(0)}</span>}
                      <strong>{p.name}</strong>
                      {p.role && <small className="vs-elenco-papel">{p.role}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : m.cast && m.cast.length > 0 && (
            <div className="vod-ficha-elenco">
              <h3>Elenco</h3>
              <ul>
                {m.cast.slice(0, 18).map((nome) => (
                  <li key={nome}>
                    <button onClick={() => navigate(withQuery("/search", { q: buscaDaPessoa(nome) }))} title={buscaDaPessoa(nome)}>
                      <span className="vod-ficha-sem-foto">{nome.charAt(0)}</span>
                      <strong>{nome}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!AO_VIVO.has(type) && <Comentarios type={type} id={id} titulo={titulo} />}
          {!AO_VIVO.has(type) && <MaisDoGenero type={type} id={id} />}
        </div>
      </>
    );
  }

  // Assistir direto do Início: a abertura já mostra o título com o que o cartão sabia dele.
  const daAbertura = abrindo ? m ?? previaGuardada(type, id) : null;
  const fichaDaAbertura = d ?? (m ? undefined : previaGuardada(type, id)?.details);
  const abertura = daAbertura && {
    fundo: fichaDaAbertura?.backdrop || imagemPara(daAbertura.background, "tela") || fichaDaAbertura?.poster || daAbertura.poster,
    logo: fichaDaAbertura?.logo || daAbertura.logo,
    nome: fichaDaAbertura?.title || daAbertura.name,
  };

  return (
    <>
      {createPortal(
        <div className={`vod-modal-backdrop${FichaTv ? " na-tv" : pagina ? " ficha-pagina" : ""}`} onMouseDown={FichaTv ? undefined : fechar}>
          <section ref={janela} className="vod-modal-janela" role="dialog" aria-modal="true" aria-label={titulo || "Ficha"}
            onMouseDown={(e) => e.stopPropagation()} onTouchStart={aoTocar} onTouchMove={aoArrastar} onTouchEnd={aoSoltar} onTouchCancel={aoSoltar}>
            {!FichaTv && <div className="vod-modal-alca" aria-hidden="true"><i /></div>}
            {/* Celular: o "×" do topo some ao rolar a ficha; este voltar fica sempre à mão. */}
            {!FichaTv && (
              <div className="vs-ficha-voltar-faixa">
                <button type="button" className="vs-ficha-voltar" onClick={fechar} aria-label="Voltar">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
                </button>
              </div>
            )}
            {corpo}
          </section>
        </div>,
        document.body,
      )}
      {abrindo && createPortal(
        <AbrindoVideo
          fundo={abertura?.fundo} logo={abertura?.logo} nome={abertura?.nome}
          aoCancelar={() => { setAbrindo(false); setTocarAo(null); }}
        />,
        document.body,
      )}
      {vendoTrailer && <JanelaDoTrailer type={type} id={id} titulo={titulo} trailers={trailers} aoFechar={() => setVendoTrailer(false)} />}
      <Toast message={toast} onDone={() => setToast(null)} />
    </>
  );
}

/** A abertura do vídeo enquanto a melhor fonte é escolhida (a mesma tela do player). */
function AbrindoVideo({ fundo, logo, nome, aoCancelar }: { fundo?: string; logo?: string; nome?: string; aoCancelar: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); aoCancelar(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [aoCancelar]);
  return (
    <div className="abrindo-video" role="status" aria-live="polite" aria-label="Abrindo o vídeo">
      <div className="pv-abertura">
        {fundo && <img className="pv-abertura-fundo" src={fundo} alt="" referrerPolicy="no-referrer" decoding="async" />}
        <div className="pv-abertura-veu" />
        <div className="pv-abertura-miolo">
          <LogoTitulo className="pv-abertura-logo" src={logo} alt={nome ?? ""} senao={nome ? <strong className="pv-abertura-nome">{nome}</strong> : null} />
          <span className="pv-abertura-linha"><i /></span>
        </div>
      </div>
      <button type="button" className="abrindo-video-fechar" onClick={aoCancelar} aria-label="Cancelar">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}

/** The next best playable streams after `chosen`, for automatic fallback. */
/** O idioma do áudio de uma fonte ("pt-BR", "original", "es"…). */
export function idiomaDaFonte(s: StreamItem): string {
  if (s.lang) return s.lang;
  return s.audio === "dublado" ? "pt-BR" : s.audio ? "original" : "";
}

/** A cópia do título guardada no canal do Telegram (começa na hora, em qualquer idioma que tenha). */
export const doArquivo = (s: StreamItem) => s.addon?.key === "vision-telegram";

/** A fonte toca neste idioma: o dela, ou uma das faixas de uma multiáudio (🇬🇧 / 🇪🇸 / 🇫🇷). */
export function fonteTemIdioma(s: StreamItem, l: string): boolean {
  return idiomaDaFonte(s) === l || (l !== "original" && l !== "pt-BR" && !!s.langs?.includes(l));
}

/** A melhor fonte de cada idioma de áudio, na ordem do servidor (português, original, outros). */
export function idiomasDasFontes(r: StreamsResponse | null | undefined): { lang: string; item: StreamItem }[] {
  if (!r) return [];
  const lista = r.languages?.list;
  if (lista?.length) {
    const todos = lista.map((l) => ({ lang: l.lang, item: r.streams[l.index] })).filter((l) => !!l.item);
    // "Português" duas vezes (dublado e de Portugal) confunde: fica o dublado.
    return todos.some((l) => l.lang === "pt-BR") ? todos.filter((l) => l.lang !== "pt") : todos;
  }
  const out: { lang: string; item: StreamItem }[] = [];
  if (r.audio && r.audio.dublado >= 0 && r.streams[r.audio.dublado]) out.push({ lang: "pt-BR", item: r.streams[r.audio.dublado] });
  if (r.audio && r.audio.legendado >= 0 && r.streams[r.audio.legendado]) out.push({ lang: "original", item: r.streams[r.audio.legendado] });
  return out;
}

/** A melhor imagem entre as fontes que tocam: a maior resolução e o HDR (Dolby Vision antes). */
function melhorImagem(r: StreamsResponse): { res: number; hdr: string } {
  let res = 0;
  let hdr = "";
  for (const s of r.streams) {
    if (s.playable === false) continue;
    res = Math.max(res, s.info?.resolution ?? 0);
    const h = (s.info?.hdr ?? []).join(" ").toLowerCase();
    if (/dv|dolby/.test(h)) hdr = "Dolby Vision";
    else if (!hdr && /hdr/.test(h)) hdr = "HDR";
  }
  return { res, hdr };
}

export function alternativesFor(r: StreamsResponse, chosen: StreamItem, idioma?: string): StreamItem[] {
  const ranked = (r.alternatives ?? []).map((i) => r.streams[i]).filter(Boolean);
  let rest = r.recommended ? [r.recommended, ...ranked] : ranked;
  if (chosen.audio) {
    // O idioma escolhido (dublado, legendado, espanhol…) vem antes: uma fonte que
    // falha não pode trocar o áudio do filme no meio. As feitas para o idioma
    // antes das multiáudio, que só o trazem entre outros.
    const l = idioma || idiomaDaFonte(chosen);
    const peso = (s: StreamItem) => (idiomaDaFonte(s) === l ? 0 : 1);
    const mesma = r.streams
      .filter((s) => s.playable && fonteTemIdioma(s, l))
      .sort((a, b) => peso(a) - peso(b) || (b.score ?? 0) - (a.score ?? 0));
    rest = [...rest, ...mesma].filter((s, i, a) => a.indexOf(s) === i);
    rest = [...rest.filter((s) => fonteTemIdioma(s, l)), ...rest.filter((s) => !fonteTemIdioma(s, l))];
  }
  return rest.filter((s) => s !== chosen && !(s.playback.url === chosen.playback.url && s.addon.key === chosen.addon.key)).slice(0, 8);
}

/** Qualidade como o espectador fala. */
function qualidade(i: StreamItem["info"]): string {
  const r = i.resolution ?? 0;
  if (r >= 2160) return "4K";
  if (r >= 1080) return "Full HD";
  if (r >= 720) return "HD";
  if (r > 0) return "SD";
  return i.quality ?? "";
}

function Streams({
  type,
  id,
  videoId,
  title,
  year,
  tocarAgora,
  aoTocarAgora,
  naoAbriu,
  semFonteDireta,
  onPlay,
  onToast,
  onArchive,
  aoCarregar,
}: {
  type: string;
  /** O título (a série, não o episódio): o idioma avulso escolhido nele volta. */
  id: string;
  videoId: string;
  title: string;
  /** Ano do filme: o servidor rebaixa arquivos de outro ano (a continuação num pacote, por exemplo). */
  year?: number;
  /** Assim que as fontes chegarem, toca a recomendada (Assistir, episódio, ?play=1). */
  tocarAgora: boolean;
  aoTocarAgora: () => void;
  /** O play pedido não aconteceu (nenhuma fonte toca, erro): a abertura sai. */
  naoAbriu: () => void;
  semFonteDireta: () => void;
  onPlay: (s: StreamItem, alternatives: StreamItem[], idioma?: string) => void;
  onToast: (m: string) => void;
  /** Super admin: guarda esta fonte no canal do Telegram. */
  onArchive?: (s: StreamItem) => void;
  /** As fontes chegaram (a ficha mostra os selos 4K / HDR). */
  aoCarregar?: (r: StreamsResponse) => void;
}) {
  const [sort, setSort] = useState("");
  const [quality, setQuality] = useState("");
  const [hideP2P, setHideP2P] = useState<string>("");
  const [showAll, setShowAll] = useState(false);
  const [idioma, setIdioma] = useState<string | null>(() => idiomaDoTitulo(id));
  const streams = useLoad(
    // As fontes que já vinham sendo pedidas (prévia, abertura da ficha) são aproveitadas: com o ano
    // do filme ou, se a ficha abriu antes de saber o ano, sem ele.
    () => (!sort && !quality && !hideP2P && !AO_VIVO.has(type)
      ? aquecido<StreamsResponse>(urlDasFontes(type, videoId, year)) ?? (year ? aquecido<StreamsResponse>(urlDasFontes(type, videoId)) : null)
      : null) ?? get<StreamsResponse>(withQuery(`/api/streams/${enc(type)}/${enc(videoId)}`, {
      sort, quality, hideP2P, year,
      // Só as melhores (mais a recomendada e as reservas): um filme popular tem
      // 1.800+ torrents, ~5 MB que o celular baixava só para mostrar a lista.
      limit: 80,
      // Canal ao vivo: o servidor junta o mesmo canal achado nos outros add-ons (troca automática).
      ...(AO_VIVO.has(type) ? { name: title.slice(0, 120), section: "tv" } : {}),
    })),
    [type, videoId, sort, quality, hideP2P, year],
  );
  const data = streams.data;
  const avisarCarregou = useRef(aoCarregar);
  avisarCarregou.current = aoCarregar;
  useEffect(() => { if (data) avisarCarregou.current?.(data); }, [data]);
  // A ficha está aberta: o vídeo recomendado já começa a carregar por trás.
  useEffect(() => { if (!AO_VIVO.has(type)) aquecerVideo(data?.recommended); }, [data, type]);
  // A mesma da lista (e não a cópia que vem à parte): assim dá para marcar qual é a recomendada.
  const rec = (data && data.recommendedIndex !== undefined ? data.streams[data.recommendedIndex] : null) ?? data?.recommended ?? null;
  const play = (s: StreamItem, l?: string | null) => data && onPlay(s, alternativesFor(data, s, l ?? undefined), l ?? undefined);
  // Só o super admin vê de onde vem o vídeo; o cliente vê só o filme.
  const fontes = !!data?.sources;
  // Os idiomas do áudio: português (dublado), original (legendado) e os outros
  // que as fontes trazem (espanhol, inglês…), cada um com a sua melhor fonte.
  const idiomas = useMemo(() => idiomasDasFontes(data), [data]);
  const temDuas = idiomas.length > 1;
  const escolhida = (idioma ? idiomas.find((l) => l.lang === idioma)?.item : null) ?? rec;
  const versaoAtual = escolhida?.audio ?? null;
  // O idioma de agora: o escolhido; sem escolha, o que o servidor pediu pelas
  // preferências (uma multiáudio recomendada serve a vários), ou o da recomendada.
  const preferido = data?.languages?.preferred;
  // O avulso guardado pode ser só uma faixa de dentro do arquivo: o player acha.
  const idiomaAtual = idioma && (idiomas.some((l) => l.lang === idioma) || !valeParaTodos(idioma)) ? idioma
    : preferido && rec && fonteTemIdioma(rec, preferido) ? preferido
    : escolhida ? idiomaDaFonte(escolhida) : null;
  const escolherIdioma = (l: string) => {
    setIdioma(l);
    lembrarIdioma(id, l);
    // Guarda a preferência (dublado ou original): da próxima vez o servidor já escolhe neste idioma.
    if (!valeParaTodos(l)) return;
    esquecerAquecidos();
    void patch("/api/settings", { audioLanguage: l }).catch(() => undefined);
  };
  // Cliente: as outras opções são só qualidades/versões diferentes, sem repetir.
  const opcoes = useMemo(() => {
    if (!data) return [];
    const vistos = new Set<string>();
    return data.streams.filter((s) => {
      const r = s.label ?? "";
      if (!s.playable || !r || vistos.has(r)) return false;
      vistos.add(r);
      return true;
    }).slice(0, 10);
  }, [data]);

  useEffect(() => {
    if (!tocarAgora || streams.loading || !data) return;
    aoTocarAgora();
    if (escolhida) play(escolhida, idiomaAtual);
    else {
      naoAbriu();
      if (data.streams.length > 0) setShowAll(true);
      semFonteDireta();
    }
  }, [tocarAgora, streams.loading, data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tocarAgora && streams.error) { aoTocarAgora(); naoAbriu(); }
  }, [tocarAgora, streams.error]); // eslint-disable-line react-hooks/exhaustive-deps

  const aoVivo = AO_VIVO.has(type);
  const semNada = !!data && (data.noAddon || data.streams.length === 0);
  const FontesTv = pecasDaTv.Fontes;
  if (FontesTv) {
    return (
      <FontesTv carregando={streams.loading} erro={streams.error} tentar={streams.reload} semNada={semNada} semTocar={!!data && !semNada && !rec}
        idiomas={temDuas && !aoVivo ? idiomas : []} idioma={idiomaAtual} aoIdioma={escolherIdioma} comNomes={fontes}
        opcoes={fontes ? (data?.streams ?? []).filter((s) => s.playable).slice(0, 24) : opcoes} escolhida={escolhida} aoTocar={play} />
    );
  }
  return (
    <section className="vs-fontes">
      <div className="vs-fontes-cabeca">
        <h3>{fontes ? "Fontes" : "Assistir"}</h3>
        <small>{title}</small>
      </div>
      {streams.loading && (
        <div className="vs-fontes-procurando">
          <span className="vs-fontes-girando" aria-hidden="true" />
          {tocarAgora ? "Preparando para começar…" : fontes ? "Procurando a melhor fonte nos add-ons…" : "Preparando o vídeo…"}
        </div>
      )}
      {streams.error && (
        <div className="vs-fontes-aviso erro">
          <span>{fontes ? `Não deu para buscar as fontes: ${streams.error}` : "Não conseguimos carregar este título agora. Confira sua internet e tente de novo."}</span>
          <button onClick={streams.reload}>Tentar de novo</button>
        </div>
      )}
      {data && (
        <>
          {temDuas && !aoVivo && (
            <div className={`vs-versoes${idiomas.length > 2 ? " varios" : ""}`} role="radiogroup" aria-label="Idioma do áudio">
              {idiomas.map((o) => {
                const r = rotuloDoIdioma(o.lang);
                return (
                  <button key={o.lang} type="button" role="radio" aria-checked={idiomaAtual === o.lang}
                    className={"vs-versao" + (idiomaAtual === o.lang ? " on" : "")} onClick={() => escolherIdioma(o.lang)}>
                    <span className="vs-versao-icone vs-versao-bandeira" aria-hidden="true"><Bandeira idioma={o.lang} /></span>
                    <span><b>{r.titulo}</b><small>{r.detalhe}</small></span>
                  </button>
                );
              })}
            </div>
          )}
          {escolhida && (
            <div className="vs-fonte-melhor">
              <button className="vod-btn-assistir" onClick={() => play(escolhida, idiomaAtual)}>▶ Assistir{temDuas && idiomaAtual ? (idiomaAtual === "pt-BR" ? " dublado" : idiomaAtual === "original" ? " legendado" : ` em ${nomeIdioma(idiomaAtual).toLowerCase()}`) : " agora"}</button>
              <div>
                <div className="vs-fonte-melhor-titulo">
                  <b>{fontes ? "Melhor fonte agora" : "Pronto para assistir"}</b>
                  {qualidade(escolhida.info) && <span className="vs-tag bom">{qualidade(escolhida.info)}</span>}
                  {idiomaAtual && <span className="vs-tag">{idiomaAtual === "pt-BR" ? "Dublado" : idiomaAtual === "original" ? "Legendado" : nomeIdioma(idiomaAtual)}</span>}
                  {fontes && escolhida.info.cached && <span className="vs-tag bom">⚡ cache</span>}
                  {fontes && escolhida.p2p && <span className="vs-tag alerta">P2P</span>}
                </div>
                <p>
                  {fontes
                    ? `Escolhida automaticamente entre ${data.addons.length} add-on(s) pela velocidade, quantidade e qualidade das fontes · via ${escolhida.addon.name}. Se ela falhar, o player troca sozinho para a próxima.`
                    : "Já escolhemos a melhor versão para a sua conexão. Se travar, o Vision troca sozinho, sem você precisar fazer nada."}
                </p>
                {!temDuas && versaoAtual && !aoVivo && (
                  <p className="vs-fontes-dica">{versaoAtual === "dublado" ? "Disponível só dublado por enquanto." : "Disponível só legendado por enquanto: a legenda em português liga sozinha."}</p>
                )}
              </div>
            </div>
          )}
          {semNada && (
            <div className="vs-fontes-aviso">
              <span>{fontes
                ? (data.noAddon ? "Nenhum add-on de streams disponível para este conteúdo." : "Nenhuma fonte encontrada agora. Tente de novo em instantes.")
                : "Este título ainda não está disponível para assistir. Tente de novo daqui a pouco."}</span>
              <button onClick={streams.reload}>Tentar de novo</button>
            </div>
          )}
          {!semNada && !rec && (
            <p className="vs-fontes-dica">{fontes ? "Nenhuma fonte toca direto no navegador; escolha abaixo (VLC, link externo…)." : "Este título não toca neste aparelho agora. Tente de novo daqui a pouco."}</p>
          )}
          {!fontes && opcoes.length > 1 && (
            <>
              <button className="vs-fontes-outras" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                {showAll ? "Ocultar outras opções" : "Outras opções de qualidade"}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                  style={showAll ? { transform: "rotate(180deg)" } : undefined}><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {showAll && (
                <div className="vs-opcoes">
                  {opcoes.map((o, i) => (
                    <button key={i} type="button" className={"vs-opcao" + (o === escolhida ? " on" : "")} onClick={() => play(o)}>
                      <span className="vs-opcao-play" aria-hidden="true">▶</span>
                      <span className="vs-opcao-nome">{o.label}</span>
                      {o === rec && <span className="vs-tag bom">recomendada</span>}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {fontes && data.streams.length > 0 && (
            <button className="vs-fontes-outras" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {showAll ? "Ocultar outras fontes" : `Escolher outra fonte (${data.count > data.streams.length ? `${data.streams.length} melhores de ${data.count}` : data.streams.length})`}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                style={showAll ? { transform: "rotate(180deg)" } : undefined}><path d="m6 9 6 6 6-6" /></svg>
            </button>
          )}
          {fontes && showAll && (
            <>
              <div className="vs-fontes-filtros">
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordem">
                  <option value="">Ordem: automática (recomendada)</option>
                  <option value="addon">Ranking dos add-ons</option>
                  <option value="quality">Qualidade</option>
                  <option value="seeders">Seeders</option>
                  <option value="size">Tamanho</option>
                </select>
                <select value={quality} onChange={(e) => setQuality(e.target.value)} aria-label="Qualidade">
                  <option value="">Todas as qualidades</option>
                  <option>4K</option>
                  <option>1080p</option>
                  <option>720p</option>
                  <option>480p</option>
                </select>
                <select value={hideP2P} onChange={(e) => setHideP2P(e.target.value)} aria-label="P2P">
                  <option value="">P2P: padrão</option>
                  <option value="true">Ocultar P2P</option>
                  <option value="false">Mostrar P2P</option>
                </select>
              </div>
              <div className="vs-fontes-addons">
                {data.addons.map((a) => (
                  <span key={a.addon.key} className={"vs-tag" + (a.best ? " bom" : a.error && !a.pending ? " ruim" : a.pending ? " alerta" : "")} title={a.error ?? `${a.durationMs} ms`}>
                    {a.best && "★ "}
                    {a.addon.name}: {a.skipped ? "fora do ar" : a.pending ? "lento, ainda respondendo" : a.error ? "erro" : `${a.count} · ${a.durationMs} ms`}
                  </span>
                ))}
              </div>
              <div className="vs-fontes-lista">
                {data.streams.map((s, i) => (
                  <StreamCard key={i} item={s} best={s === rec || i === data.recommendedIndex} onPlay={() => play(s)} onToast={onToast} onArchive={onArchive} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function StreamCard({ item, best, onPlay, onToast, onArchive }: { item: StreamItem; best?: boolean; onPlay: () => void; onToast: (m: string) => void; onArchive?: (s: StreamItem) => void }) {
  const { stream, playback: pb, info } = item;
  const lines = [stream.title ?? stream.description ?? ""].join("\n").split("\n").filter(Boolean);
  const playable = pb.kind === "http" || pb.kind === "hls" || (pb.kind === "torrent" && !!pb.url);
  return (
    <div className={"vs-fonte" + (best ? " melhor" : "")}>
      <div className="vs-fonte-nome">
        {best && <span className="vs-tag bom">recomendada</span>}
        <b>{(stream.name ?? item.addon.name).split("\n").join(" ")}</b>
        <small>{item.addon.name}</small>
      </div>
      <div className="vs-fonte-desc">
        {lines.slice(0, 3).map((l, i) => (
          <div key={i}>{l}</div>
        ))}
        <div className="vs-fonte-tags">
          {info.quality && <span className="vs-tag">{info.quality}</span>}
          {info.hdr?.map((h) => <span key={h} className="vs-tag">{h}</span>)}
          {info.codec && <span className="vs-tag">{info.codec}</span>}
          {info.size ? <span className="vs-tag">{formatBytes(info.size)}</span> : null}
          {info.seeders ? <span className="vs-tag">👤 {info.seeders}</span> : null}
          {info.cached && <span className="vs-tag bom">⚡ cache</span>}
          {info.languages?.map((l) => <span key={l} className="vs-tag">{l}</span>)}
          {item.p2p && <span className="vs-tag alerta">P2P</span>}
          <span className="vs-tag">{pb.kind}</span>
          {!pb.webReady && playable && <span className="vs-tag alerta" title="Pode precisar de transcodificação no navegador">talvez não toque no navegador</span>}
        </div>
        {pb.reason && <small className="vs-fonte-motivo">{pb.reason}</small>}
      </div>
      <div className="vs-fonte-acoes">
        {playable && <button className="vs-fonte-play" onClick={onPlay}>▶ Assistir</button>}
        {pb.kind === "youtube" && <button className="vs-fonte-play" onClick={onPlay}>▶ YouTube</button>}
        {(pb.kind === "external" || pb.kind === "youtube") && pb.externalUrl && (
          <a className="vs-fonte-botao" href={pb.externalUrl} target="_blank" rel="noreferrer">Abrir ↗</a>
        )}
        {pb.url && (
          <button className="vs-fonte-botao" onClick={async () => (await copyText(absoluteUrl(pb.url))) && onToast("Link copiado (VLC/mpv)")}>Copiar link</button>
        )}
        {onArchive && (pb.kind === "http" || pb.kind === "torrent") && !doArquivo(item) && (
          <button className="vs-fonte-botao" title="Envia esta fonte para o canal do Telegram; depois o título toca de lá" onClick={() => onArchive(item)}>Guardar no Telegram</button>
        )}
      </div>
    </div>
  );
}

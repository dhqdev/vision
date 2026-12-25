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
import { LogoTitulo } from "../components/LogoTitulo";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { absoluteUrl, currentUser, enc, get, mediaUrl, patch, post } from "../api";
import { relatarErro } from "../lib/erros";
import { useRotuloEpisodio } from "../lib/rotuloEpisodio";
import { Toast, copyText, formatDuration, useLoad } from "../components/ui";
import { ehToque } from "../components/tela";
import { goBack, href, replaceRoute, withQuery } from "../router";
import type { LibraryItem, Meta, Settings, StreamItem, StreamsResponse, SubtitleItem } from "../types";
import { AjustesDoPlayer, FiltrosDeNitidez, type Escolha, type Pagina, type TimerDormir } from "../components/AjustesDoPlayer";
import { canais, codigoIdioma, ehPortugues, faixaDoIdioma, faixaEhDoIdioma, idiomaDaFaixa, lembrarIdioma, nomeIdioma, rotuloDoIdioma, valeParaTodos } from "../lib/idiomas";
import { aoMudarAjustes, aplicarCssDaLegenda, filtroDaImagem, gravarAjustes, lerAjustes, linhaDaLegenda, type AjustesPlayer } from "../lib/ajustesPlayer";
import { somMelhor } from "../lib/somMelhor";
import { alternativesFor, doArquivo, episodioSeguinte, fonteTemIdioma, idiomaDaFonte, idiomasDasFontes, noPlayer, trocarNoPlayer, EVENTO_PLAY, type PlayState } from "./Detail";
import { BarraDeTempo, formatarTempo } from "../components/player/BarraDeTempo";
import type { FontePrevia } from "../components/player/PreviaQuadro";
import { IconePulo, SaltoLateral, girarIcone, type Ponto, type Salto } from "../components/player/SaltoLateral";
import { IconeMaisTitulos, SugestoesDoPlayer, useSugestoes } from "../components/player/Sugestoes";
import { EscolherTv, IconeNaTv } from "../components/NaTv";
import { controlar, daParaMandar, ligarPlayerDaTv, mandarParaTv, mudouNaTv, tvsLigadas, type PlayerDaTv, type TvLigada } from "../lib/naTv";
import { devolverPerfil, emprestarPerfil } from "../perfis/perfis";
import { AindaAssistindo } from "../components/player/AindaAssistindo";
import { lembrarPrevia, rotaFicha } from "../lib/abrir";
import { aquecer, esquecerAquecidos, urlDaFicha } from "../lib/aquecer";
import { abrirPip, assumirJanela, emJanelaFlutuante, encerrarJanela, fecharPip, janelaAberta, novoVideo, saiuDaJanela, segurarJanela, temPip } from "../lib/janelaFlutuante";
import { esquecerMidia, ligarMidia, nomearMidia, posicaoDaMidia, type AcoesDeMidia } from "../lib/midiaDoSistema";
import type { MetaPreview } from "../types";
import { quebraDemais } from "../lib/aoVivo";
import { chaveAte, chaveDoSalto, indiceDoVideo } from "../lib/quadrosChave";
import { semRede } from "../lib/rede";
import { ehSafariApple } from "../lib/safari";
import { pecasDaTv } from "../tv/pecas";
import "../styles/player.css";
import "../styles/player-vs.css";
import "../styles/player-barra.css";
import "../styles/player-cine.css";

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

const tempo = formatarTempo;

interface HlsInicio {
  id: string;
  playlist: string;
  duration: number;
  mode: string;
}

/** Desde que segundo da sessão o servidor ainda tem o vídeo na memória. */
function inicioGuardado(playlist: string): number {
  const m = /^#VISION-FROM:([\d.]+)/m.exec(playlist);
  return m ? Number(m[1]) : 0;
}

/** O navegador já tem este ponto (e um pouco depois dele) baixado? */
function temNoBuffer(v: HTMLVideoElement, t: number): boolean {
  for (let i = 0; i < v.buffered.length; i++) {
    if (t >= v.buffered.start(i) && t + 0.5 < v.buffered.end(i)) return true;
  }
  return false;
}

interface TorrentAgora {
  hasMetadata: boolean;
  peers: number;
  activePeers: number;
  downloadSpeed: number;
}

const velocidade = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1).replace(".", ",")} MB/s` : `${Math.max(1, Math.round(b / 1e3))} KB/s`);

const voltarParaFicha = (state: PlayState) =>
  withQuery(href("detail", state.type, state.id).slice(1), { video: state.type === "movie" ? undefined : state.videoId });

/**
 * "Ainda está assistindo?" aparece quando os dois se cumprem sem ninguém mexer:
 * três episódios seguidos e uma hora e meia (um desenho de 10 minutos não
 * pergunta a cada meia hora).
 */
const EPISODIOS_SEM_MEXER = 3;
const TEMPO_SEM_MEXER = 90 * 60_000;
/** Quantos episódios acabaram, e desde quando, sem ninguém mexer no player. */
interface SemMexer { episodios: number; desde: number }

export default function Player() {
  // Trocar de fonte, de qualidade ou ir para o próximo episódio remonta o
  // player na hora, sem recarregar a página (o app inteiro já está pronto).
  const [vez, setVez] = useState(0);
  useEffect(() => {
    const f = () => setVez((n) => n + 1);
    window.addEventListener(EVENTO_PLAY, f);
    return () => window.removeEventListener(EVENTO_PLAY, f);
  }, []);
  // O player foi embora de vez (a janela fechou, saiu da conta): ela não fica para trás.
  useLayoutEffect(() => encerrarJanela, []);
  const lido = useMemo(loadState, [vez]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sem o aviso, que vale uma vez. É o mesmo objeto enquanto o vídeo for o mesmo:
  // um novo a cada desenho da tela faria o PlayerView recarregar o vídeo do começo.
  const state = useMemo(() => lido && { ...lido, aviso: undefined }, [lido]);
  // O que atravessa os episódios e as trocas de fonte mora aqui: o PlayerView é
  // refeito a cada vídeo.
  const [timer, setTimer] = useState<TimerDormir | null>(null);
  const semMexer = useRef<SemMexer>({ episodios: 0, desde: Date.now() });
  const mexeu = useCallback(() => { semMexer.current = { episodios: 0, desde: Date.now() }; }, []);
  useEffect(() => {
    window.addEventListener("pointerdown", mexeu, true);
    window.addEventListener("keydown", mexeu, true);
    return () => {
      window.removeEventListener("pointerdown", mexeu, true);
      window.removeEventListener("keydown", mexeu, true);
    };
  }, [mexeu]);
  if (!lido || !state) {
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
  // O aviso não volta num recarregar nem passa para a próxima fonte.
  if (lido.aviso) sessionStorage.setItem("vision.play", JSON.stringify(state));
  return <PlayerView key={`${vez}:${state.videoId}:${state.item.playback.url ?? ""}`} state={state} aviso={lido.aviso} timer={timer} setTimer={setTimer} semMexer={semMexer} mexeu={mexeu} />;
}

/** A qualidade como a pessoa lê, pela resolução da fonte. */
const nomeQualidade = (r?: number) => (!r ? "" : r >= 2000 ? "4K" : r >= 1000 ? "Full HD" : r >= 700 ? "HD" : "SD");
const tocouMesmo = (v: HTMLVideoElement) => {
  let t = 0;
  for (let i = 0; i < v.played.length; i++) t += v.played.end(i) - v.played.start(i);
  return t;
};
/** Um tempo (s) a que nenhum vídeo chega: a fala que já passou fica lá. */
const NUNCA = 1e7;
const PAROU = (fontes: boolean) =>
  fontes ? "A fonte parou de responder. Tente outro servidor nos ajustes ou volte e tente de novo." : "O vídeo parou de responder. Tente de novo em instantes ou escolha outro servidor nos ajustes.";
/** Caiu com o vídeo tocando: tenta na hora e depois com esperas (ms), que cobrem o servidor reiniciando. */
const ESPERAS = [0, 2000, 5000, 10_000, 15_000];
const VERSAO: Record<string, string> = { dublado: "Dublado", legendado: "Legendado" };

/** Idioma de uma legenda ou faixa como a pessoa lê (por, pob, pt-BR → Português). */
const nomeDoIdioma = (l: string) => nomeIdioma(l);

/** Uma faixa de áudio do arquivo, pelo ffprobe do servidor. */
interface FaixaDoArquivo { n: number; lingua: string; canais: number; titulo: string; padrao: boolean }

/** O título de uma faixa como no exemplo: "INGLÊS 5.1" (o nome da faixa, se houver, embaixo). */
function tituloDaFaixa(f: { lingua: string; canais?: number }, i: number): string {
  const nome = f.lingua && codigoIdioma(f.lingua) !== "und" ? nomeIdioma(f.lingua) : `Áudio ${i + 1}`;
  return [nome, canais(f.canais)].filter(Boolean).join(" ");
}

function PlayerView({ state, aviso, timer, setTimer, semMexer, mexeu }: {
  state: PlayState;
  aviso?: string;
  /** Timer para dormir: vale também nos episódios seguintes. */
  timer: TimerDormir | null;
  setTimer: (t: TimerDormir | null) => void;
  semMexer: React.RefObject<SemMexer>;
  mexeu: () => void;
}) {
  const pb = state.item.playback;
  // Veio do celular: as chamadas daqui vão no perfil de quem mandou.
  const [emprestimo] = useState(() => emprestarPerfil(state.perfil));
  // Só o super admin vê de onde vem o vídeo (add-on, torrent, tipo de fonte).
  const fontes = !!currentUser()?.superAdmin;
  const raiz = useRef<HTMLDivElement>(null);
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
  const apple = useMemo(ehSafariApple, []);
  /** No Safari a conversão do servidor vem em HLS (sessão no servidor). */
  const usaHls = apple && !!pb.hlsUrl;
  // No Safari, o que ele não abre direto (MKV, HEVC, AC-3…) já começa convertido:
  // sem esperar o erro da fonte direta, que num torrent leva dezenas de segundos.
  const [mode, setMode] = useState<"direct" | "transcode">(() =>
    usaHls && !pb.webReady && (pb.kind === "torrent" || pb.kind === "http") ? "transcode" : "direct",
  );
  const [sessao, setSessao] = useState<HlsInicio | null>(null);
  const sessaoRef = useRef<string | null>(null);
  const [preparando, setPreparando] = useState(false);
  const [tentativaHls, setTentativaHls] = useState(0);
  /** Recarrega a mesma URL (reconectar do mesmo ponto não muda o endereço). */
  const [recarga, setRecarga] = useState(0);
  /** Troca de faixa de áudio do arquivo ainda sem tocar: se falhar, volta para a de antes. */
  const faixaPendente = useRef<{ antes: number | null; modo: "direct" | "transcode" } | null>(null);
  /** Voltou para a fonte direta: o ponto onde continuar quando ela carregar. */
  const pularAoCarregar = useRef<number | null>(null);
  /** Quedas seguidas com o vídeo tocando (um minuto de filme sem cair zera), o ponto onde retomar, e onde a conversão parou antes da hora. */
  const quedas = useRef({ n: 0, tocado: 0, ponto: null as number | null, relogio: 0, fim: -1 });
  const demais = useRef(quebraDemais());
  const [semSom, setSemSom] = useState(false);
  const [torrent, setTorrent] = useState<TorrentAgora | null>(null);
  const torrentRef = useRef<TorrentAgora | null>(null);
  /** A fonte direta falhou: tenta a mesma pelo servidor do Vision (cabeçalhos, CORS, http) antes de trocar. */
  const [viaServidor, setViaServidor] = useState(false);
  const podeViaServidor = (pb.kind === "hls" || pb.kind === "http") && !!pb.proxyUrl && pb.proxyUrl !== pb.url;
  /** Canal ao vivo: sem barra de tempo, sem pular, sem progresso salvo. */
  const [infinito, setInfinito] = useState(false);
  const aoVivo = ["tv", "channel", "events"].includes(state.type) || infinito;
  /** O idioma de áudio pedido: o da ficha ou do painel ("pt-BR", "original", "es"…). */
  const idiomaPedido = aoVivo ? "" : state.idioma || idiomaDaFonte(state.item);
  /**
   * A língua original do título. Quem apertou Assistir antes da ficha chegar vem
   * sem ela: sem isso, "Original" virava a primeira faixa que não fosse português
   * (russo, espanhol…). null: ainda buscando; "": não se sabe.
   */
  const [linguaBuscada, setLinguaBuscada] = useState<string | null>(null);
  const faltaLingua = !state.linguaOriginal && !aoVivo && (state.type === "movie" || state.type === "series");
  useEffect(() => {
    if (!faltaLingua) return;
    let vivo = true;
    get<{ details: { originalLanguage?: string } }>(`/api/details/${enc(state.type)}/${enc(state.id)}`)
      .then((r) => { if (vivo) setLinguaBuscada(r.details.originalLanguage ?? ""); })
      .catch(() => { if (vivo) setLinguaBuscada(""); });
    return () => { vivo = false; };
  }, [faltaLingua, state.type, state.id]);
  const linguaOriginal = state.linguaOriginal || linguaBuscada || undefined;
  /**
   * Trocou de vídeo com a janela flutuante aberta: o <video> de antes a segura
   * (lib/janelaFlutuante) até o novo entrar. O que o player encerraria agora
   * (hls.js, sessão do servidor, aviso de fim) fica guardado aqui até lá.
   */
  const entrega = useRef<(() => void)[] | null>(null);
  const aoSair = (f: () => void) => { if (entrega.current) entrega.current.push(f); else f(); };
  /**
   * De onde o servidor converte. O vídeo vai copiado, então ele só começa num
   * quadro-chave: o pedido vai para um deles, senão a imagem começava até 10
   * segundos antes do que o tempo dizia, e a legenda ficava adiantada.
   */
  const [pedido, setTranscodeStart] = useState(0);
  /** Os quadros-chave da fonte (null: o servidor ainda está lendo; vazia: não se sabe). */
  const [chaves, setChaves] = useState<number[] | null>(null);
  const transcodeStart = useMemo(() => (pedido > 0 && chaves?.length ? chaves[chaveAte(chaves, pedido + 0.01)] : pedido), [pedido, chaves]);
  const [probeDuration, setProbeDuration] = useState(0);
  const [probeWarning, setProbeWarning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(aviso ?? null);
  const [subtitle, setSubtitle] = useState<string>("");
  const [ended, setEnded] = useState(false);
  /** O painel de sugestões: aberto pelo botão ou sozinho no fim do filme. */
  const [sugestoes, setSugestoes] = useState<false | "botao" | "fim">(false);
  /** "Ainda está assistindo?" na tela: o próximo episódio espera a resposta. */
  const [perguntando, setPerguntando] = useState(false);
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
  /** O painel de ajustes aberto, e em qual página (a nuvem abre Servidor, o CC abre Legendas). */
  const [ajustes, setAjustes] = useState<false | Pagina>(false);
  const abrirAjustes = (p: Pagina) => setAjustes((a) => (a === p ? false : p));
  const [telaCheia, setTelaCheia] = useState(() => !!document.fullscreenElement);
  const [segurando, setSegurando] = useState(false);
  /** A abertura (imagem do título + logo) cobre a tela até o primeiro quadro tocar. */
  const [abertura, setAbertura] = useState<"sim" | "saindo" | "nao">(pb.kind === "youtube" ? "nao" : "sim");
  const fecharAbertura = () => setAbertura((a) => (a === "sim" ? "saindo" : a));
  useEffect(() => {
    if (abertura !== "saindo") return;
    const t = window.setTimeout(() => setAbertura("nao"), 520);
    return () => window.clearTimeout(t);
  }, [abertura]);
  const [sinal, setSinal] = useState<{ tipo: "play" | "pause"; n: number } | null>(null);
  const [salto, setSalto] = useState<(Salto & { em: number }) | null>(null);
  /** Internet lenta: o vídeo já tinha começado e parou para carregar. */
  const [lento, setLento] = useState(false);
  /** Sem internet (o aparelho avisa): nada de trocar de fonte, espera voltar. */
  const [offline, setOffline] = useState(() => semRede());
  const toque = useMemo(ehToque, []);
  /** Na TV, os controles são outros (tv/ControlesTv.tsx), e a legenda é desenhada (tv/LegendaTv.tsx). */
  const ControlesTv = pecasDaTv.Controles;
  const LegendaTv = pecasDaTv.Legenda;
  const esconder = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ajustes do player guardados no aparelho (legenda, pulo, imagem, som).
  const [prefs, setPrefs] = useState<AjustesPlayer>(lerAjustes);
  useEffect(() => aoMudarAjustes(() => setPrefs(lerAjustes())), []);
  const pulo = prefs.pulo;
  const [velocidadeVideo, setVelocidadeVideo] = useState(1);
  const [atrasoLegenda, setAtrasoLegenda] = useState(0);
  /** Qualidades do HLS (canais ao vivo com várias resoluções), pelo hls.js. */
  const hlsRef = useRef<{ startLoad: () => void; stopLoad: () => void; detachMedia: () => void; currentLevel: number; levels: { height: number }[]; audioTrack: number; audioTracks: { name: string; lang?: string }[] } | null>(null);
  const [niveis, setNiveis] = useState<number[]>([]);
  const [nivel, setNivel] = useState(-1);
  const [faixasAudio, setFaixasAudio] = useState<Escolha[]>([]);
  const [faixaAudio, setFaixaAudio] = useState("");
  /** As faixas de áudio do arquivo (ffprobe) e a escolhida: trocar passa pela conversão do servidor. */
  const [faixasArquivo, setFaixasArquivo] = useState<FaixaDoArquivo[]>([]);
  const [audioArquivo, setAudioArquivo] = useState<number | null>(null);
  /** A faixa que o servidor põe na conversão quando só o idioma foi pedido. */
  const [faixaDoServidor, setFaixaDoServidor] = useState<number | null>(null);
  // Na conversão, a faixa vai pelo número ou pelo idioma (o servidor acha a certa
  // no arquivo). Fixado ao abrir: a língua original chegando depois não recomeça o vídeo.
  const idiomaNaUrl = useRef(idiomaPedido ? `&lang=${enc(idiomaPedido)}${state.linguaOriginal ? `&orig=${enc(state.linguaOriginal)}` : ""}` : "").current;
  const audioNaUrl = audioArquivo !== null ? `&audio=${audioArquivo}` : idiomaNaUrl;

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
        setMessage(fontes ? `${why} Tentando a mesma fonte pelo servidor do Vision…` : "Ajustando a conexão do vídeo…");
        setViaServidor(true);
        resumeApplied.current = false; // o vídeo recomeça do zero: volta a valer o ponto salvo
        return;
      }
      failed.current = true;
      reportPlayback(false);
      relatarErro("reproducao", why, `${state.name}${state.episodeLabel ? ` · ${state.episodeLabel}` : ""} · ${state.item.addon?.name ?? "?"} · ${pb.kind}${mode === "transcode" ? " (convertido)" : ""}`);
      const alts = state.alternatives ?? [];
      // Uma troca pedida (idioma, servidor) que não abriu: mais uma fonte do mesmo
      // idioma e, se também não abrir, de volta ao que tocava, do mesmo ponto.
      const volta = state.voltarPara;
      if (volta) {
        const outra = alts.find((x) => x.playback.url !== volta.item.playback.url && fonteTemIdioma(x, idiomaPedido || idiomaDaFonte(state.item)));
        if (outra && !volta.falhas) {
          setMessage(fontes ? `${why} Tentando outra fonte (${outra.addon.name})…` : "Tentando outra versão…");
          setTimeout(() => trocarNoPlayer({ ...state, item: outra, alternatives: alts.filter((x) => x !== outra), voltarPara: { ...volta, falhas: 1 } }), 900);
          return;
        }
        setMessage(`Trocar para ${volta.rotulo} não deu certo agora. Voltando para o que estava passando…`);
        setTimeout(() => trocarNoPlayer({ ...state, item: volta.item, alternatives: volta.alternatives, voltarPara: undefined, noMeio: true }), 1200);
        return;
      }
      if (alts.length === 0) {
        setMessage(fontes
          ? `${why} Nenhuma outra fonte disponível agora: tente mais tarde ou copie o link para o VLC.`
          : semRede()
            ? "Você está sem internet. Assim que a conexão voltar, toque em Assistir de novo."
            : "Este vídeo não está respondendo agora. Tente de novo em alguns minutos.");
        setCarregando(false);
        return;
      }
      setMessage(fontes
        ? `${why} Trocando automaticamente para a próxima melhor fonte (${alts[0].addon.name})…`
        : "Esta versão não respondeu. Trocando sozinho para outra…");
      setTimeout(() => {
        trocarNoPlayer({ ...state, item: alts[0], alternatives: alts.slice(1), voltarPara: undefined, noMeio: undefined });
      }, 1200);
    },
    [state, reportPlayback, podeViaServidor, viaServidor, mode, pb.kind, fontes, idiomaPedido],
  );

  const conferiuFaixas = useRef(false);
  function onStarted() {
    const v = videoRef.current;
    if (v && !conferiuFaixas.current && v.currentTime > 3) {
      conferiuFaixas.current = true;
      conferirFaixas(v);
    }
    if (started.current) return;
    // Conta o que tocou de verdade: quem retoma já começa lá na frente.
    if (v && tocouMesmo(v) > 2) {
      started.current = true;
      if (failed.current) setMessage(null); // demorou, mas tocou: o aviso de falha não vale mais
      reportPlayback(true);
    }
  }

  /**
   * Chrome e Edge tocam um MKV com áudio AC-3/DTS sem som (e um HEVC sem
   * imagem) sem dar erro nenhum. Os contadores de bytes decodificados mostram:
   * aí passa para a versão convertida pelo servidor, do mesmo ponto.
   */
  function conferirFaixas(v: HTMLVideoElement) {
    if (mode !== "direct" || aoVivo || !pb.transcodeUrl) return;
    const c = v as HTMLVideoElement & { webkitAudioDecodedByteCount?: number; webkitVideoDecodedByteCount?: number };
    if (c.webkitAudioDecodedByteCount === undefined || c.webkitVideoDecodedByteCount === undefined) return;
    const semSomDecodificado = c.webkitAudioDecodedByteCount === 0 && c.webkitVideoDecodedByteCount > 0;
    const semImagem = v.videoWidth === 0 && c.webkitAudioDecodedByteCount > 0;
    if (!semSomDecodificado && !semImagem) return;
    setMessage(
      !fontes
        ? "Ajustando o vídeo para este aparelho…"
        : semSomDecodificado
          ? "O áudio deste arquivo não toca neste navegador. Convertendo o som no servidor…"
          : "A imagem deste arquivo não toca neste navegador. Tentando pela conversão do servidor…",
    );
    setTimeout(() => setMessage(null), 6000);
    setTranscodeStart(v.currentTime);
    setMode("transcode");
  }

  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  // Um torrent mostra o que está acontecendo (peers, velocidade) enquanto carrega.
  useEffect(() => {
    if (pb.kind !== "torrent" || !pb.infoHash || !carregando) return;
    let vivo = true;
    const ler = () =>
      get<TorrentAgora>(`/api/stream/torrents/${enc(pb.infoHash ?? "")}`)
        .then((t) => { if (vivo) { torrentRef.current = t; setTorrent(t); } })
        .catch(() => undefined);
    void ler();
    const id = setInterval(ler, 2000);
    return () => { vivo = false; clearInterval(id); };
  }, [pb.kind, pb.infoHash, carregando]);

  // A stream that never starts counts as a failure. A torrent gets longer to
  // find peers, but one nobody is sharing gives way after half a minute.
  useEffect(() => {
    if (pb.kind === "youtube") return;
    let inicio = Date.now();
    // Numa troca pedida a espera é curta: dá para voltar ao que já tocava.
    const troca = !!state.voltarPara;
    const limite = pb.kind === "torrent" ? (troca ? 50_000 : 150_000) : aoVivo ? 20_000 : troca ? 20_000 : 60_000;
    const semPeers = troca ? 18_000 : 35_000;
    // Fonte muda: aceitou a conexão e não mandou nem o começo do arquivo. Havendo outra
    // para tentar, não vale esperar o minuto inteiro (nem converter o que não chega).
    // Só vale com o navegador pedindo o vídeo: o iPhone que economiza bateria nem começa.
    const temOutra = !!state.alternatives?.length || (podeViaServidor && !viaServidor);
    const muda = mode === "direct" && pb.kind === "http" && temOutra ? (podeViaServidor && !viaServidor ? 15_000 : 22_000) : Infinity;
    const id = setInterval(() => {
      const v = videoRef.current;
      if (started.current || (v && v.currentTime > 0)) { clearInterval(id); return; }
      // Sem internet o tempo não conta: a culpa não é da fonte.
      if (semRede()) { inicio = Date.now(); return; }
      const passou = Date.now() - inicio;
      if (passou > muda && v && v.readyState === 0 && v.networkState === HTMLMediaElement.NETWORK_LOADING && !v.error) {
        clearInterval(id);
        fallbackRef.current("A fonte não respondeu.");
        return;
      }
      const t = torrentRef.current;
      if (pb.kind === "torrent" && passou > semPeers && (!t || (t.peers === 0 && t.activePeers === 0))) {
        clearInterval(id);
        fallbackRef.current("Ninguém está compartilhando este torrent agora.");
      } else if (passou > limite) {
        clearInterval(id);
        fallbackRef.current("A fonte não começou a tocar.");
      }
    }, 1000);
    return () => clearInterval(id);
  }, [pb.kind, viaServidor, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Choose the initial mode once settings are known.
  useEffect(() => {
    if (settings.data?.preferTranscode && pb.transcodeUrl && pb.kind !== "hls") setMode("transcode");
  }, [settings.data, pb.transcodeUrl, pb.kind]);

  const resumeAt = useMemo(() => {
    // Numa troca no meio do vídeo, o ponto exato de onde estava.
    if (state.noMeio && state.resumeAt !== undefined) return state.resumeAt;
    // A biblioteca manda quando já chegou; antes dela, vale o ponto que a ficha
    // já sabia (o vídeo não fica esperando a biblioteca para começar).
    if (!library.loading && library.data) {
      const st = library.data.state;
      if (st && st.videoId === state.videoId && st.timeOffset > 0) return st.timeOffset / 1000;
      return 0;
    }
    return state.resumeAt ?? 0;
  }, [library.loading, library.data, state.videoId, state.resumeAt, state.noMeio]);

  // Os quadros-chave, assim que se sabe que vai converter: o primeiro salto já os encontra lidos.
  const indice = useRef<number[]>([]);
  useEffect(() => {
    if (mode !== "transcode" || aoVivo) return;
    if (!pb.probeUrl) { setChaves([]); return; }
    let vivo = true;
    // O que chegar tarde serve para o próximo salto: a conversão que já começou não recomeça.
    const resolver = (l: number[]) => { if (vivo) setChaves((c) => c ?? l); };
    const desistir = window.setTimeout(() => resolver([]), 8000);
    indiceDoVideo(pb.probeUrl).then((r) => { indice.current = r.chaves; resolver(r.chaves); }).catch(() => resolver([]));
    return () => { vivo = false; window.clearTimeout(desistir); };
  }, [mode, aoVivo, pb.probeUrl]);
  const lendoIndice = mode === "transcode" && !aoVivo && pedido > 0 && chaves === null;

  const src = useMemo(() => {
    if (pb.kind === "youtube" || lendoIndice) return "";
    if (mode === "transcode" && usaHls) return sessao ? mediaUrl(sessao.playlist) : "";
    if (mode === "transcode" && pb.transcodeUrl) {
      return mediaUrl(pb.transcodeUrl) + (transcodeStart > 0 ? `&t=${transcodeStart.toFixed(3)}` : "") + audioNaUrl;
    }
    return mediaUrl(viaServidor && pb.proxyUrl ? pb.proxyUrl : pb.url);
  }, [pb, mode, transcodeStart, lendoIndice, viaServidor, usaHls, sessao, audioNaUrl]);

  // Safari: pede ao servidor uma sessão HLS a partir de transcodeStart (um salto
  // no tempo troca a sessão; o servidor encerra a anterior).
  useEffect(() => {
    if (mode !== "transcode" || !usaHls || !pb.hlsUrl || lendoIndice) return;
    if (library.loading && state.resumeAt === undefined) return; // a posição salva decide onde começar
    if (!resumeApplied.current && resumeAt > 0 && transcodeStart === 0 && !aoVivo) {
      resumeApplied.current = true;
      setTranscodeStart(resumeAt);
      setToast(`Retomando em ${formatDuration(resumeAt * 1000)}`);
      return;
    }
    resumeApplied.current = true;
    const ctrl = new AbortController();
    setSessao(null);
    setPreparando(true);
    const extra = `&t=${transcodeStart.toFixed(3)}` + audioNaUrl + (sessaoRef.current ? `&replace=${sessaoRef.current}` : "");
    fetch(mediaUrl(pb.hlsUrl) + extra, { signal: ctrl.signal })
      .then(async (r) => {
        if (r.status === 429 && tentativaHls < 4) {
          setTimeout(() => setTentativaHls((n) => n + 1), 3000);
          return null;
        }
        if (!r.ok) throw new Error(r.status === 504 ? "A fonte demorou demais para começar." : "O servidor não conseguiu preparar este vídeo.");
        return (await r.json()) as HlsInicio;
      })
      .then((j) => {
        if (!j || ctrl.signal.aborted) return;
        sessaoRef.current = j.id;
        if (j.duration) setProbeDuration(j.duration);
        setSessao(j);
        setPreparando(false);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setPreparando(false);
        if (desfazerTrocaRef.current()) return;
        if (started.current) {
          // Já tocava (um salto, uma troca, o servidor reiniciando): tenta de novo, e no fim avisa em vez de girar para sempre.
          if (reconectarRef.current()) return;
          setCarregando(false);
          setMessage(e instanceof Error && fontes ? e.message : "O vídeo não respondeu agora. Tente de novo em instantes.");
          return;
        }
        fallbackRef.current(e instanceof Error ? e.message : "Falha ao preparar o vídeo.");
      });
    return () => ctrl.abort();
  }, [mode, usaHls, pb.hlsUrl, transcodeStart, lendoIndice, tentativaHls, library.loading, audioNaUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Saiu do modo convertido ou da página: encerra a sessão HLS no servidor.
  useEffect(() => {
    if (mode === "transcode" || !sessaoRef.current) return;
    const id = sessaoRef.current;
    sessaoRef.current = null;
    setSessao(null);
    void fetch(mediaUrl(`/api/stream/hls/${id}`), { method: "DELETE", keepalive: true }).catch(() => undefined);
  }, [mode]);
  useEffect(() => () => {
    const id = sessaoRef.current;
    if (id) aoSair(() => void fetch(mediaUrl(`/api/stream/hls/${id}`), { method: "DELETE", keepalive: true }).catch(() => undefined));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
          } else setMessage(fontes ? "Este navegador não suporta HLS." : "Este navegador não abre este vídeo. Tente pelo Safari ou Chrome atualizados.");
          return;
        }
        const hls = new Hls(aoVivo ? { liveDurationInfinity: true, lowLatencyMode: true } : {});
        hls.loadSource(src);
        hls.attachMedia(video);
        hlsRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setNiveis(hls.levels.map((l) => l.height || 0));
          setNivel(-1);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          setFaixasAudio(hls.audioTracks.map((t, i) => ({ id: String(i), titulo: t.lang ? tituloDaFaixa({ lingua: t.lang }, i) : t.name || `Áudio ${i + 1}`, detalhe: t.lang && t.name ? t.name : undefined, lingua: t.lang ?? "" })));
          setFaixaAudio(String(hls.audioTrack));
        });
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (!started.current) { fallback(fontes ? `Erro no canal/stream (${data.details}).` : "O canal parou de responder."); return; }
          // Já tocando: continua do mesmo ponto em vez de deixar o vídeo congelado.
          if (semRede()) return; // o aviso "online" retoma
          if (maisUmaQueda() !== null) {
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
            else hls.startLoad();
            return;
          }
          setCarregando(false);
          setMessage(PAROU(fontes));
        });
        destroy = () => { hlsRef.current = null; hls.destroy(); };
      });
      return () => {
        destroyed = true;
        aoSair(destroy);
      };
    }
    video.src = src;
    video.load();
    tocarMesmoBloqueado(video);
    return () => aoSair(() => {
      video.removeAttribute("src");
      video.load();
    });
  }, [src, pb.kind, mode, fallback, recarga]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * O iPhone não deixa começar com som sem um toque (e o toque em Assistir já
   * passou quando a fonte chega): começa sem som e mostra "Ativar o som", em vez
   * de ficar parado até a troca automática achar que a fonte falhou.
   */
  function tocarMesmoBloqueado(video: HTMLVideoElement) {
    const p = video.play();
    if (!p) return;
    p.catch((e: unknown) => {
      if (!(e instanceof DOMException) || e.name !== "NotAllowedError" || video.muted) return;
      video.muted = true;
      setSemSom(true);
      void video.play().catch(() => undefined);
    });
  }

  // Duration for transcoded streams comes from ffprobe (the MP4 is fragmented).
  useEffect(() => {
    if (mode !== "transcode" || usaHls || !pb.probeUrl || probeDuration) return;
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
  }, [mode, usaHls, pb.probeUrl, probeDuration]);

  /** Um recuo que espera o servidor dizer se ainda tem o trecho (HLS no Safari). */
  const recuo = useRef<{ t: number; ctrl: AbortController } | null>(null);
  const position = useCallback(() => {
    const v = videoRef.current;
    if (!v) return 0;
    if (recuo.current) return recuo.current.t;
    if (quedas.current.ponto !== null) return quedas.current.ponto;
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

  // Avisa o servidor a cada 30 s que esta reprodução continua (painel do super admin:
  // "assistindo agora", tempo assistido e o arquivo automático no Telegram).
  const sessaoAviso = useMemo(() => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/-/g, ""), []);
  // Vai junto o idioma que se está ouvindo: a cópia guardada precisa ter esse.
  const avisoRef = useRef({ position, duration, audio: "", original: "" });
  avisoRef.current = { ...avisoRef.current, position, duration };
  // Segundos realmente tocados nesta reprodução: aos 20 s o servidor já manda o
  // título para o canal do Telegram (e o envio continua mesmo se a pessoa sair).
  const tocados = useRef({ total: 0, ultimo: -1, avisou: false });
  const avisarAgora = useRef<() => void>(() => undefined);
  const contarTocado = (t: number) => {
    const c = tocados.current;
    const d = t - c.ultimo;
    if (c.ultimo >= 0 && d > 0 && d < 2) c.total += d;
    c.ultimo = t;
    if (!c.avisou && c.total >= 20) {
      c.avisou = true;
      avisarAgora.current();
    }
  };
  useEffect(() => {
    tocados.current = { total: 0, ultimo: -1, avisou: false };
    const fonte = doArquivo(state.item) ? "telegram" : pb.kind;
    const corpo = (extra: Record<string, unknown>) => ({
      sessionId: sessaoAviso, type: state.type, id: state.id, videoId: state.videoId,
      name: state.name, poster: state.poster, source: fonte, ...extra,
    });
    const avisar = () => {
      const v = videoRef.current;
      if (!v || !started.current) return;
      void post("/api/playback/heartbeat", corpo({
        position: Math.floor(avisoRef.current.position()), duration: Math.floor(avisoRef.current.duration()),
        playing: !v.paused && !v.ended, watched: Math.floor(tocados.current.total), stream: state.item.stream, ref: state.item.ref,
        audio: avisoRef.current.audio, original: avisoRef.current.original,
      })).catch(() => undefined);
    };
    avisarAgora.current = avisar;
    const primeiro = window.setTimeout(avisar, 5000);
    const id = window.setInterval(avisar, 30_000);
    return () => {
      window.clearTimeout(primeiro);
      window.clearInterval(id);
      avisarAgora.current = () => undefined;
      if (started.current) aoSair(() => void post("/api/playback/heartbeat", corpo({ ended: true })).catch(() => undefined));
    };
  }, [sessaoAviso, state, pb.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  function onLoadedMetadata() {
    const v = videoRef.current;
    quedas.current.ponto = null; // voltou
    // Só a fonte direta: a playlist HLS que o servidor ainda escreve também diz "infinito".
    if (v && v.duration === Infinity && mode === "direct") setInfinito(true);
    // HLS do servidor: começa do início da sessão, não do fim do que já foi convertido.
    if (v && mode === "transcode" && usaHls && v.currentTime > 1 && !started.current) v.currentTime = 0;
    if (v && mode === "direct" && pularAoCarregar.current !== null) { v.currentTime = pularAoCarregar.current; pularAoCarregar.current = null; }
    if (!v || aoVivo || resumeApplied.current || !resumeAt) return;
    resumeApplied.current = true;
    if (mode === "direct") v.currentTime = resumeAt;
    else if (transcodeStart === 0) setTranscodeStart(resumeAt);
    setToast(aviso ?? `Retomando em ${formatDuration(resumeAt * 1000)}`);
  }

  /** A troca de faixa de áudio não abriu: volta para a faixa de antes, do mesmo ponto. */
  function desfazerTrocaDeFaixa(): boolean {
    const pendente = faixaPendente.current;
    if (!pendente) return false;
    faixaPendente.current = null;
    const p = position();
    setAudioArquivo(pendente.antes);
    setTranscodeStart(p);
    if (pendente.modo !== mode) { pularAoCarregar.current = p; setMode(pendente.modo); }
    else if (usaHls) setTentativaHls((n) => n + 1);
    else setRecarga((n) => n + 1);
    setToast("Não deu para trocar o áudio agora. Voltamos para o anterior.");
    return true;
  }
  const desfazerTrocaRef = useRef(desfazerTrocaDeFaixa);
  desfazerTrocaRef.current = desfazerTrocaDeFaixa;

  function onError() {
    const v = videoRef.current;
    // No Android (e em navegadores antigos) a capa que falha dispara este mesmo evento no
    // <video>: sem `error`, o vídeo está bem. Antes isso descartava todas as fontes, uma a uma.
    if (v && !v.error) return;
    // Com o hls.js, quem cuida do erro é ele: refaz a ligação e segue tocando, e só avisa
    // (Events.ERROR, fatal) quando não tem jeito. Trocar aqui queimava uma fonte boa atrás da outra.
    const hls = hlsRef.current;
    if (hls && mode === "direct") {
      if (!demais.current()) return;
      // Quebra sem parar: esta fonte não toca neste aparelho.
      hls.stopLoad();
      hls.detachMedia();
      if (!started.current) fallback("Falha ao reproduzir esta fonte.");
      else { setCarregando(false); setMessage(PAROU(fontes)); }
      return;
    }
    console.error("[player] o vídeo não abriu:", v?.error?.code ?? "sem código", v?.error?.message ?? "", mode, (v?.currentSrc ?? "").split("?")[0], "tempo", v?.currentTime);
    // Caiu a internet: espera ela voltar (o aviso "online" retoma do mesmo ponto).
    if (semRede()) {
      setOffline(true);
      return;
    }
    if (desfazerTrocaDeFaixa()) return;
    if (started.current && !aoVivo && reconectar()) return;
    if (mode === "direct" && podeViaServidor && !viaServidor && !started.current) {
      fallback("A fonte não abriu direto no navegador.");
    } else if (mode === "direct" && pb.transcodeUrl && !aoVivo) {
      setMessage(fontes ? "O navegador não conseguiu reproduzir este formato. Tentando com transcodificação (ffmpeg)…" : "Ajustando o vídeo para este aparelho…");
      setTranscodeStart(position());
      setMode("transcode");
    } else if (started.current) {
      // Já tocou e não voltou nem reconectando: avisa em vez de girar para sempre.
      setCarregando(false);
      setMessage(PAROU(fontes));
    } else {
      fallback("Falha ao reproduzir esta fonte.");
    }
  }

  /** Recomeça a mesma fonte do ponto onde estava (conexão caiu ou travou). */
  function retomar() {
    const v = videoRef.current;
    if (!v) return;
    window.clearTimeout(quedas.current.relogio);
    if (pb.kind === "hls" && mode === "direct") { hlsRef.current?.startLoad(); return; } // o resto é com o hls.js
    const p = position();
    if (mode === "transcode") {
      // Do mesmo ponto o endereço não muda: é preciso pedir outra sessão, ou carregar de novo.
      setTranscodeStart(p);
      if (usaHls) setTentativaHls((n) => n + 1);
      else setRecarga((n) => n + 1);
    } else {
      // O salto espera o vídeo abrir: antes disso, o navegador das TVs antigas não aceita.
      if (!aoVivo) pularAoCarregar.current = p;
      v.load();
      void v.play().catch(() => undefined);
    }
  }
  const retomarRef = useRef(retomar);
  retomarRef.current = retomar;

  /** Mais uma queda com o vídeo tocando: quanto esperar (ms) para tentar de novo, ou null se já tentou demais. */
  function maisUmaQueda(): number | null {
    const q = quedas.current;
    if (tocados.current.total - q.tocado > 60) q.n = 0;
    q.tocado = tocados.current.total;
    return q.n < ESPERAS.length ? ESPERAS[q.n++] : null;
  }

  /** Tocava e caiu (4G, servidor reiniciado, a fonte): retoma do mesmo ponto em vez de trocar de fonte. */
  function reconectar(p = position()): boolean {
    const espera = maisUmaQueda();
    if (espera === null) return false;
    const q = quedas.current;
    q.ponto = p; // até o vídeo voltar, ele não sabe mais onde estava
    setAtual(p);
    setCarregando(true);
    setToast("A conexão caiu. Retomando de onde parou…");
    window.clearTimeout(q.relogio);
    q.relogio = window.setTimeout(() => retomarRef.current(), espera);
    return true;
  }
  const reconectarRef = useRef(reconectar);
  reconectarRef.current = reconectar;
  useEffect(() => { const q = quedas.current; return () => window.clearTimeout(q.relogio); }, []);

  /** A fonte caiu no meio da conversão: para o navegador é o fim do vídeo, e o player ia para o próximo. */
  function parouAntesDoFim(): boolean {
    const v = videoRef.current;
    if (!v || mode !== "transcode" || aoVivo || !probeDuration) return false;
    const b = v.buffered;
    const p = b.length ? Math.min(position(), transcodeStart + b.end(b.length - 1)) : position();
    if (p > probeDuration - Math.max(60, probeDuration * 0.02)) return false;
    const q = quedas.current;
    // Voltou, tocou e parou no mesmo lugar: é o arquivo que termina aqui.
    if (Math.abs(p - q.fim) < 2 && v.currentTime > 0.5) return false;
    q.fim = p;
    if (!reconectar(p)) { setCarregando(false); setMessage(PAROU(fontes)); }
    return true;
  }

  // A internet caiu e voltou: retoma sozinho.
  useEffect(() => {
    const caiu = () => setOffline(true);
    const voltou = () => {
      setOffline(false);
      if (started.current) {
        setToast("A conexão voltou. Continuando…");
        retomarRef.current();
      }
    };
    window.addEventListener("offline", caiu);
    window.addEventListener("online", voltou);
    return () => {
      window.removeEventListener("offline", caiu);
      window.removeEventListener("online", voltou);
    };
  }, []);

  // Wi-Fi lento: parou para carregar depois de começar. Avisa em 6 s; em 25 s
  // reconecta do mesmo ponto (uma conexão presa não volta sozinha).
  useEffect(() => {
    if (!carregando || !started.current || offline) {
      setLento(false);
      return;
    }
    const aviso = window.setTimeout(() => setLento(true), 6000);
    const reconecta = window.setTimeout(() => {
      if (semRede()) return;
      if (aoVivo && pb.kind === "hls") { fallbackRef.current("O canal parou de responder."); return; }
      if (desfazerTrocaRef.current()) return; // a faixa nova não chegou: volta para a de antes
      setToast("A conexão está fraca. Reconectando…");
      retomarRef.current();
    }, 25_000);
    return () => {
      window.clearTimeout(aviso);
      window.clearTimeout(reconecta);
    };
  }, [carregando, offline]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * O próximo episódio. A ficha manda o do primeiro que abriu; do segundo em
   * diante, ele sai da lista da série (se ela falhar, tenta de novo: o episódio
   * dura bem mais que isso).
   */
  const [proximo, setProximo] = useState(state.next);
  const rotuloEp = useRotuloEpisodio(state.type, state.id, state.episodeLabel);
  const rotuloProximo = useRotuloEpisodio(state.type, state.id, proximo?.label);
  useEffect(() => {
    if (state.next || aoVivo || state.type === "movie" || state.videoId === state.id) return;
    let espera = 0;
    let vivo = true;
    const buscar = (tentativas: number) => {
      get<{ meta: Meta }>(urlDaFicha(state.type, state.id))
        .then((r) => { if (vivo) setProximo(episodioSeguinte(r.meta.videos ?? [], state.videoId)); })
        .catch(() => { if (vivo && tentativas > 1) espera = window.setTimeout(() => buscar(tentativas - 1), 15_000); });
    };
    buscar(4);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [state.next, state.type, state.id, state.videoId, aoVivo]);
  const indoAoProximo = useRef(false);
  /** Saiu do player (ou trocou de vídeo) enquanto o próximo era buscado: a resposta não muda mais a tela. */
  const saiu = useRef(false);
  useEffect(() => { saiu.current = false; return () => { saiu.current = true; }; }, []);
  const aindaAqui = () => !saiu.current && (noPlayer() || janelaAberta());

  /** A próxima fonte da mesma versão (dublado/legendado) com qualidade menor: carrega mais rápido. */
  const maisLeve = useMemo(() => {
    const r = state.item.info.resolution ?? 0;
    if (!r || aoVivo) return null;
    return (state.alternatives ?? []).find((a) => (!state.item.audio || a.audio === state.item.audio) && (a.info.resolution ?? 0) > 0 && (a.info.resolution ?? 0) < r) ?? null;
  }, [state, aoVivo]);
  const usarMaisLeve = async () => {
    if (!maisLeve) return;
    const p = position();
    await salvarPosicao();
    trocarNoPlayer({ ...state, resumeAt: p, item: maisLeve, alternatives: [state.item, ...(state.alternatives ?? []).filter((a) => a !== maisLeve)], voltarPara: { item: state.item, alternatives: state.alternatives, rotulo: "a versão mais leve" }, noMeio: true });
  };

  async function onEnded() {
    if (parouAntesDoFim()) return;
    setEnded(true);
    if (!proximo && comSugestoes) setSugestoes("fim");
    await report(true);
    if (timer?.tipo === "episodio") {
      setTimer(null);
      setToast("Timer para dormir: parou no fim do episódio");
      return;
    }
    if (!proximo || !settings.data?.autoplayNextEpisode) return;
    semMexer.current.episodios++;
    // Com o timer para dormir ligado, é ele que para.
    if (!timer && semMexer.current.episodios >= EPISODIOS_SEM_MEXER && Date.now() - semMexer.current.desde >= TEMPO_SEM_MEXER) {
      perguntar();
      return;
    }
    await playNext();
  }

  function perguntar() {
    // No iPhone a tela cheia é do próprio sistema e cobriria a pergunta.
    const v = videoRef.current as (HTMLVideoElement & { webkitDisplayingFullscreen?: boolean; webkitExitFullscreen?: () => void }) | null;
    if (v?.webkitDisplayingFullscreen) v.webkitExitFullscreen?.();
    setAjustes(false);
    setSugestoes(false);
    setPerguntando(true);
  }

  /** O próximo não abriu: a ficha dele, ou só fecha a janela flutuante de quem já está em outra tela. */
  const semProximo = (ficha: string) => { if (noPlayer()) replaceRoute(ficha); else encerrarJanela(); };

  async function playNext() {
    if (!proximo || indoAoProximo.current) return;
    indoAoProximo.current = true;
    const naFicha = withQuery(href("detail", state.type, state.id).slice(1), { video: proximo.videoId });
    setToast(fontes ? "Procurando a mesma fonte para o próximo episódio…" : "Preparando o próximo episódio…");
    try {
      const r = await get<StreamsResponse>(`/api/streams/${enc(state.type)}/${enc(proximo.videoId)}?limit=40`);
      if (!aindaAqui()) return;
      const binge = state.item.stream.behaviorHints?.bingeGroup;
      const playable = r.streams.filter((s) => ["http", "hls"].includes(s.playback.kind) || (s.playback.kind === "torrent" && s.playback.url));
      const audio = state.item.audio;
      // O idioma que está tocando agora (trocado no painel ou não) segue no próximo:
      // na cópia já guardada no Telegram (começa na hora), na mesma fonte, na melhor
      // desse idioma ou, se ele só existe dentro do arquivo, na mesma fonte de novo
      // (o player põe a faixa certa).
      const l = idiomaAgora;
      const mesmaFonte = playable.filter((s) => !!binge && s.stream.behaviorHints?.bingeGroup === binge);
      const pick = playable.find((s) => doArquivo(s) && !!l && fonteTemIdioma(s, l))
        || mesmaFonte.find((s) => !l || fonteTemIdioma(s, l))
        || idiomasDasFontes(r).find((x) => x.lang === l && playable.includes(x.item))?.item
        || mesmaFonte.find((s) => !audio || s.audio === audio)
        || (audio && r.audio && r.audio[audio] >= 0 ? r.streams[r.audio[audio]] : null)
        || r.recommended || playable[0];
      if (!pick) {
        semProximo(naFicha);
        return;
      }
      trocarNoPlayer({
        ...state,
        videoId: proximo.videoId,
        episodeLabel: proximo.label,
        item: pick,
        alternatives: alternativesFor(r, pick, l || undefined),
        idioma: l || undefined,
        next: undefined, // o player acha o seguinte na lista da série
        resumeAt: 0,
        voltarPara: undefined,
        noMeio: undefined,
      });
    } catch {
      if (aindaAqui()) semProximo(naFicha);
    }
  }

  const allSubs: SubtitleItem[] = useMemo(() => [...(state.item.subtitles ?? []), ...(subs.data?.subtitles ?? [])], [state.item.subtitles, subs.data]);
  /**
   * As legendas como a pessoa lê: o idioma por extenso, português primeiro, e
   * um número só quando o idioma repete ("Português 2"). O super admin vê o add-on.
   */
  const legendas = useMemo(() => {
    const preferidos = (settings.data?.subtitleLanguages ?? []).map((l) => l.toLowerCase());
    const peso = (l: string) => {
      if (/^(pob|pt[-_]?br|ptbr)$/i.test(l)) return 0;
      if (ehPortugues(l)) return 1;
      const i = preferidos.indexOf(l.toLowerCase());
      return i >= 0 ? 2 + i : 50;
    };
    const ordenadas = allSubs.map((s, i) => ({ s, i })).sort((a, b) => peso(a.s.lang) - peso(b.s.lang) || a.i - b.i);
    const vistos: Record<string, number> = {};
    return ordenadas.map(({ s, i }) => {
      const nome = nomeDoIdioma(s.lang);
      const n = (vistos[nome] = (vistos[nome] ?? 0) + 1);
      const titulo = n > 1 ? `${nome} ${n}` : nome;
      return { s, i, id: `${titulo}#${i}`, titulo, detalhe: fontes ? [s.addon?.name, s.lang].filter(Boolean).join(" · ") : undefined };
    });
  }, [allSubs, settings.data, fontes]);

  // Legendado: liga sozinho a primeira legenda em português (uma vez; depois
  // vale o que a pessoa escolher nos ajustes).
  const legendaAuto = useRef(false);
  useEffect(() => {
    if (legendaAuto.current || state.item.audio !== "legendado" || legendas.length === 0) return;
    const l = legendas.find((x) => ehPortugues(x.s.lang));
    if (!l) return;
    legendaAuto.current = true;
    setSubtitle(l.id);
  }, [legendas, state.item.audio]);

  // Mostra a legenda escolhida, no tempo (sincronia) e na altura escolhidos.
  const temposOriginais = useRef(new WeakMap<TextTrackCue, [number, number]>());
  /** O vídeo convertido começa do zero em cada salto; as falas contam o tempo do filme inteiro. */
  const inicioDaFonte = mode === "transcode" ? transcodeStart : 0;
  const ajustarFalas = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const desloca = atrasoLegenda - inicioDaFonte;
    const linha = linhaDaLegenda(prefs.legenda.posicao);
    for (const track of Array.from(v.textTracks)) {
      track.mode = track.label === subtitle && subtitle ? "showing" : "disabled";
      if (track.mode !== "showing" || !track.cues) continue;
      for (const c of Array.from(track.cues)) {
        let base = temposOriginais.current.get(c);
        if (!base) { base = [c.startTime, c.endTime]; temposOriginais.current.set(c, base); }
        const passou = base[1] + desloca <= 0; // antes do começo deste vídeo: não aparece mais
        const ini = passou ? NUNCA : Math.max(0, base[0] + desloca);
        if (c.startTime !== ini) { c.startTime = ini; c.endTime = passou ? NUNCA : Math.max(ini + 0.1, base[1] + desloca); }
        const vtt = c as VTTCue;
        if ("line" in vtt) { vtt.snapToLines = true; vtt.line = linha; }
      }
    }
  }, [subtitle, atrasoLegenda, inicioDaFonte, prefs.legenda.posicao]);
  useEffect(() => { ajustarFalas(); }, [ajustarFalas, allSubs]);

  const legendaNaTela = subtitle ? legendas.find((l) => l.id === subtitle) : undefined;
  const subtitleSize = settings.data?.subtitleSize ?? 100;
  useEffect(() => { aplicarCssDaLegenda(prefs.legenda, subtitleSize / 100); }, [prefs.legenda, subtitleSize]);

  // Velocidade (não vale para o ao vivo).
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = aoVivo ? 1 : velocidadeVideo;
  }, [velocidadeVideo, aoVivo, src]);

  // Som: nivelar volume, realçar vozes e reforço de volume (no aparelho, Web Audio).
  useEffect(() => { somMelhor.ajustar(prefs.nivelar, prefs.vozes, prefs.reforco); }, [prefs.nivelar, prefs.vozes, prefs.reforco]);
  const ligarSom = useCallback(() => {
    if (prefs.nivelar || prefs.vozes || prefs.reforco > 100) somMelhor.ligar(videoRef.current, apple);
  }, [prefs.nivelar, prefs.vozes, prefs.reforco, apple]);

  // Timer para dormir: pausa depois de um tempo (ou no fim do episódio, em onEnded).
  useEffect(() => {
    if (timer?.tipo !== "min") return;
    let id = 0;
    const conferir = () => {
      const falta = timer.ate - Date.now();
      // Venceu enquanto o próximo episódio abria: pausa assim que ele começar
      // (parado antes disso, a espera acharia que a fonte falhou e trocaria).
      if (falta > 0 || !started.current || indoAoProximo.current) {
        id = window.setTimeout(conferir, Math.max(500, falta));
        return;
      }
      videoRef.current?.pause();
      setTimer(null);
      setToast("Timer para dormir: o vídeo foi pausado");
    };
    conferir();
    return () => window.clearTimeout(id);
  }, [timer, setTimer]);

  // Faixas de áudio do próprio arquivo (Safari mostra as do MP4/HLS nativo).
  const lerFaixasNativas = useCallback(() => {
    const v = videoRef.current as (HTMLVideoElement & { audioTracks?: { length: number; [i: number]: { label: string; language: string; enabled: boolean } } }) | null;
    const at = v?.audioTracks;
    if (!at || hlsRef.current || at.length < 2) return;
    const lista: Escolha[] = [];
    let ligada = "0";
    for (let i = 0; i < at.length; i++) {
      lista.push({ id: String(i), titulo: at[i].language ? tituloDaFaixa({ lingua: at[i].language }, i) : at[i].label || `Áudio ${i + 1}`, detalhe: at[i].language && at[i].label ? at[i].label : undefined, lingua: at[i].language });
      if (at[i].enabled) ligada = String(i);
    }
    setFaixasAudio(lista);
    setFaixaAudio(ligada);
  }, []);
  const escolherFaixa = (id: string) => {
    const i = Number(id);
    if (hlsRef.current) hlsRef.current.audioTrack = i;
    else {
      const at = (videoRef.current as (HTMLVideoElement & { audioTracks?: { length: number; [i: number]: { enabled: boolean } } }) | null)?.audioTracks;
      if (at) for (let k = 0; k < at.length; k++) at[k].enabled = k === i;
    }
    setFaixaAudio(id);
  };

  /** Troca para outra fonte (qualidade ou versão), continuando do mesmo ponto. */
  /** Grava onde parou sem segurar a troca: no máximo 1,5 s esperando o servidor. */
  const salvarPosicao = () => Promise.race([report(true), new Promise<void>((r) => setTimeout(r, 1500))]);
  const trocarPara = async (item: StreamItem) => {
    const p = position();
    setAjustes(false);
    setToast("Trocando de fonte…");
    await salvarPosicao();
    trocarNoPlayer({ ...state, resumeAt: p, item, alternatives: [state.item, ...(state.alternatives ?? []).filter((x) => x !== item)], voltarPara: { item: state.item, alternatives: state.alternatives, rotulo: "outra fonte" }, noMeio: true });
  };
  const alternativas = state.alternatives ?? [];
  const tocavel = (x: StreamItem) => ["http", "hls"].includes(x.playback.kind) || (x.playback.kind === "torrent" && !!x.playback.url);
  // Qualidades: no HLS com níveis, os níveis; senão, a melhor fonte de cada qualidade na mesma versão.
  const qualidades: Escolha[] = (() => {
    if (niveis.length > 1) {
      const vistos = new Set<number>();
      const lista: Escolha[] = [{ id: "-1", titulo: "Automática", detalhe: "Ajusta à sua internet" }];
      niveis.forEach((h, i) => { if (h && !vistos.has(h)) { vistos.add(h); lista.push({ id: String(i), titulo: `${nomeQualidade(h) || h + "p"} · ${h}p` }); } });
      return lista;
    }
    const atualQ = nomeQualidade(state.item.info.resolution);
    const lista: Escolha[] = [{ id: "atual", titulo: atualQ || "Original", detalhe: fontes ? [state.item.addon.name, state.item.label].filter(Boolean).join(" · ") : state.item.label?.split(" · ").slice(1).join(" · ") }];
    if (aoVivo) return lista;
    const vistas = new Set([atualQ]);
    alternativas.forEach((x, i) => {
      const q = nomeQualidade(x.info.resolution);
      if (!q || vistas.has(q) || !tocavel(x) || (state.item.audio && x.audio !== state.item.audio)) return;
      vistas.add(q);
      lista.push({ id: `alt${i}`, titulo: q, detalhe: fontes ? [x.addon.name, x.label].filter(Boolean).join(" · ") : x.label?.split(" · ").slice(1).join(" · ") });
    });
    const ordem = ["4K", "Full HD", "HD", "SD"];
    return lista.sort((a, b) => ordem.indexOf(a.titulo) - ordem.indexOf(b.titulo));
  })();
  const qualidadeAtual = niveis.length > 1 ? String(nivel) : "atual";
  const escolherQualidade = (id: string) => {
    if (niveis.length > 1) {
      if (hlsRef.current) hlsRef.current.currentLevel = Number(id);
      setNivel(Number(id));
      return;
    }
    if (id === "atual") return;
    const x = alternativas[Number(id.slice(3))];
    if (x) void trocarPara(x);
  };
  // Servidores: a fonte de agora e as outras tocáveis do mesmo título (no máximo 8).
  const servidores: Escolha[] = aoVivo ? [] : [
    { x: state.item, id: "atual" },
    ...alternativas.map((x, i) => ({ x, id: `alt${i}` })).filter(({ x }) => tocavel(x)),
  ].slice(0, 8).map(({ x, id }, n) => ({
    id,
    titulo: `Servidor ${n + 1}`,
    detalhe: [nomeQualidade(x.info.resolution), x.audio ? VERSAO[x.audio] : "", x.playback.kind === "torrent" ? "P2P" : "Direto", fontes ? x.addon.name : ""]
      .filter(Boolean).join(" · "),
  }));
  const escolherServidor = (id: string) => {
    if (id === "atual") return;
    const x = alternativas[Number(id.slice(3))];
    if (x) void trocarPara(x);
  };
  // Idiomas: as fontes deste título em cada idioma de áudio (português, original,
  // espanhol…). A lista vem do servidor quando o painel abre (fica em cache lá).
  const [fontesDoTitulo, setFontesDoTitulo] = useState<StreamsResponse | null>(null);
  const [procurandoIdiomas, setProcurandoIdiomas] = useState(false);
  const pediuIdiomas = useRef(false);
  useEffect(() => {
    if (!ajustes || aoVivo || pediuIdiomas.current || !state.item.audio) return;
    pediuIdiomas.current = true;
    setProcurandoIdiomas(true);
    get<StreamsResponse>(`/api/streams/${enc(state.type)}/${enc(state.videoId)}?limit=40`)
      .then(setFontesDoTitulo)
      .catch(() => undefined)
      .finally(() => setProcurandoIdiomas(false));
  }, [ajustes, aoVivo, state.type, state.videoId, state.item.audio]);
  // Faixas de áudio do próprio arquivo: o servidor lê com o ffprobe. Uma fonte
  // que pode ter mais de um idioma (multiáudio, dual) ou um idioma pedido que não
  // é o principal dela é conferida já no começo; as outras, depois que o vídeo
  // começa (sem atrasar o começo). Trocar de faixa passa pela conversão do
  // servidor, do mesmo ponto (o Chrome não troca a faixa de um MKV sozinho).
  const conferirCedo = !!idiomaPedido && ((state.item.langs?.length ?? 0) > 1 || !!state.item.info?.dual || idiomaPedido !== idiomaDaFonte(state.item));
  const sondou = useRef(false);
  useEffect(() => {
    if ((!tocando && !conferirCedo) || sondou.current || aoVivo || !pb.probeUrl || (pb.kind !== "http" && pb.kind !== "torrent")) return;
    // A marca fica para quando a consulta sai: o vídeo parando para carregar logo
    // no começo cancela esta espera, e a próxima volta marca de novo.
    const t = window.setTimeout(() => {
      sondou.current = true;
      get<{ picked?: number; streams: { type: string; language?: string; channels?: number; title?: string; default?: boolean }[] }>((pb.probeUrl ?? "") + idiomaNaUrl)
        .then((r) => {
          setFaixaDoServidor(r.picked ?? null);
          const lista = r.streams.filter((x) => x.type === "audio").map((x, n) => ({
            n, lingua: x.language ?? "", canais: x.channels ?? 0, titulo: x.title ?? "", padrao: !!x.default,
          }));
          setFaixasArquivo(lista);
        })
        .catch(() => undefined);
    }, conferirCedo ? 0 : mode === "transcode" ? 500 : 1500);
    return () => window.clearTimeout(t);
  }, [tocando, conferirCedo, aoVivo, pb.probeUrl, pb.kind, mode]);
  const faixaPadrao = Math.max(0, faixasArquivo.findIndex((f) => f.padrao));
  // Direto no navegador, Chrome, Edge e Firefox tocam sempre a PRIMEIRA faixa do
  // arquivo e ignoram a marcada como padrão (só o Safari a segue). Na conversão,
  // toca a que o servidor escolheu pelo idioma pedido.
  const faixaTocando = audioArquivo ?? (mode === "transcode" ? faixaDoServidor ?? faixaPadrao : apple ? faixaPadrao : 0);
  const usaFaixasDoArquivo = faixasAudio.length <= 1 && faixasArquivo.length > 1;
  const faixasDoPainel: Escolha[] = usaFaixasDoArquivo
    ? faixasArquivo.map((f) => ({ id: `a${f.n}`, titulo: tituloDaFaixa(f, f.n), detalhe: f.titulo || undefined, lingua: f.lingua }))
    : faixasAudio;
  const faixaDoPainel = usaFaixasDoArquivo ? `a${faixaTocando}` : faixaAudio;
  /** Troca a faixa de áudio do arquivo (pela conversão do servidor), do mesmo ponto; se não abrir, volta para a de antes. */
  const trocarFaixaDoArquivo = (n: number, aviso: string) => {
    if (n === faixaTocando || !pb.transcodeUrl) return false;
    faixaPendente.current = { antes: audioArquivo, modo: mode };
    setAudioArquivo(n);
    setTranscodeStart(started.current ? position() : resumeAt);
    if (mode !== "transcode") setMode("transcode");
    setToast(aviso);
    return true;
  };
  const escolherFaixaDoPainel = (id: string) => {
    if (!usaFaixasDoArquivo) { escolherFaixa(id); return; }
    const n = Number(id.slice(1));
    const outra = idiomaDaFaixa(faixasArquivo[n]?.lingua, linguaOriginal);
    if (outra && outra !== idiomaAgora && versaoGuardada(outra)) { escolherIdioma(outra); return; }
    if (trocarFaixaDoArquivo(n, `Áudio: ${tituloDaFaixa(faixasArquivo[n] ?? { lingua: "" }, n)}`)) {
      const l = idiomaDaFaixa(faixasArquivo[n]?.lingua, linguaOriginal);
      if (l) { setIdiomaAgora(l); lembrarIdioma(state.id, l); }
    }
  };

  /** As faixas de áudio que se conhece agora (do HLS ou do arquivo), com o idioma de cada uma. */
  const faixasComIdioma = (): { n: number; lingua: string; hls: boolean; titulo?: string; padrao?: boolean }[] =>
    faixasAudio.length > 1
      ? faixasAudio.map((f, i) => ({ n: i, lingua: f.lingua ?? "", hls: true, titulo: f.detalhe }))
      : faixasArquivo.map((f) => ({ n: f.n, lingua: f.lingua, hls: false, titulo: f.titulo, padrao: f.padrao }));
  /** Põe a faixa de áudio deste idioma, se o arquivo tiver uma (sem trocar de fonte). */
  const porFaixaDoIdioma = (l: string, aviso: string): boolean => {
    const faixas = faixasComIdioma();
    const certa = faixaDoIdioma(faixas, l, linguaOriginal);
    if (!certa) return false;
    if (certa.hls) {
      if (String(certa.n) !== (faixaAudio || "0")) { escolherFaixa(String(certa.n)); setToast(aviso); }
    } else if (certa.n !== faixaTocando && !trocarFaixaDoArquivo(certa.n, aviso)) return false; // sem conversão no servidor
    setIdiomaAgora(l);
    return true;
  };

  // O idioma do áudio que está tocando: o pedido; muda com a troca de faixa ou de idioma.
  const [idiomaAgora, setIdiomaAgora] = useState(idiomaPedido);
  avisoRef.current.audio = idiomaDaFaixa(faixasArquivo[faixaTocando]?.lingua, linguaOriginal) || idiomaAgora;
  avisoRef.current.original = linguaOriginal ?? "";
  // Conferir o áudio (uma vez por fonte): o arquivo diz o idioma de cada faixa.
  // Uma multiáudio começa na faixa padrão, que muitas vezes é outro idioma: aqui
  // ela passa sozinha para a pedida. E uma fonte que não tem o idioma pedido em
  // nenhuma faixa veio com o nome errado: troca por outra do mesmo idioma.
  const conferiuAudio = useRef(false);
  useEffect(() => {
    if (conferiuAudio.current || aoVivo || !idiomaPedido) return;
    if (idiomaPedido === "original" && faltaLingua && linguaBuscada === null) return; // qual é a original? já vem
    const faixas = faixasComIdioma();
    if (!faixas.length) return;
    conferiuAudio.current = true;
    const nome = rotuloDoIdioma(idiomaPedido).titulo;
    const atual = faixas.find((f) => (f.hls ? String(f.n) === (faixaAudio || "0") : f.n === faixaTocando));
    if (atual && faixaEhDoIdioma(atual.lingua, idiomaPedido, linguaOriginal) === true) return;
    if (porFaixaDoIdioma(idiomaPedido, idiomaPedido === "original" ? "Áudio original" : `Áudio em ${nome}`)) return;
    // Todas as faixas dizem o idioma e nenhuma é a pedida.
    if (!faixas.every((f) => faixaEhDoIdioma(f.lingua, idiomaPedido, linguaOriginal) === false)) return;
    idiomaErradoRef.current(nome);
  }, [faixasArquivo, faixasAudio, linguaBuscada]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A fonte não tem o idioma pedido: outra do mesmo idioma, ou de volta ao que tocava. */
  const idiomaErrado = (nome: string) => {
    const usadas = new Set([state.item.playback.url, state.voltarPara?.item.playback.url]);
    const outras = alternativas.filter((x) => !usadas.has(x.playback.url) && tocavel(x) && fonteTemIdioma(x, idiomaPedido));
    const p = started.current ? position() : resumeAt;
    if (outras.length) {
      void salvarPosicao();
      trocarNoPlayer({ ...state, resumeAt: p, item: outras[0], alternatives: alternativas.filter((x) => x !== outras[0] && x !== state.item), noMeio: true,
        aviso: `A outra versão veio sem áudio em ${nome}: trocamos por esta.` });
      return;
    }
    const volta = state.voltarPara;
    if (volta) {
      trocarNoPlayer({ ...state, resumeAt: p, item: volta.item, alternatives: volta.alternatives, voltarPara: undefined, idioma: undefined, noMeio: true,
        aviso: `Não achamos áudio em ${nome} agora: voltamos para o que estava passando.` });
      return;
    }
    setToast(`Não achamos uma versão com áudio em ${nome}: esta está em outro idioma.`);
  };
  const idiomaErradoRef = useRef(idiomaErrado);
  idiomaErradoRef.current = idiomaErrado;

  const listaDeIdiomas = useMemo(() => {
    const doServidor = idiomasDasFontes(fontesDoTitulo).filter((l) => tocavel(l.item));
    let lista: { lang: string; item: StreamItem }[];
    if (doServidor.length) lista = doServidor;
    else {
      // Antes da lista chegar: o idioma de agora e os das fontes reservas.
      const vistos = new Map<string, StreamItem>();
      if (idiomaPedido) vistos.set(idiomaPedido, state.item);
      for (const x of alternativas) {
        const l = idiomaDaFonte(x);
        if (l && !vistos.has(l) && tocavel(x)) vistos.set(l, x);
      }
      lista = [...vistos].map(([lang, item]) => ({ lang, item }));
    }
    // Os idiomas das faixas deste arquivo: trocar para eles é só trocar a faixa.
    for (const f of faixasComIdioma()) {
      const l = idiomaDaFaixa(f.lingua, linguaOriginal);
      if (l && !lista.some((x) => x.lang === l || (l === "pt-BR" && x.lang === "pt"))) lista.push({ lang: l, item: state.item });
    }
    return lista;
  }, [fontesDoTitulo, state.item, alternativas, faixasArquivo, faixasAudio, linguaOriginal]); // eslint-disable-line react-hooks/exhaustive-deps
  const idiomas: Escolha[] = aoVivo || !idiomaAgora ? [] : listaDeIdiomas.map(({ lang }) => {
    const r = rotuloDoIdioma(lang);
    return { id: lang, titulo: r.titulo, detalhe: r.detalhe === "Áudio" ? undefined : r.detalhe, lingua: lang === "original" ? "" : lang };
  });
  /** A cópia do Telegram toca cada idioma sem converter nada: é outra fonte, do mesmo arquivo. */
  const versaoGuardada = (l: string) => listaDeIdiomas.some((x) => x.lang === l && x.item !== state.item && doArquivo(x.item));
  const escolherIdioma = (l: string) => {
    if (l === idiomaAgora) return;
    const achado = listaDeIdiomas.find((x) => x.lang === l);
    if (!achado) return;
    lembrarIdioma(state.id, l);
    if (valeParaTodos(l)) {
      esquecerAquecidos();
      void patch("/api/settings", { audioLanguage: l }).catch(() => undefined);
    }
    const nome = rotuloDoIdioma(l).titulo;
    setAjustes(false);
    // O arquivo já tem esse idioma (dual, multiáudio): troca só a faixa, na hora.
    if (!versaoGuardada(l) && porFaixaDoIdioma(l, `Áudio: ${nome}`)) return;
    // Outra fonte: responde na hora (fecha o painel, avisa) e troca do mesmo
    // ponto. Se o outro idioma não abrir logo, o player volta para este (voltarPara).
    const p = position();
    setToast(`Trocando o áudio para ${nome}…`);
    void (async () => {
      await salvarPosicao();
      const reservas = (fontesDoTitulo ? alternativesFor(fontesDoTitulo, achado.item, l) : alternativas.filter((x) => x !== achado.item))
        .filter((x) => x !== state.item && x.playback.url !== state.item.playback.url);
      trocarNoPlayer({ ...state, resumeAt: p, item: achado.item, alternatives: reservas, idioma: l, voltarPara: { item: state.item, alternatives: state.alternatives, rotulo: nome }, noMeio: true });
    })();
  };

  const mudarAjustes = (parcial: Partial<AjustesPlayer>) => {
    const novo = gravarAjustes(parcial);
    setPrefs(novo);
    // Ligou o som melhor: o toque agora deixa o navegador ligar o Web Audio.
    if ((parcial.nivelar || parcial.vozes || (parcial.reforco ?? 0) > 100) && (novo.nivelar || novo.vozes || novo.reforco > 100)) {
      somMelhor.ajustar(novo.nivelar, novo.vozes, novo.reforco);
      somMelhor.ligar(videoRef.current, apple);
    }
  };
  const mudarProximoAutomatico = (v: boolean) => {
    if (settings.data) settings.setData({ ...settings.data, autoplayNextEpisode: v });
    void patch("/api/settings", { autoplayNextEpisode: v }).catch(() => undefined);
  };

  /* ───────────── controles (só interface) ───────────── */

  const mostrarControles = useCallback(() => {
    setControles(true);
    if (esconder.current) clearTimeout(esconder.current);
    esconder.current = setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused) setControles(false);
    }, ControlesTv ? 5000 : 3200);
  }, [ControlesTv]);
  useEffect(() => { mostrarControles(); return () => { if (esconder.current) clearTimeout(esconder.current); }; }, [mostrarControles]);
  useEffect(() => { if (!tocando || ajustes) setControles(true); else mostrarControles(); }, [tocando, ajustes, mostrarControles]);

  // Play/pausa no computador: um sinal no meio. No toque o próprio botão do meio troca de ícone.
  const avisar = (tipo: "play" | "pause") => { if (!toque && !ControlesTv) setSinal((s) => ({ tipo, n: (s?.n ?? 0) + 1 })); };
  useEffect(() => {
    if (!sinal) return;
    const t = setTimeout(() => setSinal(null), 650);
    return () => clearTimeout(t);
  }, [sinal]);
  /** Avançar/voltar: a lateral acende e toques seguidos somam os segundos. */
  const marcarSalto = (lado: "volta" | "avanca", s: number, origem?: { botao?: Ponto }) => {
    const agora = performance.now();
    setSalto((a) => a && a.lado === lado && agora - a.em < 900
      ? { ...a, total: a.total + s, n: a.n + 1, em: agora, botao: origem?.botao }
      : { lado, total: s, n: (a?.n ?? 0) + 1, em: agora, botao: origem?.botao });
  };
  /** O centro de um botão em frações do player (para o efeito sair dele). */
  const pontoDe = (el: HTMLElement): Ponto | undefined => {
    const R = raiz.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!R || !R.width || !R.height) return undefined;
    return { x: (r.left + r.width / 2 - R.left) / R.width, y: (r.top + r.height / 2 - R.top) / R.height };
  };
  useEffect(() => {
    if (!salto) return;
    const t = setTimeout(() => setSalto(null), 850);
    return () => clearTimeout(t);
  }, [salto]);

  const alternarPlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) { void v.play().catch(() => undefined); avisar("play"); }
    else { v.pause(); avisar("pause"); }
  }, []);

  /** Na TV, procurando um ponto na barra de tempo: o filme espera parado. */
  const [procurandoPonto, setProcurandoPonto] = useState(false);
  const procurarNaTv = useCallback((sim: boolean, tocar: boolean) => {
    const v = videoRef.current;
    setProcurandoPonto(sim);
    if (sim) v?.pause(); else if (tocar) void v?.play().catch(() => undefined);
  }, []);

  /** Pula para um ponto do título (em segundos do título inteiro); `tocar`: e sai da pausa. */
  const irPara = useCallback((alvo: number, tocar = false) => {
    const v = videoRef.current;
    if (!v) return;
    const seguir = () => { if (tocar && v.paused) void v.play().catch(() => undefined); };
    /** A conversão recomeça no quadro-chave mais perto, e a fonte nova já entra tocando. */
    const converterDe = (quer: number) => {
      const k = quer > 0 ? chaveDoSalto(indice.current, position(), quer) : 0;
      setTranscodeStart(k);
      setAtual(k);
      // Do mesmo ponto de antes ("Do início"), o endereço não muda: é preciso carregar de novo.
      if (k === transcodeStart) { if (usaHls) setTentativaHls((n) => n + 1); else setRecarga((n) => n + 1); }
    };
    const d = duration();
    const t = Math.max(0, d ? Math.min(alvo, d - 1) : alvo);
    recuo.current?.ctrl.abort();
    recuo.current = null;
    // Esperando a fonte voltar: tenta já, do ponto novo.
    if (quedas.current.ponto !== null) { quedas.current.ponto = t; setAtual(t); retomarRef.current(); return; }
    if (mode === "transcode") {
      // HLS no Safari: o que o servidor já converteu dá para pular direto.
      if (usaHls && sessao && v.seekable.length) {
        const rel = t - transcodeStart;
        if (rel >= 0 && rel < v.seekable.end(v.seekable.length - 1) - 1) {
          setAtual(t);
          if (rel >= v.currentTime || temNoBuffer(v, rel)) { v.currentTime = rel; seguir(); return; }
          // Para trás: o servidor guarda só os últimos minutos (na memória). Se
          // o trecho já saiu de lá, a conversão recomeça do ponto pedido.
          const ctrl = new AbortController();
          recuo.current = { t, ctrl };
          const limite = setTimeout(() => ctrl.abort("demorou"), 4000);
          const ir = (daqui: boolean) => {
            clearTimeout(limite);
            if (recuo.current?.ctrl !== ctrl) return; // outro salto passou na frente
            recuo.current = null;
            if (daqui) { v.currentTime = rel; seguir(); } else converterDe(t);
          };
          fetch(mediaUrl(sessao.playlist), { signal: ctrl.signal, cache: "no-store" })
            .then(async (r) => ir(r.ok && rel >= inicioGuardado(await r.text())))
            .catch(() => ir(false));
          return;
        }
      }
      converterDe(t);
    } else {
      v.currentTime = t;
      setAtual(t);
      seguir();
    }
  }, [duration, position, mode, usaHls, sessao, transcodeStart]);
  // A sessão mudou (ou a página fechou): o recuo que esperava não vale mais.
  useEffect(() => () => { const r = recuo.current; recuo.current = null; r?.ctrl.abort(); }, [sessao]);

  const pular = useCallback((s: number, origem?: { botao?: Ponto }) => {
    irPara(position() + s);
    marcarSalto(s < 0 ? "volta" : "avanca", Math.abs(s), origem);
  }, [irPara, position]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = mudo;
  }, [volume, mudo]);

  const alternarTelaCheia = useCallback(() => {
    // A tela cheia é da casca (App.tsx), que fica: o PlayerView remonta a cada
    // episódio ou fonte, e com a tela cheia nele cada troca sairia dela.
    const el = raiz.current?.closest(".player-casca") ?? raiz.current;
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

  // Janela flutuante (picture-in-picture): o vídeo continua num canto da tela.
  const pipDisponivel = useMemo(() => !ControlesTv && temPip(), [ControlesTv]);
  const [pip, setPip] = useState(false);
  /** Foi o player que abriu a janela, porque a pessoa saiu do app: ao voltar, ela fecha. */
  const pipSozinho = useRef(false);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const mudou = () => {
      const agora = emJanelaFlutuante(v);
      setPip(agora);
      if (!agora) { pipSozinho.current = false; saiuDaJanela(v); }
    };
    v.addEventListener("enterpictureinpicture", mudou);
    v.addEventListener("leavepictureinpicture", mudou);
    v.addEventListener("webkitpresentationmodechanged", mudou);
    return () => {
      v.removeEventListener("enterpictureinpicture", mudou);
      v.removeEventListener("leavepictureinpicture", mudou);
      v.removeEventListener("webkitpresentationmodechanged", mudou);
    };
  }, []);
  const alternarPip = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (emJanelaFlutuante(v)) await fecharPip(v);
      else {
        await abrirPip(v);
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      }
    } catch {
      setToast(v.readyState < 1 ? "Espere o vídeo começar para abrir a janela flutuante." : "Este vídeo não abre na janela flutuante agora.");
    }
  };
  // Saiu do app no celular ou no tablet com o vídeo tocando: tenta deixá-lo na
  // janela. Só onde o navegador permite sem um toque novo (na tela cheia, o
  // Android já faz isso sozinho).
  useEffect(() => {
    if (!toque || !pipDisponivel) return;
    const f = () => {
      const v = videoRef.current;
      if (!v) return;
      if (document.hidden) {
        if (v.paused || v.ended || !started.current || document.fullscreenElement || janelaAberta() || !noPlayer()) return;
        pipSozinho.current = true;
        void abrirPip(v).catch(() => { pipSozinho.current = false; });
      } else if (pipSozinho.current && noPlayer()) {
        pipSozinho.current = false;
        void fecharPip(v).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [toque, pipDisponivel]);

  // Transmitir para a TV (Chromecast pelo Chrome, AirPlay pelo Safari): o botão
  // só aparece quando há um aparelho na rede.
  const [transmitir, setTransmitir] = useState(false);
  useEffect(() => {
    const v = videoRef.current as (HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void }) | null;
    if (!v) return;
    let vivo = true;
    let id: number | null = null;
    if (v.remote?.watchAvailability) {
      v.remote.watchAvailability((ok) => { if (vivo) setTransmitir(ok); }).then((n) => { id = n; }).catch(() => undefined);
      return () => { vivo = false; if (id !== null) void v.remote.cancelWatchAvailability(id).catch(() => undefined); };
    }
    if (v.webkitShowPlaybackTargetPicker) {
      const f = (e: Event) => setTransmitir((e as Event & { availability?: string }).availability === "available");
      v.addEventListener("webkitplaybacktargetavailabilitychanged", f);
      return () => v.removeEventListener("webkitplaybacktargetavailabilitychanged", f);
    }
  }, [src]);
  const transmitirAgora = () => {
    const v = videoRef.current as (HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void }) | null;
    if (!v) return;
    if (v.webkitShowPlaybackTargetPicker) { v.webkitShowPlaybackTargetPicker(); return; }
    v.remote?.prompt().catch(() => setToast("Não deu para transmitir este vídeo."));
  };

  useLayoutEffect(() => {
    novoVideo();
    const montado = videoRef.current;
    return () => {
      // Roda antes de o React tirar a tela: o <video> ainda está na página.
      const v = videoRef.current ?? montado;
      if (v) entrega.current = segurarJanela(v);
    };
  }, []);

  // Tela de bloqueio, notificação, fone e os botões da janela flutuante.
  const midia = useRef<AcoesDeMidia>({ play: () => {}, pause: () => {} });
  midia.current = {
    play: () => { mexeu(); void videoRef.current?.play().catch(() => undefined); },
    pause: () => videoRef.current?.pause(),
    pular, irPara,
    proximo: () => { mexeu(); void playNext(); },
    janela: () => { const v = videoRef.current; if (v) void abrirPip(v).catch(() => undefined); },
  };
  const comMidia = !ControlesTv && pb.kind !== "youtube";
  useEffect(() => {
    if (comMidia) nomearMidia({ titulo: state.name, detalhe: rotuloEp, capa: state.poster });
    return esquecerMidia;
  }, [comMidia, state, rotuloEp]);
  const temProximo = !!proximo;
  useEffect(() => (comMidia ? ligarMidia(() => midia.current, { tempo: !aoVivo, proximo: temProximo, janela: pipDisponivel }) : undefined), [comMidia, aoVivo, temProximo, pipDisponivel]);
  const durTotal = duration();
  const marco = Math.floor(atual / 5);
  useEffect(() => { if (comMidia) posicaoDaMidia(position(), aoVivo ? 0 : durTotal, velocidadeVideo); }, [comMidia, marco, durTotal, velocidadeVideo, aoVivo, tocando, position]);

  const sair = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    goBack(voltarParaFicha(state));
  }, [state]);

  // Na TV: o que o celular pede e o que ele mostra (tv/remoto.ts).
  const naTv = useRef<PlayerDaTv | null>(null);
  naTv.current = {
    estado: () => ({
      type: state.type, id: state.id, videoId: state.videoId, nome: state.name, episodio: rotuloEp, poster: state.poster, fundo: state.fundo,
      tocando, carregando: (carregando || !started.current) && !message, posicao: started.current ? position() : state.resumeAt ?? 0, duracao: aoVivo ? 0 : duration(),
      proximo: temProximo, aoVivo, erro: message ?? undefined,
    }),
    tocar: () => { mexeu(); ligarSom(); void videoRef.current?.play().catch(() => undefined); mostrarControles(); },
    pausar: () => { videoRef.current?.pause(); mostrarControles(); },
    pular: (s) => { mexeu(); pular(s); mostrarControles(); },
    irPara: (t) => { mexeu(); irPara(t); mostrarControles(); },
    proximo: () => { mexeu(); void playNext(); },
    parar: sair,
  };
  useEffect(() => {
    if (!ControlesTv) return;
    const eu = () => naTv.current!;
    return ligarPlayerDaTv({ estado: () => eu().estado(), tocar: () => eu().tocar(), pausar: () => eu().pausar(), pular: (s) => eu().pular(s), irPara: (t) => eu().irPara(t), proximo: () => eu().proximo(), parar: () => eu().parar() });
  }, [ControlesTv]);
  useEffect(() => { if (ControlesTv) mudouNaTv(); }, [ControlesTv, tocando, carregando, message, temProximo, durTotal, rotuloEp]);

  // No celular, no tablet e no computador: um toque e o vídeo continua na TV.
  const [tvs, setTvs] = useState<TvLigada[]>([]);
  const [escolhendoTv, setEscolhendoTv] = useState(false);
  const [enviando, setEnviando] = useState<string | null>(null);
  const comTv = !ControlesTv && pb.kind !== "youtube" && daParaMandar(state);
  useEffect(() => { if (comTv) void tvsLigadas().then(setTvs, () => undefined); }, [comTv]);
  const enviarParaTv = async (tv: TvLigada) => {
    if (enviando) return;
    setEnviando(tv.id);
    const p = started.current ? position() : resumeAt;
    const play: PlayState = { ...state, idioma: idiomaAgora || state.idioma, linguaOriginal, next: proximo };
    try {
      await salvarPosicao(); // antes da TV: ela é quem conta daqui para a frente
      if (!(await mandarParaTv(tv.id, play, p))) throw new Error("sem resposta");
      videoRef.current?.pause();
      controlar({ tv: { id: tv.id, name: tv.name }, play: { ...play, resumeAt: p }, aberto: true, desde: Date.now() });
      sair();
    } catch {
      setEnviando(null);
      setToast(`${tv.name} não respondeu. Confira se o Vision está aberto nela e tente de novo.`);
    }
  };
  /** Uma TV só, e livre: vai na hora. Senão, a pessoa escolhe (ou lê como fazer). */
  const verNaTv = async () => {
    if (enviando) return;
    const lista = await tvsLigadas().catch(() => tvs);
    setTvs(lista);
    if (lista.length === 1 && (!lista[0].state || lista[0].state.id === state.id)) void enviarParaTv(lista[0]);
    else setEscolhendoTv(true);
  };

  // Teclado (notebook): espaço/K, setas, M, F, Esc.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!noPlayer()) return; // tocando na janela flutuante: o teclado é da tela onde a pessoa está
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      if (e.key === " " || e.key === "k" || e.key === "K") { e.preventDefault(); alternarPlay(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); pular(-pulo); }
      else if (e.key === "ArrowRight") { e.preventDefault(); pular(pulo); }
      else if (e.key === "m" || e.key === "M") setMudo((m) => !m);
      else if (e.key === "f" || e.key === "F") alternarTelaCheia();
      else if (e.key === "Escape" && !document.fullscreenElement) { e.preventDefault(); if (ajustes) setAjustes(false); else sair(); }
      else return;
      mostrarControles();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [alternarPlay, pular, pulo, alternarTelaCheia, sair, ajustes, mostrarControles]);

  // Depois de tudo o que o player ainda conta ao sair (os efeitos se desfazem nesta ordem).
  useEffect(() => () => devolverPerfil(emprestimo), [emprestimo]);

  const tirarDoMudo = () => {
    const v = videoRef.current;
    if (v) { v.muted = false; setMudo(false); void v.play().catch(() => undefined); }
    setSemSom(false);
  };

  const total = duration();
  // Com o dedo (ou o mouse) segurando a barra, os controles não somem por tempo.
  const controlesNaTela = controles || segurando;
  // Sugestões: só filmes e séries; a lista vem perto do fim (para o painel do fim abrir cheio).
  const comSugestoes = !aoVivo && ["movie", "series", "anime"].includes(state.type);
  const itensSugeridos = useSugestoes(state.type, state.id, comSugestoes && (!!sugestoes || (total > 0 && atual / total > 0.8)));
  const fecharSugestoes = useCallback(() => setSugestoes(false), []);
  const escolherSugestao = (m: MetaPreview) => {
    aquecer(m.type, m.id, { ano: m.releaseInfo });
    lembrarPrevia(m);
    void Promise.race([report(true), new Promise<void>((r) => setTimeout(r, 1500))]).then(() => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      replaceRoute(rotaFicha(m.type, m.id));
    });
  };
  const mostrado = atual;
  const ePlayerYoutube = pb.kind === "youtube" && !!pb.embedUrl;

  /**
   * Toque: um toque mostra/esconde os controles; dois toques rápidos numa
   * lateral avançam ou voltam (e, logo em seguida, cada toque a mais soma).
   */
  const toques = useRef<{ em: number; lado: number; timer: number; sequencia: number }>({ em: 0, lado: 0, timer: 0, sequencia: 0 });
  const aoClicarTela = (e?: React.MouseEvent) => {
    if (ajustes) { setAjustes(false); return; }
    if (toque) {
      const r = raiz.current?.getBoundingClientRect();
      const fx = e && r ? (e.clientX - r.left) / r.width : 0.5;
      const lado = aoVivo || ePlayerYoutube ? 0 : fx < 0.36 ? -1 : fx > 0.64 ? 1 : 0;
      const t = toques.current;
      const agora = performance.now();
      const alternar = () => { if (controles) setControles(false); else mostrarControles(); };
      if (lado && t.lado === lado && agora < t.sequencia) {
        pular(lado * pulo);
        t.sequencia = agora + 700;
        return;
      }
      if (lado && t.lado === lado && agora - t.em < 300) {
        window.clearTimeout(t.timer);
        pular(lado * pulo);
        t.sequencia = agora + 700;
        t.em = 0;
        return;
      }
      t.em = agora;
      t.lado = lado;
      window.clearTimeout(t.timer);
      if (lado) t.timer = window.setTimeout(alternar, 260);
      else alternar();
      return;
    }
    alternarPlay();
    mostrarControles();
  };
  useEffect(() => () => window.clearTimeout(toques.current.timer), []);

  /**
   * O filme tem reserva para a miniatura usar a internet: pelo menos 8 s já
   * carregados. Só para abrir a fonte dela (`soAbrir`) basta ele estar tocando há
   * 3 s e o navegador calcular que segue sem parar: no começo o Chrome conta uns
   * 2 s de reserva, mesmo já tendo baixado bem mais.
   */
  const folgaDoFilme = useCallback((soAbrir?: boolean) => {
    const v = videoRef.current;
    if (!v || v.seeking || v.readyState < 3) return false;
    if (soAbrir && v.readyState === 4 && !v.currentSrc.startsWith("blob:")) {
      for (let i = 0; i < v.played.length; i++) {
        if (v.played.end(i) >= v.currentTime - 0.5 && v.played.start(i) <= v.currentTime - 3) return true;
      }
    }
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime && v.buffered.end(i) >= Math.min(v.currentTime + 8, (v.duration || Infinity) - 1)) return true;
    }
    return false;
  }, []);
  /** A miniatura da barra: a mesma fonte, num segundo vídeo mudo (o arquivo inteiro, mesmo convertendo o som). */
  const previa = useMemo<FontePrevia | null>(() => {
    // A TV tem um decodificador de vídeo só: a miniatura parava o filme.
    if (aoVivo || pb.kind === "youtube" || ControlesTv) return null;
    const base = viaServidor && pb.proxyUrl ? pb.proxyUrl : pb.url;
    if (!base) return null;
    if (pb.kind === "hls") return { src: mediaUrl(base), tipo: "hls", cors: isApiUrl(mediaUrl(base)) };
    if (pb.kind !== "http" && pb.kind !== "torrent") return null;
    // Safari não abre MKV/AVI: sem miniatura (o tempo continua aparecendo).
    if (apple && !pb.webReady) return null;
    const src = mediaUrl(base) + (pb.kind === "torrent" ? "&preview=1" : "");
    return { src, tipo: "progressivo", cors: isApiUrl(src), sonda: pb.probeUrl, poupar: pb.kind === "torrent" };
  }, [aoVivo, pb, viaServidor, apple, ControlesTv]);

  const textoCarregando = (() => {
    if (state.voltarPara && !started.current && !preparando && !(pb.kind === "torrent" && fontes)) return `Trocando para ${state.voltarPara.rotulo}…`;
    if (!fontes) {
      if (lento) return "Sua internet está lenta. Carregando o vídeo…";
      return preparando || !started.current ? "Preparando o vídeo…" : undefined;
    }
    if (pb.kind === "torrent" && !started.current) {
      if (!torrent || !torrent.hasMetadata) return torrent?.peers ? `Conectando ao torrent · ${torrent.peers} peers` : "Conectando ao torrent…";
      const base = `${torrent.activePeers || torrent.peers} peers${torrent.downloadSpeed > 0 ? ` · ${velocidade(torrent.downloadSpeed)}` : ""}`;
      return preparando ? `Preparando o vídeo · ${base}` : `Baixando o início · ${base}`;
    }
    if (preparando) return "Preparando o vídeo…";
    return undefined;
  })();
  const subtitulo = rotuloEp ?? (fontes
    ? [state.item.addon.name, state.item.info.quality].filter(Boolean).join(" · ")
    : state.item.label ?? "");

  return (
    <div className="movie-player-overlay" data-tv-janela={ControlesTv ? "" : undefined}>
      <div className="movie-player-container">
        <div
          ref={raiz}
          className={`movie-player${sugestoes ? " com-sugestoes" : ""}${telaCheia ? " fullscreen" : ""}${controlesNaTela || carregando ? " com-controles" : " hide-cursor"}${toque ? " toque" : ""}${segurando ? " segurando-barra" : ""}`}
          onPointerMove={(e) => { if (e.pointerType === "mouse") mostrarControles(); }}
          onPointerDown={ligarSom}
          onClick={ePlayerYoutube ? undefined : (e) => aoClicarTela(e)}
        >
          <FiltrosDeNitidez />
          <div className="video-container">
            {ePlayerYoutube ? (
              <iframe className="movie-video vs-player-youtube" src={pb.embedUrl} allow="autoplay; encrypted-media; fullscreen" allowFullScreen title={state.name} />
            ) : (
              <video
                ref={videoRef}
                className={`movie-video tela-${prefs.modoTela.replace(":", "x")}`}
                autoPlay
                playsInline
                // Only ask for CORS when the media comes from the Vision API (tracks
                // need it when the API is on another origin); third-party CDNs
                // usually send no CORS headers and would refuse to play.
                crossOrigin={isApiUrl(src) ? "anonymous" : undefined}
                style={{ filter: filtroDaImagem(prefs, !apple) }}
                onLoadedMetadata={() => { onLoadedMetadata(); lerFaixasNativas(); }}
                onTimeUpdate={() => {
                  onStarted();
                  contarTocado(videoRef.current?.currentTime ?? 0);
                  void report();
                  setAtual(position());
                }}
                onProgress={(e) => {
                  const v = e.currentTarget;
                  if (v.buffered.length && isFinite(v.duration) && v.duration > 0) setCarregado((v.buffered.end(v.buffered.length - 1) / v.duration) * 100);
                }}
                onPlay={() => {
                  setTocando(true);
                  // "Ainda está assistindo?" com o vídeo na janela: o play dela é o sim.
                  if (perguntando && emJanelaFlutuante(videoRef.current)) void playNext();
                  setPerguntando(false);
                }}
                onPause={(e) => {
                  // Pausar pelo fone, pela tela de bloqueio ou pela tela cheia do iPhone
                  // também é mexer (no fim do vídeo quem pausa é o navegador).
                  if (!e.currentTarget.ended) mexeu();
                  setTocando(false);
                  void report(true);
                }}
                onWaiting={() => setCarregando(true)}
                onPlaying={() => { setCarregando(false); setTocando(true); fecharAbertura(); faixaPendente.current = null; if (videoRef.current) void assumirJanela(videoRef.current); }}
                onCanPlay={() => setCarregando(false)}
                onVolumeChange={(e) => { setVolume(e.currentTarget.volume); setMudo(e.currentTarget.muted); }}
                onError={onError}
                onEnded={onEnded}
              >
                {!LegendaTv && legendas.map((l) => (
                  <track key={l.id} kind="subtitles" src={mediaUrl(l.s.vttUrl)} srcLang={l.s.lang} label={l.id} onLoad={ajustarFalas} />
                ))}
              </video>
            )}
          </div>

          {sinal && (
            <div key={sinal.n} className={`player-sinal ${sinal.tipo}`} aria-hidden="true">
              <span className="player-sinal-bola">
                {sinal.tipo === "pause" && <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2" /><rect x="13.9" y="5" width="3.6" height="14" rx="1.2" /></svg>}
                {sinal.tipo === "play" && <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.3v13.4a.9.9 0 0 0 1.4.8l10.4-6.7a.9.9 0 0 0 0-1.6L9.4 4.5A.9.9 0 0 0 8 5.3z" /></svg>}
              </span>
            </div>
          )}
          {salto && <SaltoLateral salto={salto} />}
          {pip && (
            // O toque aqui não chega ao player atrás, que pausaria o vídeo.
            <div className="pv-janela" role="status" aria-live="polite" onClick={(e) => e.stopPropagation()}>
              {(state.fundo || state.poster) && <img className="pv-janela-fundo" src={state.fundo || state.poster} alt="" referrerPolicy="no-referrer" decoding="async" />}
              <div className="pv-janela-miolo">
                <span className="pv-janela-icone" aria-hidden="true">
                  <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="9" width="38" height="28" rx="5" /><rect className="pv-janela-mini" x="24" y="22" width="15" height="11" rx="2.5" fill="currentColor" stroke="none" /></svg>
                </span>
                <strong>Tocando na janela flutuante</strong>
                <p>{toque ? "Pode navegar pelo Vision ou abrir outro aplicativo" : "Pode navegar pelo Vision à vontade"}: o vídeo continua no cantinho da tela.</p>
                <div className="pv-janela-botoes">
                  <button type="button" className="pv-janela-btn claro" onClick={sair}>Explorar o catálogo</button>
                  <button type="button" className="pv-janela-btn" onClick={() => void alternarPip()}>Trazer de volta</button>
                </div>
              </div>
            </div>
          )}
          {sugestoes && <SugestoesDoPlayer itens={itensSugeridos && itensSugeridos.filter((m) => m.id !== state.id && m.name !== state.name)} fim={sugestoes === "fim"} aoFechar={fecharSugestoes} aoEscolher={escolherSugestao} />}

          {abertura !== "nao" && !ePlayerYoutube && (
            <div className={`pv-abertura${abertura === "saindo" ? " saindo" : ""}`} role="status" aria-live="polite" aria-label={textoCarregando || "Abrindo o vídeo"}>
              {(state.fundo || state.poster) && <img className="pv-abertura-fundo" src={state.fundo || state.poster} alt="" referrerPolicy="no-referrer" decoding="async" />}
              <div className="pv-abertura-veu" />
              <div className="pv-abertura-miolo">
                <LogoTitulo className="pv-abertura-logo" src={state.logo} alt={state.name} senao={<strong className="pv-abertura-nome">{state.name}</strong>} />
                {rotuloEp && <span className="pv-abertura-ep">{rotuloEp}</span>}
                {!message && <span className="pv-abertura-linha"><i /></span>}
                {!message && textoCarregando && <span className="pv-abertura-texto">{textoCarregando}</span>}
              </div>
            </div>
          )}
          {carregando && abertura === "nao" && !message && !ePlayerYoutube && (
            <div className="pv-espera" role="status" aria-live="polite" aria-label={textoCarregando || "Carregando"}>
              <span className="pv-anel" />
              {textoCarregando && <span className="pv-espera-texto">{textoCarregando}</span>}
            </div>
          )}

          {semSom && (
            <button className="vs-player-som" data-tv-fora="" onClick={(e) => { e.stopPropagation(); tirarDoMudo(); }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" /><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.6 7.6 0 0 1 0 10.8" />
              </svg>
              Ativar o som
            </button>
          )}

          {offline && (
            <div className="vs-player-offline" role="status" onClick={(e) => e.stopPropagation()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 8.8a15 15 0 0 1 20 0M5.5 12.4a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0" /><path d="M12 20h.01M3 3l18 18" />
              </svg>
              <span>Sem internet. O vídeo continua sozinho quando a conexão voltar.</span>
            </div>
          )}

          {lento && maisLeve && !offline && !ControlesTv && (
            <div className="vs-player-lento" role="status" onClick={(e) => e.stopPropagation()}>
              <span>Sua internet está lenta.</span>
              <button onClick={() => void usarMaisLeve()}>Trocar para {maisLeve.label?.split(" · ")[0] || "uma versão mais leve"}</button>
            </div>
          )}

          {(message || (mode === "transcode" && probeWarning && fontes)) && (
            <div className="vs-player-aviso" role="status" onClick={(e) => e.stopPropagation()}>
              {message && <p>{message}</p>}
              {mode === "transcode" && probeWarning && fontes && <p>{probeWarning}</p>}
            </div>
          )}

          {ended && proximo && !settings.data?.autoplayNextEpisode && (
            <div className="next-episode-overlay" data-tv-janela="" onClick={(e) => e.stopPropagation()}>
              <div className="next-episode-card">
                <div className="next-episode-info">
                  <span className="next-label">Próximo episódio</span>
                  <h4>{rotuloProximo}</h4>
                </div>
                <button className="next-episode-btn" onClick={playNext} autoFocus>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
                  <span>Reproduzir</span>
                </button>
              </div>
            </div>
          )}
          {perguntando && proximo && (
            <AindaAssistindo
              nome={state.name}
              logo={state.logo}
              fundo={state.fundo || state.poster}
              proximo={rotuloProximo ?? proximo.label}
              aoContinuar={() => { setPerguntando(false); void playNext(); }}
              aoParar={sair}
            />
          )}
          {ended && !proximo && sugestoes !== "fim" && (
            <div className="vs-player-aviso fim" role="status" onClick={(e) => e.stopPropagation()}>
              <p>Fim. O progresso foi salvo na sua lista.</p>
            </div>
          )}

          {LegendaTv && legendaNaTela && !aoVivo && (
            <LegendaTv video={videoRef} endereco={mediaUrl(legendaNaTela.s.vttUrl)} atraso={atrasoLegenda - inicioDaFonte} estilo={prefs.legenda} escala={subtitleSize / 100} sobe={controles && !ajustes} aoLado={!!ajustes} oculta={procurandoPonto} />
          )}
          {ControlesTv && (
            <ControlesTv
              titulo={state.name} logo={state.logo} subtitulo={rotuloEp} abrindo={abertura !== "nao" && !message}
              visivel={controles} mostrar={mostrarControles} esconder={() => setControles(false)}
              ocupado={!!ajustes || !!sugestoes || perguntando || (ended && !!proximo && !settings.data?.autoplayNextEpisode)}
              tocando={tocando} aoVivo={aoVivo} atual={mostrado} total={total} carregado={mode === "direct" ? carregado : 0} velocidade={velocidadeVideo} passo={pulo}
              irPara={irPara} alternar={() => { ligarSom(); alternarPlay(); }} mudo={semSom} ligarSom={tirarDoMudo}
              sonda={aoVivo ? undefined : pb.probeUrl} poupar={pb.kind === "torrent"} aoProcurar={procurarNaTv}
              proximo={rotuloProximo} aoProximo={() => void playNext()}
              audio={!aoVivo && (idiomas.length > 1 || faixasDoPainel.length > 1) ? (faixasDoPainel.length > 1 ? faixasDoPainel.find((f) => f.id === faixaDoPainel)?.titulo : undefined) ?? idiomas.find((x) => x.id === idiomaAgora)?.titulo : undefined}
              legenda={subtitle ? legendaNaTela?.titulo ?? "Ligadas" : legendas.length ? "Desligadas" : undefined}
              comServidores={!aoVivo && servidores.length > 1} leve={lento && maisLeve && !offline ? maisLeve.label?.split(" · ")[0] || "uma versão mais leve" : undefined} aoLeve={() => void usarMaisLeve()}
              abrir={abrirAjustes} aoSugestoes={comSugestoes ? () => setSugestoes("botao") : undefined} sair={sair}
            />
          )}
          {!ControlesTv && <div className={`player-controls${controlesNaTela || carregando || ajustes || ePlayerYoutube ? " visible" : ""}${ePlayerYoutube ? " so-topo" : ""}`}
            onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) aoClicarTela(e); }}>
            <div className="controls-top">
              <button className="control-btn back-btn" onClick={sair} title="Voltar (Esc)" aria-label="Voltar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
              </button>
              <div className="movie-title-bar">
                <h2>{state.name}</h2>
                {subtitulo && <span className="movie-category">{subtitulo}</span>}
              </div>
              <div className="top-actions">
                {comSugestoes && (
                  <button className="control-btn pv-botao-sugestoes" onClick={(e) => { e.stopPropagation(); setSugestoes("botao"); }} title="Mais títulos" aria-label="Mais títulos parecidos">
                    <IconeMaisTitulos /><span>Mais títulos</span>
                  </button>
                )}
                {pipDisponivel && toque && !ePlayerYoutube && (
                  <button className={`control-btn${pip ? " active" : ""}`} onClick={(e) => { e.stopPropagation(); void alternarPip(); }} title="Janela flutuante" aria-label="Janela flutuante">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><rect x="12" y="11.5" width="7" height="5.5" rx="1" fill="currentColor" stroke="none" /></svg>
                  </button>
                )}
                {(comTv || (transmitir && !ePlayerYoutube)) && (
                  <button className={`control-btn${tvs.length ? " active" : ""}`} disabled={!!enviando} onClick={(e) => { e.stopPropagation(); if (comTv) void verNaTv(); else transmitirAgora(); }} title="Assistir na TV" aria-label="Assistir na TV">
                    <IconeNaTv />
                  </button>
                )}
              </div>
            </div>

            {toque && !ePlayerYoutube && !aoVivo && (
              <div className="controles-centro">
                <button className="centro-btn" onClick={(e) => { e.stopPropagation(); girarIcone(e.currentTarget, -1); pular(-pulo, { botao: pontoDe(e.currentTarget) }); mostrarControles(); }} aria-label={`Voltar ${pulo} segundos`}>
                  <IconePulo sentido={-1} segundos={pulo} />
                </button>
                <button className={`centro-btn centro-play${carregando ? " carregando" : ""}`} onClick={(e) => { e.stopPropagation(); alternarPlay(); mostrarControles(); }}
                  aria-label={tocando ? "Pausar" : "Reproduzir"}>
                  {tocando
                    ? <svg key="pausa" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
                    : <svg key="play" viewBox="0 0 24 24" fill="currentColor"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>}
                </button>
                <button className="centro-btn" onClick={(e) => { e.stopPropagation(); girarIcone(e.currentTarget, 1); pular(pulo, { botao: pontoDe(e.currentTarget) }); mostrarControles(); }} aria-label={`Avançar ${pulo} segundos`}>
                  <IconePulo sentido={1} segundos={pulo} />
                </button>
              </div>
            )}

            {!ePlayerYoutube && (
              <div className="controls-bottom" onClick={(e) => e.stopPropagation()}>
                {aoVivo ? <div className="vs-player-aovivo"><span><i /> AO VIVO</span></div> : (
                  <BarraDeTempo total={total} atual={atual} carregado={mode === "direct" ? carregado : 0}
                    aoIrPara={irPara} aoSegurar={(sim) => { setSegurando(sim); mostrarControles(); }} previa={previa} folga={folgaDoFilme} />
                )}

                <div className="controls-row">
                  <div className="controls-left">
                    <button className="control-btn" onClick={alternarPlay} title={tocando ? "Pausar (K)" : "Reproduzir (K)"}>
                      {tocando
                        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="6.5" y="5" width="3.5" height="14" rx="1" /><rect x="14" y="5" width="3.5" height="14" rx="1" /></svg>
                        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z" /></svg>}
                    </button>
                    {!toque && (
                      <>
                        {!aoVivo && <><button className="control-btn control-pulo" onClick={(e) => { girarIcone(e.currentTarget, -1); pular(-pulo); }} title={`Voltar ${pulo}s (←)`}>
                          <IconePulo sentido={-1} segundos={pulo} traco={1.6} />
                        </button>
                        <button className="control-btn control-pulo" onClick={(e) => { girarIcone(e.currentTarget, 1); pular(pulo); }} title={`Avançar ${pulo}s (→)`}>
                          <IconePulo sentido={1} segundos={pulo} traco={1.6} />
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
                      {aoVivo ? <span className="time-display vs-tempo-aovivo">{fontes ? `Ao vivo · ${state.item.addon.name}` : "Ao vivo"}</span> : <span className="time-display">{tempo(mostrado)} / {tempo(total)}</span>}
                      {fontes && (state.item.info.quality || mode === "transcode") && (
                        <span className="video-resolution">{[state.item.info.quality, mode === "transcode" ? "transcodificado" : ""].filter(Boolean).join(" · ")}</span>
                      )}
                    </div>
                  </div>

                  <div className="controls-right">
                    {proximo && (
                      <button className="control-btn next-ep-btn" onClick={playNext} title={`Próximo: ${rotuloProximo}`}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></svg>
                      </button>
                    )}
                    {pipDisponivel && !toque && (
                      <button className={`control-btn${pip ? " active" : ""}`} onClick={() => void alternarPip()} title="Janela flutuante" aria-label="Janela flutuante">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><rect x="12" y="11.5" width="7" height="5.5" rx="1" fill="currentColor" stroke="none" /></svg>
                      </button>
                    )}
                    {!aoVivo && servidores.length > 1 && (
                      <button className={`control-btn botao-servidores${ajustes === "servidor" ? " active" : ""}`} onClick={() => abrirAjustes("servidor")}
                        title="Servidores: se travar, troque e continue do mesmo ponto" aria-label="Servidores" aria-expanded={ajustes === "servidor"}>
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 19.5a5 5 0 0 1-.9-9.9A6.5 6.5 0 0 1 18.6 8.4 5.6 5.6 0 0 1 17.5 19.5z" /></svg>
                      </button>
                    )}
                    <button className={`control-btn botao-legendas${ajustes === "legendas" ? " active" : ""}${subtitle ? " ligada" : ""}`} onClick={() => abrirAjustes("legendas")}
                      title={subtitle ? "Legendas: ligadas" : "Legendas"} aria-label="Legendas" aria-expanded={ajustes === "legendas"}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2.5" y="4.5" width="19" height="15" rx="2.2" fill={subtitle ? "currentColor" : "none"} />
                        <path d="M6.5 12.5h4M13 12.5h4.5M6.5 15.5h7M15.5 15.5h2" stroke={subtitle ? "#000" : "currentColor"} />
                      </svg>
                    </button>
                    <button className={`control-btn ajustes-btn${ajustes && ajustes !== "servidor" && ajustes !== "legendas" ? " active" : ""}`} onClick={() => abrirAjustes("inicio")}
                      title="Ajustes do vídeo: qualidade, áudio, legendas, imagem e som" aria-label="Ajustes do vídeo" aria-expanded={!!ajustes}>
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.14 12.94a7.4 7.4 0 0 0 .06-.94 7.4 7.4 0 0 0-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.62l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7 7 0 0 0-1.62-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.49.42l-.36 2.54a7.2 7.2 0 0 0-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.68 8.86a.5.5 0 0 0 .12.62l2.03 1.58a7.6 7.6 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.62l1.92 3.32a.5.5 0 0 0 .6.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54a.5.5 0 0 0 .5.42h3.84a.5.5 0 0 0 .49-.42l.36-2.54a7.2 7.2 0 0 0 1.62-.94l2.39.96a.5.5 0 0 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.62zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z" /></svg>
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
          </div>}

          {ajustes && (
            <AjustesDoPlayer
              key={ajustes}
              paginaInicial={ajustes}
              aoFechar={() => setAjustes(false)}
              aoVivo={aoVivo}
              titulo={state.name}
              subtitulo={rotuloEp}
              servidores={servidores}
              servidor="atual"
              aoEscolherServidor={escolherServidor}
              timer={timer}
              aoMudarTimer={setTimer}
              resolucao={videoRef.current?.videoHeight ? `${videoRef.current.videoHeight}p` : null}
              qualidades={qualidades}
              qualidade={qualidadeAtual}
              aoEscolherQualidade={escolherQualidade}
              idiomas={idiomas}
              idioma={idiomaAgora}
              aoEscolherIdioma={escolherIdioma}
              procurandoIdiomas={procurandoIdiomas}
              faixas={faixasDoPainel}
              faixa={faixaDoPainel}
              aoEscolherFaixa={escolherFaixaDoPainel}
              faixasTravadas={usaFaixasDoArquivo && !pb.transcodeUrl ? "Para trocar a faixa deste vídeo, o servidor precisa do ffmpeg." : undefined}
              legendas={legendas}
              legenda={subtitle}
              aoEscolherLegenda={setSubtitle}
              procurandoLegendas={subs.loading}
              atrasoLegenda={atrasoLegenda}
              aoMudarAtrasoLegenda={setAtrasoLegenda}
              velocidade={velocidadeVideo}
              aoMudarVelocidade={setVelocidadeVideo}
              ajustes={prefs}
              aoMudarAjustes={mudarAjustes}
              somDisponivel={somMelhor.podeTratar(videoRef.current, apple)}
              proximo={rotuloProximo ?? null}
              proximoAutomatico={!!settings.data?.autoplayNextEpisode}
              aoMudarProximoAutomatico={mudarProximoAutomatico}
              aoTocarProximo={() => void playNext()}
              extraSuperAdmin={fontes ? (
                <>
                  {pb.transcodeUrl && pb.kind !== "hls" && (
                    <>
                      <h4 className="pa-sub">Modo (só super admin)</h4>
                      <div className="pa-chips">
                        <button type="button" className={`pa-chip${mode === "direct" ? " ativa" : ""}`} onClick={() => { if (mode !== "direct") { pularAoCarregar.current = position(); setTranscodeStart(0); setMode("direct"); } }}>Direta</button>
                        <button type="button" className={`pa-chip${mode === "transcode" ? " ativa" : ""}`} onClick={() => { if (mode !== "transcode") { setTranscodeStart(position()); setMode("transcode"); } }}>Transcodificada (ffmpeg)</button>
                      </div>
                      <p className="pa-aviso">Use a transcodificação quando o vídeo não aparece ou fica sem som neste navegador.</p>
                    </>
                  )}
                  <h4 className="pa-sub">Fonte (só super admin)</h4>
                  <p className="pa-aviso pa-aviso-topo">
                    {state.item.addon.name}{state.item.info.quality ? ` · ${state.item.info.quality}` : ""}{state.item.p2p ? " · P2P" : ""} · {pb.kind}
                    {pb.kind === "torrent" && ` · ${pb.infoHash}`}
                  </p>
                  {pb.url && (
                    <div className="pa-chips">
                      <button type="button" className="pa-chip" onClick={async () => (await copyText(absoluteUrl(pb.url))) && setToast("Link copiado — abra no VLC/mpv")}>Copiar link (VLC)</button>
                    </div>
                  )}
                  {mode === "transcode" && probeWarning && <p className="pa-aviso">{probeWarning}</p>}
                </>
              ) : undefined}
            />
          )}
        </div>
      </div>
      {escolhendoTv && <EscolherTv tvs={tvs} enviando={enviando} aoEscolher={(t) => void enviarParaTv(t)} outros={transmitir ? () => { setEscolhendoTv(false); transmitirAgora(); } : undefined} aoFechar={() => setEscolhendoTv(false)} />}
      <Toast message={enviando && !escolhendoTv ? "Passando para a TV…" : toast} onDone={() => setToast(null)} />
    </div>
  );
}

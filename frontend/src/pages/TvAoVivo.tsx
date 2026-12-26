/**
 * TV ao vivo no layout do Ovion: o vídeo ocupa a tela (no celular, fica no
 * alto e a lista rola embaixo), o painel de canais de vidro ao lado com a
 * busca, as categorias, os favoritos e o que passa agora em cada canal, a
 * faixa do programa no alto do vídeo e a barra de controles de vidro embaixo.
 * O Guia abre a grade de programação por cima de tudo.
 *
 * Os dados são os mesmos de antes, das mesmas rotas: /api/tv/channels (as
 * categorias, com o que passa agora, e os países), /api/tv/guide (a programação),
 * /api/search (a busca) e /api/streams (as fontes de cada canal, com a troca
 * automática de lib/aoVivo). Favoritos e o último canal ficam no aparelho.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { enc, errorMessage, get, veFontes } from "../api";
import { BandeiraPais } from "../components/bandeiras/BandeiraPais";
import { EsqueletoLinhas } from "../components/Carregando";
import { GradeProgramacao, LogoCanal, corDe, hora, progresso, useAgora } from "../components/GuiaTv";
import { BotaoAviso, ListaJogos } from "../components/Sino";
import { Tela } from "../components/shell/Tela";
import { useClasseDaPagina, useDeitado, useEhCelular } from "../components/tela";
import { Trilho } from "../components/Trilho";
import { ErrorBox, useLoad } from "../components/ui";
import { pausarClima } from "../epoca/efeitos";
import { aquecerAoParar, aquecerCanal, buscarFontes, carregarHls, legendaDoCanal, naoAquecer, PAIS, paisDoCanal, paisDoFiltro, pilulaDe, queTocamAqui, semGuia, tentativasDe, tocarAoVivo, type CanalNoYoutube, type Fase, type Tentativa } from "../lib/aoVivo";
import { encerrarJanela } from "../lib/janelaFlutuante";
import { idAtivo } from "../perfis/perfis";
import { replaceRoute, withQuery, type Route } from "../router";
import { VideoDoTrailer, type ControleDoTrailer } from "../trailer/VideoDoTrailer";
import type { MetaPreview, TvChannelsResponse, TvCountry, TvProgram } from "../types";
import { startPlayback } from "./Detail";
import { pecasDaTv } from "../tv/pecas";
import { youtubeAqui } from "../tv/youtube";
import "../styles/tv-ovion.css";

/** Um canal da lista (das categorias, com o que passa agora) ou da busca (sem guia). */
export type Canal = MetaPreview & { category?: string; now?: TvProgram; next?: TvProgram };

interface Grupo { id: string; nome: string; canais: Canal[]; total?: number; inicio?: number; pais?: string }

/** Os canais de uma categoria ou de um país. Os que só passam no YouTube vêm onde ele toca. */
const pedirCanais = (filtro: string, limit: number, skip = 0) =>
  get<TvChannelsResponse>(withQuery("/api/tv/channels", { [filtro.startsWith(PAIS) ? "country" : "category"]: filtro ? paisDoFiltro(filtro) || filtro : undefined, limit, skip: skip || undefined, youtube: youtubeAqui() === "nao" ? undefined : 1 }));


const chave = (c: { type: string; id: string }) => `${c.type}/${c.id}`;
const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/* ───────────── O que fica no aparelho ───────────── */

const chaveFavoritos = () => `vision.tv.favoritos.${idAtivo()}`;
const CHAVE_ULTIMO = "vision.tv.ultimo";
const CHAVE_VOLUME = "vision.tv.volume";

function ler<T>(k: string, padrao: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch {
    return padrao;
  }
}
function gravar(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* armazenamento cheio ou bloqueado */
  }
}
/** O canal sem o guia (que envelhece): só o que precisa para achar e tocar de novo. */
const enxuto = (c: Canal): Canal => ({ id: c.id, type: c.type, name: c.name, logo: c.logo, poster: c.poster, category: c.category, genres: c.genres?.slice(0, 3), description: paisDoCanal(c) && c.description });

/** O canal que vem no endereço (o toque no aviso de um jogo). */
function canalDoEndereco(q: URLSearchParams): Canal | null {
  const id = q.get("canal");
  return id ? { id, type: q.get("tipo") || "tv", name: q.get("nome") || "Canal" } as Canal : null;
}

/** O programa no ar agora (e o seguinte), com o relógio de quem assiste. */
function noArAgora(c: Canal, agora: number): { atual?: TvProgram; seguinte?: TvProgram } {
  if (c.now && Date.parse(c.now.end) > agora) return { atual: Date.parse(c.now.start) <= agora ? c.now : undefined, seguinte: c.next };
  if (c.next && Date.parse(c.next.start) <= agora && Date.parse(c.next.end) > agora) return { atual: c.next };
  return {};
}

const duracao = (p: TvProgram) => {
  const min = Math.round((Date.parse(p.end) - Date.parse(p.start)) / 60_000);
  if (!(min > 0)) return "";
  return min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}` : `${min} min`;
};

/* ───────────── Ícones ───────────── */

const Icone = ({ children, cheio = false }: { children: ReactNode; cheio?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={cheio ? "currentColor" : "none"} stroke={cheio ? "none" : "currentColor"} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const IconeCanais = () => <Icone><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M13 9h5M13 13h5M13 17h3" /></Icone>;
const IconeAnterior = () => <Icone><path d="M17.5 6v12L9 12l8.5-6z" /><path d="M6.5 6v12" /></Icone>;
const IconeProximo = () => <Icone><path d="M6.5 6v12L15 12 6.5 6z" /><path d="M17.5 6v12" /></Icone>;
const IconeGuia = () => <Icone><rect x="3" y="4" width="18" height="17" rx="2.5" /><path d="M3 9h18M8 2.5v3M16 2.5v3M7 13h4M7 17h7" /></Icone>;
const IconeTelaCheia = ({ sair }: { sair: boolean }) => sair
  ? <Icone><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></Icone>
  : <Icone><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Icone>;
const IconeSom = ({ mudo }: { mudo: boolean }) => mudo
  ? <Icone><path d="M11 5 6 9H3v6h3l5 4V5z" /><path d="m22 9-6 6M16 9l6 6" /></Icone>
  : <Icone><path d="M11 5 6 9H3v6h3l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></Icone>;
const IconePlayer = () => <Icone><rect x="2.5" y="4" width="19" height="14" rx="2.5" /><path d="M8 21h8M10.5 8.5v5l4-2.5-4-2.5z" /></Icone>;
const IconeBusca = () => <Icone><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Icone>;
const IconeFechar = () => <Icone><path d="M18 6 6 18M6 6l12 12" /></Icone>;
const IconeBola = () => <Icone><circle cx="12" cy="12" r="9.2" /><path d="m12 7.6 4.2 3-1.6 5h-5.2l-1.6-5L12 7.6zM12 2.8v4.8M16.2 10.6l4.7-1.4M14.6 15.6l2.8 4M9.4 15.6l-2.8 4M7.8 10.6 3.1 9.2" /></Icone>;
const IconeMundo = () => <Icone><circle cx="12" cy="12" r="9.2" /><path d="M2.8 12h18.4M12 2.8c2.6 2.6 3.9 5.7 3.9 9.2s-1.3 6.6-3.9 9.2c-2.6-2.6-3.9-5.7-3.9-9.2S9.4 5.4 12 2.8z" /></Icone>;
const IconeEstrela = ({ cheia }: { cheia: boolean }) => (
  <svg viewBox="0 0 24 24" fill={cheia ? "#facc15" : "none"} stroke={cheia ? "#facc15" : "currentColor"} strokeWidth="2" aria-hidden="true">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

/* ───────────── O palco: o vídeo, a faixa do programa e os controles ───────────── */

interface PropsPalco {
  canal: Canal | null;
  numero?: number;
  celular: boolean;
  /** Celular deitado: tocar no vídeo com a lista aberta fecha a lista. */
  deitado?: boolean;
  painelAberto: boolean;
  aoAlternarPainel: () => void;
  aoAnterior?: () => void;
  aoProximo?: () => void;
  aoAbrirGuia: () => void;
  /** Só na TV (tv/CanaisTv.tsx): o canal pelo número e o favorito. */
  aoNumero: (n: number) => Promise<boolean>;
  favorito: boolean;
  aoFavoritar: () => void;
}

function Palco({ canal, numero, celular, deitado, painelAberto, aoAlternarPainel, aoAnterior, aoProximo, aoAbrirGuia, aoNumero, favorito, aoFavoritar }: PropsPalco) {
  const AoVivoTv = pecasDaTv.AoVivo;
  const trocarPara = useRef<((t: Tentativa[]) => void) | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [fase, setFase] = useState<Fase>({ tipo: "buscando" });
  const [tentativas, setTentativas] = useState<Tentativa[]>([]);
  const [rodada, setRodada] = useState(0);
  const [volume, setVolume] = useState(() => ler<number>(CHAVE_VOLUME, 1));
  const [mudo, setMudo] = useState(false);
  const [cheia, setCheia] = useState(false);
  const [expandido, setExpandido] = useState(false);
  const [mexendo, setMexendo] = useState(true);
  const [programas, setProgramas] = useState<TvProgram[] | null>(null);
  // O player completo abre por cima desta tela: o canal para enquanto ele está aberto.
  // O canal transmite pelo YouTube: o player dele entra no lugar do vídeo.
  const [noYoutube, setNoYoutube] = useState<CanalNoYoutube | null>(null);
  const controleYoutube = useRef<ControleDoTrailer | null>(null);
  const [longe, setLonge] = useState(() => location.hash.startsWith("#/player"));
  const relogio = useRef(0);
  const agora = useAgora();
  const id = canal ? chave(canal) : "";

  useEffect(() => {
    const f = () => setLonge(location.hash.startsWith("#/player"));
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);

  // Toca o canal: as fontes do /api/streams e a troca automática quando uma não responde.
  useEffect(() => {
    const el = video.current;
    if (!el || !canal || longe) return;
    encerrarJanela(); // o filme da janela flutuante para: um som de cada vez
    let parar: (() => void) | null = null;
    let vivo = true;
    setFase({ tipo: "buscando" });
    setTentativas([]);
    const tentadas = new Set<string>();
    // Todas as fontes falharam: pede a lista de novo uma vez (o servidor pode ter
    // achado o canal em outros add-ons nesse meio-tempo) e tenta só as novas.
    let pediuDeNovo = false;
    const tocar = (t: Tentativa[]) => {
      t.forEach((x) => tentadas.add(x.url));
      setTentativas(t);
      parar?.();
      parar = tocarAoVivo(el, canal.type, t, (f) => {
        if (!vivo) return;
        if (f.tipo === "fora" && !pediuDeNovo) {
          pediuDeNovo = true;
          setFase({ tipo: "buscando" });
          buscarFontes(canal, "tv", { novas: true })
            .then((r) => {
              if (!vivo) return;
              const novas = tentativasDe(r).filter((x) => !tentadas.has(x.url));
              if (novas.length) tocar(novas);
              else setFase(f);
            })
            .catch(() => vivo && setFase(f));
          return;
        }
        setFase(f);
      }, setNoYoutube);
    };
    trocarPara.current = tocar;
    buscarFontes(canal, "tv", { novas: rodada > 0 })
      .then((r) => { if (vivo) tocar(tentativasDe(r)); })
      .catch(() => vivo && setFase({ tipo: "fora", motivo: "Não deu para buscar as fontes deste canal." }));
    return () => { vivo = false; parar?.(); };
  }, [id, rodada, longe]); // eslint-disable-line react-hooks/exhaustive-deps

  // Com o canal passando, a neve (ou o confete) da época para de cair por cima da imagem.
  useEffect(() => (fase.tipo === "tocando" ? pausarClima() : undefined), [fase.tipo]);

  // O celular pausa o YouTube quando a pessoa sai do app: na volta (ou num toque na tela), ele segue.
  useEffect(() => {
    const el = caixa.current;
    if (!noYoutube || !el) return;
    const seguir = () => { if (!document.hidden) controleYoutube.current?.tocar(); };
    document.addEventListener("visibilitychange", seguir);
    el.addEventListener("pointerup", seguir);
    return () => { document.removeEventListener("visibilitychange", seguir); el.removeEventListener("pointerup", seguir); };
  }, [noYoutube]);

  // A programação do canal (a faixa do alto e o "a seguir").
  useEffect(() => {
    if (!canal) return;
    let vivo = true;
    setProgramas(semGuia(canal) ? [] : null);
    setExpandido(false);
    if (semGuia(canal)) return;
    get<{ programs: TvProgram[] }>(`/api/tv/guide?name=${enc(canal.name)}&hours=12`)
      .then((r) => vivo && setProgramas(r.programs))
      .catch(() => vivo && setProgramas([]));
    return () => { vivo = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.volume = Math.max(0, Math.min(1, volume));
    el.muted = mudo || volume === 0;
    controleYoutube.current?.som(!el.muted);
    controleYoutube.current?.volume(el.volume);
  }, [volume, mudo, fase.tipo]);

  useEffect(() => {
    const f = () => setCheia(document.fullscreenElement === caixa.current && !!caixa.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);

  // Os controles somem com o mouse parado (o canal tocando); qualquer movimento traz de volta.
  const mexeu = useCallback(() => {
    setMexendo(true);
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => setMexendo(false), 3500);
  }, []);
  useEffect(() => { mexeu(); return () => window.clearTimeout(relogio.current); }, [id, mexeu]);
  const mostrar = mexendo || fase.tipo !== "tocando" || expandido;

  const alternarTelaCheia = useCallback(() => {
    const el = caixa.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => undefined);
    else (video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void })?.webkitEnterFullscreen?.();
  }, []);

  // F: tela cheia · M: som (fora dos campos de texto).
  useEffect(() => {
    if (!canal) return;
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA"))) return;
      if (e.key === "f" || e.key === "F") { e.preventDefault(); alternarTelaCheia(); }
      if (e.key === "m" || e.key === "M") { e.preventDefault(); setMudo((v) => !v); mexeu(); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [canal, alternarTelaCheia, mexeu]);

  // Abre no player completo (legendas, link para o VLC) com a fonte que está tocando primeiro.
  const abrirNoPlayer = () => {
    if (!canal) return;
    const n = fase.tipo === "tocando" ? fase.n - 1 : 0;
    const itens = Array.from(new Set(tentativas.slice(n).filter((t) => !t.youtube).map((t) => t.item)));
    if (!itens.length) return;
    startPlayback({ type: canal.type, id: canal.id, videoId: canal.id, name: canal.name, poster: canal.poster, posterShape: "landscape", item: itens[0], alternatives: itens.slice(1) });
  };

  // O que passa agora: o guia do canal; enquanto ele não chega, o que veio com a lista.
  const doGuia = useMemo(() => {
    const lista = programas ?? [];
    const i = lista.findIndex((p) => Date.parse(p.start) <= agora && Date.parse(p.end) > agora);
    if (i < 0) return null;
    return { atual: lista[i], seguinte: lista[i + 1], depois: lista.slice(i + 1, i + 7) };
  }, [programas, agora]);
  const daLista = canal ? noArAgora(canal, agora) : {};
  const atual = doGuia?.atual ?? daLista.atual;
  const seguinte = doGuia?.seguinte ?? daLista.seguinte;
  const depois = doGuia?.depois ?? [];

  if (!canal) {
    return (
      <div className={`tvo-palco vazio${painelAberto && !celular ? " com-painel" : ""}`}>
        <div className="tvo-sem-canal">
          <IconeCanais />
          <h2>Selecione um canal</h2>
          <p>Escolha um canal na lista {celular ? "abaixo" : "ao lado"} para começar a assistir.</p>
          {!celular && !painelAberto && <button type="button" className="tvo-botao" onClick={aoAlternarPainel}>Abrir a lista de canais</button>}
        </div>
      </div>
    );
  }

  const status = (() => {
    switch (fase.tipo) {
      case "buscando":
      case "conectando": return null; // a tela de sintonia (abaixo) mostra
      case "bloqueado": return (
        <button type="button" className="tvo-play-grande" onClick={() => void video.current?.play()} aria-label={`Tocar ${canal.name}`}>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5z" /></svg>
        </button>
      );
      case "fora": return (
        <><span className="tvo-fora" aria-hidden="true">📡</span>
          <span><b>{canal.name}</b> está fora do ar agora.<small>{veFontes() ? fase.motivo : "Tente de novo em alguns minutos ou escolha outro canal."}</small></span>
          <span className="tvo-status-acoes">
            <button type="button" className="tvo-botao" onClick={() => setRodada((r) => r + 1)}>Tentar de novo</button>
            {aoProximo && <button type="button" className="tvo-botao" onClick={aoProximo}>Próximo canal ›</button>}
          </span></>
      );
      default: return null;
    }
  })();

  const recuo = painelAberto && !celular && !cheia;
  /** A pessoa pediu outra fonte: a de agora vai para o fim da fila. */
  const trocarFonte = () => {
    const n = fase.tipo === "tocando" || fase.tipo === "conectando" ? fase.n : 1;
    trocarPara.current?.([...tentativas.slice(n), ...tentativas.slice(0, n)]);
  };

  return (
    <div ref={caixa} className={`tvo-palco${recuo ? " com-painel" : ""}${mostrar ? " mostrando" : ""}${cheia ? " cheia" : ""}`}
      onPointerMove={(e) => { if (e.pointerType === "mouse") mexeu(); }}
      onPointerDown={(e) => { if (e.pointerType !== "mouse") { if (deitado && painelAberto && e.target === video.current) { aoAlternarPainel(); setMexendo(false); } else if (mexendo && fase.tipo === "tocando" && e.target === video.current) setMexendo(false); else mexeu(); } }}>
      <video ref={video} className="tvo-video" playsInline autoPlay onDoubleClick={alternarTelaCheia} />
      {noYoutube && (
        <div className="tvo-youtube">
          <VideoDoTrailer key={noYoutube.video} fontes={[noYoutube.video]} titulo={canal.name} som={!mudo && volume > 0} aoVivo controle={controleYoutube}
            aoEmudecer={() => setMudo(true)} aoEstado={(e) => { if (e === "tocando") noYoutube.tocou(); else if (e === "falhou" || e === "fim") noYoutube.falhou(); }} />
        </div>
      )}
      <div className="tvo-veu-topo" aria-hidden="true" />
      <div className="tvo-veu-fundo" aria-hidden="true" />

      {/* Sintonizando: o logo do canal grande, na cor dele, com um anel pulsando (no lugar da tela preta). */}
      {(fase.tipo === "buscando" || fase.tipo === "conectando") && (
        <div className="tvo-sintonia" style={{ "--matiz": corDe(canal.name) } as React.CSSProperties} role="status" aria-live="polite">
          <div className="tvo-sintonia-logo"><i aria-hidden="true" /><i aria-hidden="true" /><LogoCanal c={canal} /></div>
          <strong>{canal.name}</strong>
          {atual && <span className="tvo-sintonia-programa">{atual.title}</span>}
          <span className="tvo-sintonia-texto">
            {fase.tipo === "buscando" ? "Procurando o sinal…"
              : veFontes() ? (fase.troca ? <>A fonte anterior não respondeu. Tentando <b>{fase.fonte}</b></> : <>Conectando em <b>{fase.fonte}</b></>)
                : fase.troca ? "Trocando de fonte…" : "Sintonizando…"}
            {veFontes() && fase.tipo === "conectando" && <small> · fonte {fase.n} de {fase.de}</small>}
          </span>
          <span className="tvo-sintonia-pontos" aria-hidden="true"><i /><i /><i /></span>
        </div>
      )}
      {AoVivoTv && (
        <AoVivoTv canal={canal} numero={numero} atual={atual} seguinte={seguinte} agora={agora} fase={fase.tipo} listaAberta={painelAberto} aoAbrirLista={aoAlternarPainel}
          aoZapear={aoProximo && aoAnterior ? (n) => (n > 0 ? aoProximo() : aoAnterior()) : undefined} aoNumero={aoNumero} favorito={favorito} aoFavoritar={aoFavoritar}
          aoTentar={() => setRodada((r) => r + 1)} aoTocar={() => void video.current?.play()} aoTrocarFonte={tentativas.length > 1 ? trocarFonte : undefined} />
      )}
      {!AoVivoTv && (fase.tipo === "fora" || fase.tipo === "bloqueado") && <div className={`tvo-status${fase.tipo === "bloqueado" ? " so-botao" : ""}`} role="status" aria-live="polite">{status}</div>}

      {/* A faixa do programa, no alto do vídeo */}
      {!AoVivoTv && <section className={`tvo-programa${mostrar ? " visivel" : ""}${expandido ? " expandido" : ""}`} aria-label={`Agora em ${canal.name}`}>
        {atual && <span className="tvo-programa-barra" aria-hidden="true"><i style={{ width: `${progresso(atual, agora)}%` }} /></span>}
        <div className="tvo-programa-conteudo">
          <div className="tvo-programa-canal">
            <LogoCanal c={canal} />
            <span>{numero ? <b>{numero}</b> : null}{canal.name}</span>
          </div>
          <div className="tvo-programa-agora">
            <span className="tvo-selo-agora"><i /> {atual ? "AGORA" : "AO VIVO"}</span>
            <div className="tvo-programa-detalhes">
              <h2>{atual?.title ?? (programas === null ? "Buscando a programação…" : "Transmissão ao vivo")}</h2>
              <p className="tvo-programa-meta">
                {atual ? (
                  <>
                    <span>{hora(atual.start)} – {hora(atual.end)}</span>
                    {duracao(atual) && <span>{duracao(atual)}</span>}
                    {atual.category && <span className="tvo-tag">{atual.category}</span>}
                  </>
                ) : <span>{programas === null ? "Aguarde…" : legendaDoCanal(canal)}</span>}
              </p>
              {atual?.description && <p className="tvo-programa-desc">{atual.description}</p>}
              {seguinte && <p className="tvo-programa-seguir"><b>A seguir</b> {hora(seguinte.start)} · {seguinte.title}</p>}
            </div>
          </div>
          <div className="tvo-programa-acoes">
            {depois.length > 1 && (
              <button type="button" className="tvo-botao tvo-botao-vidro" aria-expanded={expandido} onClick={() => setExpandido((v) => !v)}>
                {expandido ? "Fechar" : "Programação"}
              </button>
            )}
            <button type="button" className="tvo-botao tvo-botao-vidro" onClick={aoAbrirGuia} title="Guia de programação (G)"><IconeGuia /> Guia</button>
          </div>
        </div>
        {expandido && depois.length > 0 && (
          <ol className="tvo-programa-lista">
            {depois.map((p) => (
              <li key={p.start + p.title}>
                <time>{hora(p.start)}</time>
                <div><b>{p.title}</b>{p.category && <small>{p.category}</small>}</div>
                <BotaoAviso className="pequeno" canal={canal} programa={p} />
              </li>
            ))}
          </ol>
        )}
      </section>}

      {/* A barra de vidro com os controles, embaixo */}
      {!AoVivoTv && <div className={`tvo-controles${mostrar ? " visivel" : ""}`}>
        <div className="tvo-barra-vidro">
          {!celular && (
            <button type="button" className={`tvo-ctl tvo-ctl-canais${painelAberto ? " ativo" : ""}`} onClick={() => { mexeu(); aoAlternarPainel(); }}
              title={painelAberto ? "Fechar os canais (C)" : "Abrir os canais (C)"} aria-label="Canais" aria-pressed={painelAberto}>
              <IconeCanais />{deitado ? "Canais" : !painelAberto && <span className="tvo-pulso" aria-hidden="true" />}
            </button>
          )}
          {aoAnterior && <button type="button" className="tvo-ctl" onClick={() => { mexeu(); aoAnterior(); }} title="Canal anterior (PgUp)" aria-label="Canal anterior"><IconeAnterior /></button>}
          {aoProximo && <button type="button" className="tvo-ctl" onClick={() => { mexeu(); aoProximo(); }} title="Próximo canal (PgDn)" aria-label="Próximo canal"><IconeProximo /></button>}
          <span className={`tvo-selo-vivo${fase.tipo === "tocando" ? " no-ar" : ""}`}><i /> AO VIVO</span>
          {veFontes() && fase.tipo === "tocando" && <span className="tvo-selo-fonte" title={`Fonte ${fase.n} de ${fase.de}`}>{fase.fonte}</span>}
          <div className="tvo-volume">
            <button type="button" className="tvo-ctl" onClick={() => setMudo((v) => !v)} title={mudo ? "Com som (M)" : "Sem som (M)"} aria-label={mudo ? "Ligar o som" : "Tirar o som"}>
              <IconeSom mudo={mudo || volume === 0} />
            </button>
            {!celular && (
              <input type="range" min={0} max={1} step={0.05} value={mudo ? 0 : volume} aria-label="Volume"
                onChange={(e) => { const v = Number(e.target.value); setVolume(v); setMudo(v === 0); gravar(CHAVE_VOLUME, v); }} />
            )}
          </div>
          <span className="tvo-espaco" />
          {!noYoutube && tentativas.some((t) => !t.youtube) && <button type="button" className="tvo-ctl" onClick={abrirNoPlayer} title="Abrir no player completo (legendas, VLC)" aria-label="Abrir no player completo"><IconePlayer /></button>}
          <button type="button" className="tvo-ctl" onClick={aoAbrirGuia} title="Guia de programação (G)" aria-label="Guia de programação"><IconeGuia /></button>
          {/* No iPhone só o <video> vai à tela cheia; o player do YouTube, não. */}
          {(!noYoutube || document.fullscreenEnabled) && <button type="button" className="tvo-ctl" onClick={alternarTelaCheia} title="Tela cheia (F)" aria-label={cheia ? "Sair da tela cheia" : "Tela cheia"}><IconeTelaCheia sair={cheia} /></button>}
        </div>
      </div>}
    </div>
  );
}

/* ───────────── O painel de canais ───────────── */

interface PropsLinha {
  c: Canal;
  numero?: number;
  noAr: boolean;
  fav: boolean;
  agora: number;
  /** Na lista de um país, que já tem o nome dele em cima. */
  noPais: boolean;
  aoTocar: (c: Canal) => void;
  aoFavoritar: (c: Canal) => void;
}

const LinhaCanal = memo(function LinhaCanal({ c, numero, noAr, fav, agora, noPais, aoTocar, aoFavoritar }: PropsLinha) {
  const { atual, seguinte } = noArAgora(c, agora);
  return (
    <div className={`tvo-linha${noAr ? " no-ar" : ""}`} data-canal={chave(c)} role="button" tabIndex={0} aria-pressed={noAr}
      onPointerEnter={(e) => { if (e.pointerType === "mouse" && !noAr) aquecerAoParar(c); }} onPointerLeave={naoAquecer}
      aria-label={`${noAr ? "Tocando" : "Assistir"} ${c.name}${atual ? `: agora ${atual.title}` : ""}`}
      onClick={() => aoTocar(c)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); aoTocar(c); } }}>
      <span className="tvo-linha-numero">{numero ?? ""}</span>
      <span className="tvo-linha-icone">
        <LogoCanal c={c} />
        {noAr && <span className="tvo-linha-tocando" aria-hidden="true"><i /><i /><i /></span>}
      </span>
      <span className="tvo-linha-info">
        <span className="tvo-linha-nome" title={c.name}>{c.name}{noAr && <span className="tvo-linha-selo">No ar</span>}</span>
        {atual ? (
          <>
            <span className="tvo-linha-programa" title={atual.title}>{atual.title}</span>
            <span className="tvo-linha-horario">
              <span>{hora(atual.start)}</span>
              <span className="tvo-linha-trilho"><i style={{ width: `${progresso(atual, agora)}%` }} /></span>
              <span>{hora(atual.end)}</span>
            </span>
            {seguinte && <span className="tvo-linha-seguir" title={seguinte.title}><b>A seguir</b> {seguinte.title}</span>}
          </>
        ) : (
          <span className="tvo-linha-categoria">{legendaDoCanal(c, noPais)}</span>
        )}
      </span>
      <button type="button" className={`tvo-estrela${fav ? " favorito" : ""}`} onClick={(e) => { e.stopPropagation(); aoFavoritar(c); }}
        title={fav ? "Tirar dos favoritos" : "Favoritar"} aria-label={fav ? `Tirar ${c.name} dos favoritos` : `Favoritar ${c.name}`} aria-pressed={fav}>
        <IconeEstrela cheia={fav} />
      </button>
    </div>
  );
});

interface PropsPainel {
  grupos: Grupo[];
  pilulas: { id: string; nome: string }[];
  filtro: string;
  aoFiltrar: (id: string) => void;
  busca: string;
  aoBuscar: (t: string) => void;
  ativo: string;
  numeroDe: (c: Canal) => number | undefined;
  favoritos: Set<string>;
  aoFavoritar: (c: Canal) => void;
  aoTocar: (c: Canal) => void;
  total: number;
  inline: boolean;
  aoFechar: () => void;
  carregando: boolean;
  buscandoMais: boolean;
  erro: string | null;
  aoTentar: () => void;
  temMaisNoServidor: boolean;
  aoPedirMais: () => void;
  vazio: string;
  /** No lugar da lista de canais (as abas "Jogos" e "Países"). */
  conteudo?: ReactNode;
}

const PEDACO = 60;
const IconeVoltar = () => <Icone><path d="m15 5-7 7 7 7" /></Icone>;

/** Os países com canais; escolher um mostra os canais dele. */
function ListaPaises({ paises, visto, tocando, aoEscolher }: { paises: TvCountry[]; visto: string; tocando?: string; aoEscolher: (codigo: string) => void }) {
  // Voltando de um país, a lista volta nele.
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { if (visto) caixa.current?.querySelector(`[data-pais="${visto}"]`)?.scrollIntoView({ block: "center" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!paises.length) return <div className="tvo-painel-vazio">A lista de países ainda não chegou. Tente de novo daqui a pouco.</div>;
  return (
    <div ref={caixa} className="tvo-paises">
      {paises.map((x) => (
        <button key={x.code} type="button" data-pais={x.code} className={x.code === tocando ? "tocando" : ""} onClick={() => aoEscolher(x.code)}>
          <BandeiraPais codigo={x.code} /><span>{x.name}</span><small>{x.count.toLocaleString("pt-BR")}</small>
        </button>
      ))}
    </div>
  );
}

function PainelCanais(p: PropsPainel) {
  const lista = useRef<HTMLDivElement>(null);
  const sentinela = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const agora = useAgora(60_000);
  const [limite, setLimite] = useState(PEDACO);
  const chaveFiltro = `${p.filtro}|${p.busca}`;
  const [filtroDoLimite, setFiltroDoLimite] = useState(chaveFiltro);
  if (filtroDoLimite !== chaveFiltro) {
    setFiltroDoLimite(chaveFiltro);
    setLimite(PEDACO);
  }

  const totalNaTela = p.grupos.reduce((n, g) => n + g.canais.length, 0);
  // O canal tocando sempre entra no pedaço desenhado (para a lista poder rolar até ele).
  const posAtivo = useMemo(() => {
    let n = 0;
    for (const g of p.grupos) {
      const i = g.canais.findIndex((c) => chave(c) === p.ativo);
      if (i >= 0) return n + i;
      n += g.canais.length;
    }
    return -1;
  }, [p.grupos, p.ativo]);
  const desenhar = Math.max(limite, posAtivo + 15);

  // Os grupos cortados no pedaço desenhado.
  const visiveis = useMemo(() => {
    const out: Grupo[] = [];
    let resta = desenhar;
    for (const g of p.grupos) {
      if (resta <= 0) break;
      out.push({ ...g, canais: g.canais.slice(0, resta) });
      resta -= g.canais.length;
    }
    return out;
  }, [p.grupos, desenhar]);
  const faltaDesenhar = totalNaTela > desenhar;

  const { aoPedirMais, temMaisNoServidor } = p;
  const carregarMais = useCallback(() => {
    if (faltaDesenhar) setLimite((l) => Math.max(l, posAtivo + 15) + PEDACO);
    else if (temMaisNoServidor) aoPedirMais();
  }, [faltaDesenhar, temMaisNoServidor, aoPedirMais, posAtivo]);

  useEffect(() => {
    const s = sentinela.current;
    if (!s || typeof IntersectionObserver === "undefined") return;
    const ob = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) carregarMais(); }, { root: lista.current, rootMargin: p.inline ? "1200px" : "500px" });
    ob.observe(s);
    return () => ob.disconnect();
  }, [carregarMais, p.inline, totalNaTela, desenhar]);

  // Leva a lista até o canal que está tocando.
  useEffect(() => {
    if (!p.ativo) return;
    const t = window.setTimeout(() => {
      const el = lista.current?.querySelector(`[data-canal="${CSS.escape(p.ativo)}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 120);
    return () => window.clearTimeout(t);
  }, [p.ativo]);

  const escolherPilula = (id: string) => {
    p.aoFiltrar(id);
    lista.current?.scrollTo({ top: 0 });
  };
  // Abriu um país: os canais dele começam do primeiro.
  const pais = paisDoFiltro(p.filtro);
  useEffect(() => { if (pais) lista.current?.scrollTo({ top: 0 }); }, [pais]);
  const numAtivo = useMemo(() => {
    for (const g of p.grupos) {
      const c = g.canais.find((x) => chave(x) === p.ativo);
      if (c) return p.numeroDe(c);
    }
    return undefined;
  }, [p]);

  return (
    <aside className={`tvo-painel${p.inline ? " inline" : ""}`} aria-label="Canais">
      <div className="tvo-painel-topo">
        <h2>Canais</h2>
        <div className="tvo-painel-topo-direita">
          {numAtivo !== undefined && <span className="tvo-painel-ativo" title="Canal tocando">{numAtivo}</span>}
          {p.total > 0 && <span className="tvo-painel-total" title="Canais disponíveis">{p.total.toLocaleString("pt-BR")}</span>}
          {!p.inline && (
            <button type="button" className="tvo-painel-fechar" onClick={p.aoFechar} title="Fechar a lista (Esc)" aria-label="Fechar a lista de canais"><IconeFechar /></button>
          )}
        </div>
      </div>

      <label className="tvo-painel-busca">
        <IconeBusca />
        <input ref={campo} type="search" value={p.busca} onChange={(e) => p.aoBuscar(e.target.value)} placeholder="Buscar canal (Globo, SporTV, CNN…)"
          aria-label="Buscar canal" enterKeyHint="search" />
        {p.busca && <button type="button" onClick={() => { p.aoBuscar(""); campo.current?.focus(); }} aria-label="Limpar a busca"><IconeFechar /></button>}
      </label>

      <Trilho rotulo="Categorias" className="tvo-painel-pilulas-caixa" faixaClassName="tvo-painel-pilulas" ativo={p.busca ? "" : pilulaDe(p.filtro)}>
        {p.pilulas.map((c) => {
          const ativa = !p.busca && pilulaDe(p.filtro) === c.id;
          return (
            <button key={c.id} type="button" className={ativa ? "ativa" : ""} aria-pressed={ativa} onClick={() => { p.aoBuscar(""); escolherPilula(c.id); }}>
              {c.id === "favoritos" && <IconeEstrela cheia={p.filtro === c.id} />}{c.id === "jogos" && <IconeBola />}{c.id === "paises" && <IconeMundo />}{c.nome}
            </button>
          );
        })}
      </Trilho>

      <div className="tvo-painel-lista" ref={lista}>
        {p.conteudo}
        {!p.conteudo && p.erro && <ErrorBox error={p.erro} onRetry={p.aoTentar} />}
        {!p.conteudo && p.carregando && totalNaTela === 0 && <EsqueletoLinhas linhas={8} rotulo="Carregando os canais" />}
        {!p.conteudo && !p.carregando && !p.erro && totalNaTela === 0 && <div className="tvo-painel-vazio">{p.vazio}</div>}
        {!p.conteudo && visiveis.map((g) => (
          <section key={g.id} className={`tvo-grupo${g.pais ? " do-pais" : ""}`} aria-label={g.nome}>
            <h3 className="tvo-grupo-titulo">
              {g.pais && <button type="button" className="tvo-grupo-volta" onClick={() => escolherPilula("paises")}><IconeVoltar />Países</button>}
              {g.pais && <BandeiraPais codigo={g.pais} />}
              <span>{g.nome}</span>
              {g.total !== undefined && g.total > 0 && <small>{g.total.toLocaleString("pt-BR")}</small>}
            </h3>
            {g.canais.map((c) => (
              <LinhaCanal key={chave(c)} c={c} numero={p.numeroDe(c)} noAr={chave(c) === p.ativo} fav={p.favoritos.has(chave(c))} agora={agora} noPais={!!g.pais}
                aoTocar={p.aoTocar} aoFavoritar={p.aoFavoritar} />
            ))}
            {p.filtro === "todos" && !p.busca && g.total !== undefined && g.total > g.canais.length && g.canais.length === p.grupos.find((x) => x.id === g.id)?.canais.length && (
              <button type="button" className="tvo-grupo-mais" onClick={() => escolherPilula(g.id)}>
                Ver todos os {g.total.toLocaleString("pt-BR")} canais de {g.nome}
              </button>
            )}
          </section>
        ))}
        {!p.conteudo && (faltaDesenhar || p.temMaisNoServidor || p.buscandoMais) && totalNaTela > 0 && (
          <div ref={sentinela} className="tvo-painel-mais"><EsqueletoLinhas linhas={2} rotulo="Carregando mais canais" /></div>
        )}
      </div>

      <div className="tvo-painel-rodape">Clique assiste · ★ favorita · PgUp/PgDn trocam de canal · G abre o guia</div>
    </aside>
  );
}

/* ───────────── O guia por cima ───────────── */

function GuiaPorCima({ pilulas, canaisDe, ativo, aoTocar, aoFechar }: {
  pilulas: { id: string; nome: string }[];
  canaisDe: (id: string) => Canal[];
  ativo: string;
  aoTocar: (c: Canal) => void;
  aoFechar: () => void;
}) {
  const [cat, setCat] = useState("todos");
  const canais = useMemo(() => canaisDe(cat).filter((c) => c.now || c.next).slice(0, 80), [canaisDe, cat]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".gt-detalhe")) return;
      e.preventDefault();
      aoFechar();
    };
    window.addEventListener("keydown", f);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", f); document.body.style.overflow = antes; };
  }, [aoFechar]);
  return createPortal(
    <div className="tvo-guia" role="dialog" aria-modal="true" aria-label="Guia de programação">
      <header className="tvo-guia-topo">
        <div>
          <h2>Guia de programação</h2>
          <p>{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <button type="button" className="tvo-painel-fechar grande" onClick={aoFechar} aria-label="Fechar o guia" title="Fechar (Esc)"><IconeFechar /></button>
      </header>
      <div className="tvo-painel-pilulas tvo-guia-pilulas" role="group" aria-label="Categorias">
        {pilulas.filter((x) => x.id !== "favoritos" || canaisDe("favoritos").length > 0).map((x) => (
          <button key={x.id} type="button" className={cat === x.id ? "ativa" : ""} aria-pressed={cat === x.id} onClick={() => setCat(x.id)}>{x.nome}</button>
        ))}
      </div>
      <div className="tvo-guia-grade">
        {canais.length === 0
          ? <p className="tvo-painel-vazio">Estes canais ainda não têm programação no guia.</p>
          : <GradeProgramacao canais={canais.map((c) => ({ ...c, category: c.category ?? "" }))} tocando={ativo} aoTocar={(c) => { aoTocar(c); aoFechar(); }} />}
      </div>
    </div>,
    document.body,
  );
}

/* ───────────── A tela ───────────── */

export default function TvAoVivo({ route }: { route: Route }) {
  const noCelular = useEhCelular();
  const viradoDeLado = useDeitado();
  const q = route.query;
  const [filtro, setFiltro] = useState(() => (q.get("jogos") ? "jogos" : q.get("cat") || "todos"));
  const [busca, setBusca] = useState(() => q.get("q") ?? "");
  const [guia, setGuia] = useState(() => q.get("view") === "guia");
  const [painelAberto, setPainelAberto] = useState(true);
  const [canal, setCanal] = useState<Canal | null>(() => canalDoEndereco(q) ?? ler<Canal | null>(CHAVE_ULTIMO, null));
  // Celular deitado com um canal: o vídeo ocupa a tela toda e os canais abrem por
  // cima, ao lado. Em pé (ou sem canal), o vídeo no alto e a lista embaixo.
  const deitado = viradoDeLado && !pecasDaTv.Canais && !!canal;
  const celular = noCelular && !deitado;
  const [estavaDeitado, setEstavaDeitado] = useState(deitado);
  if (estavaDeitado !== deitado) {
    setEstavaDeitado(deitado);
    setPainelAberto(!deitado); // virou o celular vendo um canal: o vídeo, sem nada na frente
  }
  useClasseDaPagina("tv-cheia", deitado && !painelAberto);
  const [favoritos, setFavoritos] = useState<Canal[]>(() => ler<Canal[]>(chaveFavoritos(), []));

  // Os canais de todos os add-ons juntos, por categoria, com o que passa agora.
  const tv = useLoad(() => pedirCanais("", 40), []);
  const tentativasTv = useRef(0);
  useEffect(() => {
    if (!tv.data?.pending || tentativasTv.current >= 3) return;
    const t = window.setTimeout(() => { tentativasTv.current++; tv.reload(); }, 4000);
    return () => window.clearTimeout(t);
  }, [tv.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const categorias = useMemo(() => tv.data?.categories ?? [], [tv.data]);
  const paises = useMemo(() => tv.data?.countries ?? [], [tv.data]);

  // Uma categoria inteira (ou um país), em pedaços de 100 conforme a lista rola.
  const catAtiva = ["todos", "favoritos", "jogos", "paises"].includes(filtro) ? "" : filtro;
  const paisAtivo = paisDoFiltro(filtro);
  const paisVisto = useRef("");
  if (paisAtivo) paisVisto.current = paisAtivo;
  const [paginaCat, setPaginaCat] = useState<{ id: string; canais: Canal[]; total: number; carregando: boolean; erro: string | null } | null>(null);
  const [rodadaCat, setRodadaCat] = useState(0);
  const pedindo = useRef(false);
  const [buscandoMais, setBuscandoMais] = useState(false);
  useEffect(() => {
    if (!catAtiva) return;
    let vivo = true;
    setPaginaCat({ id: catAtiva, canais: [], total: 0, carregando: true, erro: null });
    pedirCanais(catAtiva, 100)
      .then((r) => vivo && setPaginaCat({ id: catAtiva, canais: r.categories[0]?.channels ?? [], total: r.categories[0]?.count ?? 0, carregando: false, erro: null }))
      .catch((e) => vivo && setPaginaCat({ id: catAtiva, canais: [], total: 0, carregando: false, erro: errorMessage(e) }));
    return () => { vivo = false; };
  }, [catAtiva, rodadaCat]);
  const pedirMaisCat = useCallback(() => {
    const p = paginaCat;
    if (!p || p.carregando || pedindo.current || p.canais.length >= p.total) return;
    pedindo.current = true;
    setBuscandoMais(true);
    pedirCanais(p.id, 100, p.canais.length)
      .then((r) => setPaginaCat((a) => (a && a.id === p.id ? { ...a, canais: [...a.canais, ...(r.categories[0]?.channels ?? [])] } : a)))
      .catch(() => undefined)
      .finally(() => { pedindo.current = false; setBuscandoMais(false); });
  }, [paginaCat]);

  // A busca: os canais já carregados na hora e, depois, os achados pelo servidor.
  const termo = busca.trim();
  const [remotos, setRemotos] = useState<{ termo: string; itens: MetaPreview[] } | null>(null);
  useEffect(() => {
    if (termo.length < 2) { setRemotos(null); return; }
    let vivo = true;
    const t = window.setTimeout(() => {
      get<{ merged: MetaPreview[] }>(withQuery("/api/search", { q: termo, section: "tv", limit: 60, save: false }))
        .then((r) => vivo && setRemotos({ termo, itens: queTocamAqui(r.merged) }))
        .catch(() => vivo && setRemotos({ termo, itens: [] }));
    }, 350);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [termo]);

  // Números dos canais: a posição na lista inteira (categoria por categoria, na ordem do servidor).
  const inicioDa = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const c of categorias) { m.set(c.id, n); n += c.count; }
    return m;
  }, [categorias]);
  const conhecidos = useMemo(() => {
    const m = new Map<string, { c: Canal; n?: number }>(); // os canais de um país não têm número
    for (const cat of categorias) cat.channels.forEach((c, i) => m.set(chave(c), { c, n: (inicioDa.get(cat.id) ?? 0) + i + 1 }));
    if (paginaCat) {
      const inicio = inicioDa.get(paginaCat.id);
      paginaCat.canais.forEach((c, i) => { if (!m.has(chave(c))) m.set(chave(c), { c, n: inicio === undefined ? undefined : inicio + i + 1 }); });
    }
    return m;
  }, [categorias, inicioDa, paginaCat]);
  const numeroDe = useCallback((c: Canal) => conhecidos.get(chave(c))?.n, [conhecidos]);
  // O canal com o guia mais novo que a lista tiver (favoritos e o último guardado vêm sem guia).
  const atualizado = useCallback((c: Canal) => conhecidos.get(chave(c))?.c ?? c, [conhecidos]);

  const favSet = useMemo(() => new Set(favoritos.map(chave)), [favoritos]);
  const favoritar = useCallback((c: Canal) => {
    setFavoritos((l) => {
      const novo = l.some((x) => chave(x) === chave(c)) ? l.filter((x) => chave(x) !== chave(c)) : [...l, enxuto(c)];
      gravar(chaveFavoritos(), novo);
      return novo;
    });
  }, []);

  const pilulas = useMemo(() => [
    { id: "todos", nome: "Todos" },
    { id: "favoritos", nome: "Favoritos" },
    ...(tv.data?.guide ? [{ id: "jogos", nome: "Jogos" }] : []),
    ...(paises.length ? [{ id: "paises", nome: "Países" }] : []),
    ...categorias.map((c) => ({ id: c.id, nome: c.name })),
  ], [categorias, paises.length, tv.data?.guide]);

  const grupos = useMemo<Grupo[]>(() => {
    if (termo) {
      const t = normal(termo);
      const vistos = new Set<string>();
      const nomes = new Set<string>();
      const achados: Canal[] = [];
      const por = (c: Canal) => {
        const k = chave(c);
        const n = normal(c.name);
        if (vistos.has(k) || nomes.has(n)) return;
        vistos.add(k);
        nomes.add(n);
        achados.push(c);
      };
      for (const { c } of conhecidos.values()) if (normal(c.name).includes(t) || normal(c.category ?? "").includes(t)) por(c);
      if (remotos && normal(remotos.termo) === t) for (const m of remotos.itens) por(atualizado(m));
      return [{ id: "busca", nome: `Resultados para “${termo}”`, canais: achados }];
    }
    if (filtro === "favoritos") return [{ id: "favoritos", nome: "Favoritos", canais: favoritos.map(atualizado) }];
    if (catAtiva) {
      const nome = (paisAtivo ? paises.find((c) => c.code === paisAtivo) : categorias.find((c) => c.id === catAtiva))?.name ?? "Canais";
      return [{ id: catAtiva, nome, pais: paisAtivo || undefined, canais: paginaCat?.id === catAtiva ? paginaCat.canais : [], total: paginaCat?.total, inicio: inicioDa.get(catAtiva) }];
    }
    return categorias.map((c) => ({ id: c.id, nome: c.name, canais: c.channels, total: c.count, inicio: inicioDa.get(c.id) }));
  }, [termo, conhecidos, remotos, atualizado, filtro, favoritos, catAtiva, paisAtivo, categorias, paises, paginaCat, inicioDa]);

  // A lista que está na tela, para o anterior/próximo (zapping).
  const plana = useMemo(() => grupos.flatMap((g) => g.canais), [grupos]);
  const atual = canal ? chave(canal) : "";

  const tocar = useCallback((c: Canal) => {
    setCanal(c);
    gravar(CHAVE_ULTIMO, enxuto(c));
  }, []);
  // O toque num aviso de jogo (#/tv?canal=…) abre o canal, com a tela já aberta ou
  // não; o endereço volta a ser só /tv, para recarregar não trocar de canal.
  useEffect(() => {
    const c = canalDoEndereco(q);
    if (c) { tocar(c); setGuia(false); setBusca(""); replaceRoute("/tv"); }
    else if (q.get("jogos")) { setBusca(""); setFiltro("jogos"); setPainelAberto(true); replaceRoute("/tv"); }
  }, [q, tocar]);
  // O player (hls.js) já vem quando a tela abre; com um canal passando, as
  // fontes do anterior e do próximo já ficam buscadas (zapping sem espera).
  useEffect(() => { void carregarHls().catch(() => undefined); }, []);
  useEffect(() => {
    if (!atual || !plana.length) return;
    const t = window.setTimeout(() => {
      const i = plana.findIndex((c) => chave(c) === atual);
      if (i < 0) return;
      aquecerCanal(plana[(i + 1) % plana.length]);
      if (plana.length > 2) aquecerCanal(plana[(i - 1 + plana.length) % plana.length]);
    }, 2500);
    return () => window.clearTimeout(t);
  }, [atual, plana]);
  const zapear = useCallback((passo: number) => {
    const l = plana.length ? plana : categorias.flatMap((c) => c.channels);
    if (!l.length) return;
    const i = l.findIndex((c) => chave(c) === atual);
    tocar(l[i < 0 ? 0 : (i + passo + l.length) % l.length]);
  }, [plana, categorias, atual, tocar]);

  // PgUp/PgDn (e Alt+↑/↓) trocam de canal, C abre e fecha os canais, G abre o guia, Esc fecha a lista.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      const digitando = !!alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable);
      if (guia || pecasDaTv.Canais || document.querySelector(".busca-painel")) return; // na TV, quem trata é o controle remoto
      if (e.key === "PageUp" || (e.key === "ArrowUp" && e.altKey)) { e.preventDefault(); zapear(-1); return; }
      if (e.key === "PageDown" || (e.key === "ArrowDown" && e.altKey)) { e.preventDefault(); zapear(1); return; }
      if (digitando || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "c" || e.key === "C") { e.preventDefault(); setPainelAberto((v) => !v); }
      if (e.key === "g" || e.key === "G") { e.preventDefault(); setGuia(true); }
      if (e.key === "Escape" && painelAberto && !celular && canal) setPainelAberto(false);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [zapear, guia, painelAberto, celular, canal]);

  const canaisDe = useCallback((id: string): Canal[] => {
    if (id === "todos") return categorias.flatMap((c) => c.channels);
    if (id === "favoritos") return favoritos.map(atualizado);
    if (paginaCat?.id === id && paginaCat.canais.length) return paginaCat.canais;
    return categorias.find((c) => c.id === id)?.channels ?? [];
  }, [categorias, favoritos, atualizado, paginaCat]);
  const fecharGuia = useCallback(() => setGuia(false), []);

  const CanaisTv = pecasDaTv.Canais;
  // Na TV e no celular deitado, escolher um canal abre ele na tela toda.
  const tocarNaTv = useCallback((c: Canal) => { tocar(atualizado(c)); setPainelAberto(false); }, [tocar, atualizado]);
  const cheiaNaTv = !!CanaisTv && !painelAberto && !!canal;
  useEffect(() => {
    document.documentElement.classList.toggle("tv-canal-cheio", cheiaNaTv);
    return () => document.documentElement.classList.remove("tv-canal-cheio");
  }, [cheiaNaTv]);
  /** O canal pelo número discado no controle (a posição na lista inteira). */
  const irParaNumero = async (n: number): Promise<boolean> => {
    for (const x of conhecidos.values()) if (x.n === n) { tocarNaTv(x.c); return true; }
    const cat = categorias.find((c) => { const i = inicioDa.get(c.id) ?? 0; return n > i && n <= i + c.count; });
    if (!cat) return false;
    const r = await pedirCanais(cat.id, 1, n - 1 - (inicioDa.get(cat.id) ?? 0)).catch(() => null);
    const c = r?.categories[0]?.channels[0];
    // A lista passa a ser a da categoria dele: as setas seguem dali.
    if (c) { setFiltro(cat.id); tocarNaTv(c); }
    return !!c;
  };

  useClasseDaPagina("tv-aberta");
  const canalNaTela = canal ? atualizado(canal) : null;
  const zap = plana.length > 1 || categorias.length > 0;
  const semCanais = tv.data && tv.data.total === 0;
  const carregando = (tv.loading && !tv.data) || (!!catAtiva && (paginaCat?.id !== catAtiva || paginaCat.carregando) && !termo) || (!!termo && termo.length >= 2 && !remotos && plana.length === 0);
  const erro = catAtiva && !termo ? paginaCat?.erro ?? null : tv.error;
  const vazio = termo
    ? (termo.length < 2 ? "Digite mais uma letra para buscar." : remotos ? "Nenhum canal com esse nome. Tente outra palavra." : "Buscando…")
    : filtro === "favoritos" ? "Toque na estrela ao lado de um canal para ele aparecer aqui."
      : semCanais ? "Nenhum canal disponível agora. Tente de novo daqui a pouco." : paisAtivo ? "Nenhum canal deste país agora." : "Nenhum canal nesta categoria.";

  return (
    <Tela className="tela-tvo">
      <div className={`tvo${celular ? " celular" : ""}${deitado ? " deitado" : ""}${painelAberto ? " painel-aberto" : ""}${canalNaTela ? " tocando" : ""}`}>
        {(!celular || canalNaTela) && (
          <Palco key="palco" canal={canalNaTela} numero={canalNaTela ? numeroDe(canalNaTela) : undefined} celular={celular} deitado={deitado} painelAberto={painelAberto}
            aoAlternarPainel={() => setPainelAberto((v) => !v)} aoAbrirGuia={() => setGuia(true)}
            aoNumero={irParaNumero} favorito={!!canalNaTela && favSet.has(chave(canalNaTela))} aoFavoritar={() => canalNaTela && favoritar(canalNaTela)}
            aoAnterior={zap ? () => zapear(-1) : undefined} aoProximo={zap ? () => zapear(1) : undefined} />
        )}
        {CanaisTv && (painelAberto || !canalNaTela) && (
          <CanaisTv pilulas={pilulas} paises={paises} paisVisto={paisVisto.current} filtro={filtro} aoFiltrar={setFiltro} canais={plana} ativo={atual} numeroDe={numeroDe} favoritos={favSet} aoFavoritar={favoritar} aoTocar={tocarNaTv}
            carregando={carregando} erro={erro} aoTentar={() => (catAtiva ? setRodadaCat((r) => r + 1) : tv.reload())}
            temMais={!!catAtiva && !!paginaCat && !paginaCat.carregando && paginaCat.canais.length < paginaCat.total} aoPedirMais={pedirMaisCat} vazio={vazio} />
        )}
        {!CanaisTv && (celular || painelAberto) && (
          <PainelCanais grupos={grupos} pilulas={pilulas} filtro={filtro} aoFiltrar={setFiltro} busca={busca} aoBuscar={setBusca}
            ativo={atual} numeroDe={numeroDe} favoritos={favSet} aoFavoritar={favoritar} aoTocar={deitado ? tocarNaTv : tocar}
            total={tv.data?.total ?? 0} inline={celular} aoFechar={() => setPainelAberto(false)}
            carregando={carregando} buscandoMais={buscandoMais} erro={erro}
            aoTentar={() => (catAtiva ? setRodadaCat((r) => r + 1) : tv.reload())}
            temMaisNoServidor={!termo && !!catAtiva && !!paginaCat && !paginaCat.carregando && paginaCat.canais.length < paginaCat.total}
            aoPedirMais={pedirMaisCat} vazio={vazio}
            conteudo={termo ? undefined : filtro === "jogos" ? <ListaJogos ativo={atual} aoTocar={(c) => tocar(atualizado(c as Canal))} />
              : filtro === "paises" ? <ListaPaises paises={paises} visto={paisVisto.current} tocando={canal ? paisDoCanal(canal) : undefined} aoEscolher={(c) => setFiltro(PAIS + c)} /> : undefined} />
        )}
      </div>
      {guia && <GuiaPorCima pilulas={pilulas.filter((p) => p.id !== "jogos" && p.id !== "paises")} canaisDe={canaisDe} ativo={atual} aoTocar={tocar} aoFechar={fecharGuia} />}
    </Tela>
  );
}

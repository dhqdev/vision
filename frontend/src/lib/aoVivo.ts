/**
 * Toca um canal de TV com troca automática: tenta a
 * melhor fonte; se ela não começar em alguns segundos (ou der erro), tenta a
 * mesma pelo servidor do Vision (cabeçalhos, CORS, http→https) e depois as
 * próximas — inclusive o mesmo canal achado em outros add-ons (`fallback`).
 * Cada resultado vai para o ranking automático dos add-ons.
 */
import { enc, get, mediaUrl, post } from "../api";
import { withQuery } from "../router";
import { youtubeAqui } from "../tv/youtube";
import type { MetaPreview, StreamItem, StreamsResponse } from "../types";

/** `youtube`: o vídeo, quando o canal transmite por lá (toca no player do YouTube, e não no <video>). */
export interface Tentativa { item: StreamItem; url: string; hls: boolean; viaServidor: boolean; youtube?: string }

export type Fase =
  | { tipo: "buscando" }
  | { tipo: "conectando"; n: number; de: number; fonte: string; troca: boolean }
  | { tipo: "tocando"; fonte: string; n: number; de: number }
  | { tipo: "bloqueado" } // o navegador pediu um toque para tocar com som
  | { tipo: "fora"; motivo: string };

/** O canal só transmite pelo YouTube? E de que país ele é? Quem diz é o endereço dele ("mundo:pt:…", "mundo:br:yt:…"). */
export const soNoYoutube = (c: { id: string }) => /^mundo:[a-z]{2}:yt:/.test(c.id);
export const paisDoCanal = (c: { id: string }) => /^mundo:([a-z]{2}):/.exec(c.id)?.[1];
/** Os filtros de países: "paises" mostra a lista deles, e "pais:pt", os canais de um. */
export const PAIS = "pais:";
export const paisDoFiltro = (f: string) => (f.startsWith(PAIS) ? f.slice(PAIS.length) : "");
export const pilulaDe = (filtro: string) => (paisDoFiltro(filtro) ? "paises" : filtro);
/** O que se lê embaixo do nome do canal quando não há programação: o país (se não é daqui, nem já está em cima da lista) e o tipo. */
export function legendaDoCanal(c: MetaPreview, noPais = false): string {
  const generos = (c.genres ?? []).filter((g) => g !== "Geral").slice(0, 2);
  const pais = paisDoCanal(c);
  return [...(!noPais && pais && pais !== "br" && c.description ? [c.description] : []), ...generos].join(" · ") || "Ao vivo";
}
/** O guia é dos canais do Brasil: lá fora, um canal com o mesmo nome passa outra coisa. */
export const semGuia = (c: { id: string }) => (paisDoCanal(c) ?? "br") !== "br";
/** Sem os canais que esta TV não toca. */
export const queTocamAqui = <T extends { id: string }>(l: T[]) => (youtubeAqui() === "nao" ? l.filter((c) => !soNoYoutube(c)) : l);
const videoDoYoutube = (s: StreamItem) => (s.playback.kind === "youtube" ? /\/embed\/([\w-]{11})/.exec(s.playback.embedUrl ?? "")?.[1] : undefined);

const tocaNoNavegador = (s: StreamItem) => (s.playback.kind === "hls" || s.playback.kind === "http") && !!s.playback.url;

/** A ordem das tentativas: a recomendada, as alternativas, o resto que toca no navegador. */
export function tentativasDe(r: StreamsResponse, maximo = 12): Tentativa[] {
  const ordem: StreamItem[] = [];
  const pegar = (s?: StreamItem | null) => { if (s && tocaNoNavegador(s) && !ordem.includes(s)) ordem.push(s); };
  pegar(r.recommended ? r.streams[r.recommendedIndex ?? -1] ?? r.recommended : null);
  (r.alternatives ?? []).forEach((i) => pegar(r.streams[i]));
  r.streams.forEach((s) => pegar(s));
  const out: Tentativa[] = [];
  const vistos = new Set<string>();
  for (const s of ordem) {
    const pb = s.playback;
    const hls = pb.kind === "hls";
    for (const [url, viaServidor] of [[pb.url!, pb.url === pb.proxyUrl], [pb.proxyUrl ?? "", true]] as const) {
      if (!url || vistos.has(url)) continue;
      vistos.add(url);
      out.push({ item: s, url: mediaUrl(url), hls, viaServidor });
    }
    if (out.length >= maximo) break;
  }
  // O YouTube por último, com lugar garantido: as outras fontes tocam no nosso player.
  const doYoutube = youtubeAqui() === "nao" ? [] : r.streams.flatMap((item): Tentativa[] => {
    const youtube = videoDoYoutube(item);
    return youtube ? [{ item, url: `youtube:${youtube}`, hls: false, viaServidor: false, youtube }] : [];
  }).slice(0, 2);
  return [...out.slice(0, maximo - doYoutube.length), ...doYoutube];
}

/**
 * As fontes de cada canal ficam guardadas uns minutos: voltar a um canal (ou
 * passar por ele de novo trocando de canal) começa sem esperar o servidor, e
 * passar o mouse num canal já busca as dele (aquecerCanal).
 */
const FONTES_VALEM = 3 * 60_000;
const fontesGuardadas = new Map<string, { em: number; p: Promise<StreamsResponse> }>();

/** As fontes de um canal, procurando o mesmo canal nos outros add-ons da seção. */
export function buscarFontes(m: MetaPreview, secao: "tv", { novas = false } = {}): Promise<StreamsResponse> {
  const k = `${secao}:${m.type}:${m.id}`;
  const guardada = fontesGuardadas.get(k);
  if (!novas && guardada && Date.now() - guardada.em < FONTES_VALEM) return guardada.p;
  const path = `/api/streams/${enc(m.type)}/${enc(m.id)}`;
  const p = get<StreamsResponse>(withQuery(path, { name: m.name.slice(0, 120), section: secao, hideP2P: true }));
  fontesGuardadas.set(k, { em: Date.now(), p });
  p.catch(() => { if (fontesGuardadas.get(k)?.p === p) fontesGuardadas.delete(k); });
  if (fontesGuardadas.size > 80) fontesGuardadas.delete(fontesGuardadas.keys().next().value!);
  return p;
}

/** Busca as fontes de um canal antes de ele ser escolhido (mouse em cima, o próximo da lista). */
export function aquecerCanal(m: MetaPreview) {
  void buscarFontes(m, "tv").catch(() => undefined);
  void carregarHls();
}

/** O hls.js (carregado sob demanda), pedido uma vez só. */
let hlsPronto: Promise<typeof import("hls.js")> | null = null;
export function carregarHls() {
  hlsPronto ??= import("hls.js");
  hlsPronto.catch(() => { hlsPronto = null; });
  return hlsPronto;
}

const relatar = (s: StreamItem, tipo: string, ok: boolean) => {
  if (s.addon.key) void post("/api/streams/report", { addonKey: s.addon.key, type: s.fallback?.type ?? tipo, ok }).catch(() => undefined);
};

export const nomeDaFonte = (s: StreamItem) => s.addon.name + (s.stream.name && s.stream.name !== s.addon.name ? ` · ${s.stream.name.split("\n")[0]}` : "");

/** Conta as quedas do vídeo: true quando passam de 4 em 20 segundos (a fonte não presta neste aparelho). */
export function quebraDemais(): () => boolean {
  let quedas: number[] = [];
  return () => {
    const agora = Date.now();
    quedas = [...quedas.filter((t) => agora - t < 20_000), agora];
    return quedas.length > 4;
  };
}

/** O vídeo do YouTube que a tela tem de mostrar agora; ela conta se tocou ou se é a vez da próxima fonte. */
export interface CanalNoYoutube { video: string; tocou: () => void; falhou: () => void }

/**
 * Liga as tentativas ao elemento de mídia. Devolve a função que para tudo.
 * `aoYoutube`: põe na tela o player do YouTube (null: tira). `espera`: quanto cada fonte tem para começar a tocar.
 */
export function tocarAoVivo(el: HTMLMediaElement, tipo: string, tentativas: Tentativa[], aoMudar: (f: Fase) => void, aoYoutube: (v: CanalNoYoutube | null) => void, espera = 10000): () => void {
  let parado = false;
  let n = -1;
  let timer = 0;
  let soltar = () => {};
  let comecou = false;

  const limpar = () => {
    window.clearTimeout(timer);
    el.removeEventListener("playing", aoTocar);
    el.removeEventListener("error", aoErro);
    soltar();
    soltar = () => {};
  };
  const proxima = () => {
    if (parado) return;
    limpar();
    // Uma fonte só conta como falha quando todas as suas formas (direta, pelo servidor) falharam.
    const t = tentativas[n];
    if (t && !comecou && tentativas[n + 1]?.item !== t.item) relatar(t.item, tipo, false);
    n++;
    if (n >= tentativas.length) {
      el.removeAttribute("src");
      el.load();
      aoMudar({ tipo: "fora", motivo: tentativas.length ? "Nenhuma das fontes respondeu agora." : "Nenhuma fonte deste canal toca no navegador." });
      return;
    }
    iniciar(tentativas[n]);
  };
  function aoTocar() {
    if (parado) return;
    window.clearTimeout(timer);
    const t = tentativas[n];
    aoMudar({ tipo: "tocando", fonte: nomeDaFonte(t.item), n: n + 1, de: tentativas.length });
    if (!comecou) { comecou = true; relatar(t.item, tipo, true); }
  }
  // Sem `el.error` não é o vídeo: no Android e em navegadores antigos, é a capa que falhou.
  function aoErro() { if (!parado && el.error) proxima(); }

  const iniciar = (t: Tentativa) => {
    comecou = false;
    aoMudar({ tipo: "conectando", n: n + 1, de: tentativas.length, fonte: nomeDaFonte(t.item), troca: n > 0 });
    if (t.youtube) {
      // O <video> fica vazio (as TVs só abrem um vídeo por vez), e o prazo é o do player do YouTube.
      el.removeAttribute("src");
      el.load();
      const minha = n;
      soltar = () => aoYoutube(null);
      aoYoutube({ video: t.youtube, tocou: () => { if (n === minha) aoTocar(); }, falhou: () => { if (n === minha) proxima(); } });
      return;
    }
    el.addEventListener("playing", aoTocar);
    el.addEventListener("error", aoErro);
    timer = window.setTimeout(proxima, espera);
    const tocar = () => {
      el.play().catch((e: unknown) => {
        if (parado) return;
        if (e instanceof DOMException && e.name === "NotAllowedError") {
          window.clearTimeout(timer);
          aoMudar({ tipo: "bloqueado" });
        }
      });
    };
    if (t.hls) {
      let desfeito = false;
      let hlsDestroy = () => {};
      soltar = () => { desfeito = true; hlsDestroy(); };
      carregarHls().then(({ default: Hls }) => {
        if (desfeito || parado) return;
        if (!Hls.isSupported()) {
          // Sem MSE (iPhone antigo): HLS nativo, se houver.
          if (!el.canPlayType("application/vnd.apple.mpegurl")) { proxima(); return; }
          el.src = t.url;
          tocar();
          return;
        }
        // Para começar rápido: a primeira lista e o primeiro pedaço com prazo
        // curto (a fonte que não responde passa a vez logo), o primeiro pedaço
        // já pedido junto com a lista e pouco buffer antes de tocar.
        const hls = new Hls({
          lowLatencyMode: true, liveDurationInfinity: true, startFragPrefetch: true,
          manifestLoadingMaxRetry: 1, manifestLoadingTimeOut: 7000, levelLoadingMaxRetry: 2, levelLoadingTimeOut: 7000,
          fragLoadingMaxRetry: 2, fragLoadingTimeOut: 12000, maxBufferLength: 20, backBufferLength: 30,
        });
        hls.on(Hls.Events.ERROR, (_e, d) => {
          if (!d.fatal || parado) return;
          // Já tocando: tenta se recuperar antes de trocar de fonte.
          if (el.currentTime > 0 && d.type === Hls.ErrorTypes.NETWORK_ERROR) { hls.startLoad(); return; }
          if (el.currentTime > 0 && d.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
          proxima();
        });
        // Um erro do <video> aqui o hls.js resolve sozinho, sem perder a fonte (o que não
        // tem jeito chega em Events.ERROR; e o prazo de `espera` continua valendo). Mas uma
        // fonte que quebra sem parar passa a vez.
        el.removeEventListener("error", aoErro);
        const demais = quebraDemais();
        const contar = () => { if (el.error && demais()) aoErro(); };
        el.addEventListener("error", contar);
        hlsDestroy = () => { el.removeEventListener("error", contar); hls.destroy(); };
        let ligacoes = 0;
        hls.on(Hls.Events.MEDIA_ATTACHED, () => { if (ligacoes++ && !parado) tocar(); }); // religou: volta a tocar
        hls.loadSource(t.url);
        hls.attachMedia(el);
        tocar();
      }).catch(() => proxima());
    } else {
      el.src = t.url;
      tocar();
    }
  };

  proxima();
  return () => {
    parado = true;
    limpar();
    el.pause();
    el.removeAttribute("src");
    el.load();
  };
}

/** Mouse parado em cima de um canal por um instante: já busca as fontes dele. */
let esperaAquecer = 0;
export function aquecerAoParar(m: MetaPreview) {
  window.clearTimeout(esperaAquecer);
  esperaAquecer = window.setTimeout(() => aquecerCanal(m), 220);
}
export function naoAquecer() { window.clearTimeout(esperaAquecer); }

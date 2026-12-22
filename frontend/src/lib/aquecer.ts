/**
 * Aquecer um título antes do clique: a ficha e as fontes saem juntas, assim
 * que a pessoa mostra que vai abrir (passou o mouse, tocou em Assistir, abriu
 * a ficha). Antes, as fontes só eram pedidas depois que a ficha chegava: agora
 * as duas correm em paralelo, e o servidor já começa a preparar o torrent
 * recomendado (metadados e os primeiros megabytes) enquanto a ficha abre.
 *
 * As respostas ficam guardadas por pouco tempo e são entregues uma vez à
 * ficha (que pediria a mesma coisa logo depois).
 */
import { enc, get } from "../api";
import { withQuery } from "../router";
import type { StreamItem } from "../types";

const VALIDADE = 90_000;
/**
 * usado: quando a ficha levou esta resposta. Não é entregue de novo (um recarregar
 * pede dados novos), a não ser logo em seguida: a mesma tela montando duas vezes.
 */
const guardados = new Map<string, { em: number; p: Promise<unknown>; usado?: number }>();
const REENTREGA = 1500;

const AO_VIVO = new Set(["tv", "channel", "events"]);

/** O endereço das fontes como a ficha pede (tem que ser idêntico para aproveitar). */
export function urlDasFontes(type: string, videoId: string, year?: number): string {
  return withQuery(`/api/streams/${enc(type)}/${enc(videoId)}`, { sort: "", quality: "", hideP2P: "", year, limit: 80 });
}
export const urlDaFicha = (type: string, id: string) => `/api/meta/${enc(type)}/${enc(id)}`;

function buscar(url: string) {
  const agora = Date.now();
  const g = guardados.get(url);
  if (g && agora - g.em < VALIDADE) return;
  const p = get<unknown>(url);
  p.catch(() => guardados.delete(url));
  guardados.set(url, { em: agora, p });
  if (guardados.size > 40) guardados.delete(guardados.keys().next().value as string);
}

/** A pessoa mudou o idioma preferido: as fontes já pedidas foram escolhidas no idioma de antes. */
export function esquecerAquecidos() {
  guardados.clear();
}

/** Entrega (uma vez) o que foi aquecido para este endereço, ou null. */
export function aquecido<T>(url: string): Promise<T> | null {
  const g = guardados.get(url);
  const agora = Date.now();
  if (!g || (g.usado && agora - g.usado > REENTREGA)) return null;
  if (agora - g.em >= VALIDADE) { guardados.delete(url); return null; }
  g.usado ??= agora;
  return g.p as Promise<T>;
}

/** Pede a ficha e as fontes de um título (filme, ou o episódio quando se sabe qual). */
export function aquecer(type: string, id: string, opcoes?: { video?: string; ano?: string | number }) {
  if (!type || !id || AO_VIVO.has(type)) return;
  buscar(urlDaFicha(type, id));
  const video = opcoes?.video || (type === "movie" ? id : "");
  if (!video) return;
  const ano = type === "movie" ? Number(String(opcoes?.ano ?? "").match(/\b(19|20)\d{2}\b/)?.[0]) || undefined : undefined;
  const url = urlDasFontes(type, video, ano);
  // Sem o ano (a ficha abrindo): se a prévia já pediu as fontes deste filme com o ano, servem essas.
  const base = url.split("?")[0] + "?";
  if (!ano && [...guardados].some(([u, g]) => u.startsWith(base) && Date.now() - g.em < VALIDADE)) return;
  buscar(url);
}

const videosAquecidos = new Set<string>();
const conexoes = new Set<string>();
/** Os primeiros bytes do vídeo: o servidor já abre o arquivo (torrent, proxy) e o navegador guarda o começo. */
const INICIO = 2 * 1024 * 1024 - 1;

/**
 * Com a ficha aberta, o vídeo da fonte recomendada já começa a carregar por
 * trás: a conexão com o servidor do vídeo fica pronta e o começo do arquivo
 * vem antes do clique, então Assistir começa quase na hora. Não roda com
 * economia de dados ligada nem em rede 2G.
 */
export function aquecerVideo(s?: StreamItem | null) {
  const pb = s?.playback;
  const url = pb && pb.webReady && (pb.kind === "http" || pb.kind === "torrent") ? pb.url : undefined;
  if (!url || videosAquecidos.has(url)) return;
  const rede = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (rede?.saveData || /(^|-)2g$/.test(rede?.effectiveType ?? "")) return;
  let alvo: URL;
  try { alvo = new URL(url, location.href); } catch { return; }
  videosAquecidos.add(url);
  if (videosAquecidos.size > 20) videosAquecidos.delete(videosAquecidos.values().next().value as string);
  if (alvo.origin !== location.origin) {
    // De outro servidor (CDN do add-on): só a conexão (DNS, TLS) fica pronta.
    if (conexoes.has(alvo.origin)) return;
    conexoes.add(alvo.origin);
    const l = document.createElement("link");
    l.rel = "preconnect";
    l.href = alvo.origin;
    l.crossOrigin = "anonymous";
    document.head.appendChild(l);
    return;
  }
  const parar = new AbortController();
  const limite = window.setTimeout(() => parar.abort(), 15_000);
  fetch(alvo.href, { headers: { Range: `bytes=0-${INICIO}` }, signal: parar.signal, priority: "low" } as RequestInit)
    .then((r) => r.arrayBuffer())
    .catch(() => videosAquecidos.delete(url))
    .finally(() => window.clearTimeout(limite));
}

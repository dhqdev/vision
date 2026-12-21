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

const VALIDADE = 90_000;
/** usado: a ficha já levou esta resposta (não é entregue de novo, mas também não é pedida de novo). */
const guardados = new Map<string, { em: number; p: Promise<unknown>; usado?: boolean }>();

const AO_VIVO = new Set(["tv", "channel", "events", "radio", "music"]);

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

/** Entrega (uma vez) o que foi aquecido para este endereço, ou null. */
export function aquecido<T>(url: string): Promise<T> | null {
  const g = guardados.get(url);
  if (!g || g.usado) return null;
  if (Date.now() - g.em >= VALIDADE) { guardados.delete(url); return null; }
  g.usado = true;
  return g.p as Promise<T>;
}

/** Pede a ficha e as fontes de um título (filme, ou o episódio quando se sabe qual). */
export function aquecer(type: string, id: string, opcoes?: { video?: string; ano?: string | number }) {
  if (!type || !id || AO_VIVO.has(type)) return;
  buscar(urlDaFicha(type, id));
  const video = opcoes?.video || (type === "movie" ? id : "");
  if (!video) return;
  const ano = type === "movie" ? Number(String(opcoes?.ano ?? "").match(/\b(19|20)\d{2}\b/)?.[0]) || undefined : undefined;
  buscar(urlDasFontes(type, video, ano));
}

/**
 * O trailer de um título. Quem acha os vídeos é o servidor (GET /api/trailers), na ordem em que vale a
 * pena tentar: os em português, um arquivo de vídeo comum, os outros. Aqui fica o que este aparelho
 * consegue tocar deles e o que a pessoa escolheu nos ajustes.
 */
import { useSyncExternalStore } from "react";
import { enc, get } from "../api";
import { withQuery } from "../router";
import { pelaPonte } from "../tv/ponte";
import { ehTv } from "../tv/tv";
import { tocaYoutube } from "../tv/youtube";

/** Um vídeo para tentar: do YouTube (o código dele) ou um arquivo (o endereço). */
export type Fonte = { youtube: string; arquivo?: undefined } | { arquivo: string; youtube?: undefined };
interface DoServidor { kind: "youtube" | "file"; id?: string; url?: string; relay?: string }

/** Os players do YouTube precisam de um navegador de 2019 em diante: nas TVs antigas eles nem começam. */
let youtubeAqui: boolean | undefined;
const temYoutube = () => (youtubeAqui ??= !ehTv() || tocaYoutube());

/** O que este aparelho toca. O arquivo vem direto do site dele; pelo Vision, só onde a TV recusa o certificado de lá, ou se direto não abrir. */
function paraEsteAparelho(lista: DoServidor[]): Fonte[] {
  const fontes: Fonte[] = [];
  for (const t of lista) {
    if (t.kind === "youtube" && t.id) { if (temYoutube()) fontes.push({ youtube: t.id }); continue; }
    if (t.url && !pelaPonte()) fontes.push({ arquivo: t.url });
    if (t.relay) fontes.push({ arquivo: t.relay });
  }
  return fontes;
}

/** O endereço de um arquivo vale por pelo menos meia hora. */
const VALIDADE = 20 * 60_000;
const guardados = new Map<string, { em: number; p: Promise<Fonte[]> }>();

/** Os vídeos para tentar, o melhor primeiro. `conhecidos`: os do YouTube que a página já trouxe. Nunca falha: sem servidor, ficam eles. */
export function buscarTrailers(type: string, id: string, conhecidos: string[]): Promise<Fonte[]> {
  const chave = `${type}/${id}`;
  const g = guardados.get(chave);
  if (g && Date.now() - g.em < VALIDADE) return g.p;
  const p = get<{ trailers: DoServidor[] }>(withQuery(`/api/trailers/${enc(type)}/${enc(id)}`, { youtube: conhecidos.slice(0, 4).join(",") }))
    .then((r) => paraEsteAparelho(r.trailers))
    .catch(() => { guardados.delete(chave); return paraEsteAparelho(conhecidos.map((v) => ({ kind: "youtube", id: v }))); });
  guardados.set(chave, { em: Date.now(), p });
  if (guardados.size > 60) guardados.delete(guardados.keys().next().value as string);
  return p;
}

/* ───────────── Sozinho, ao abrir um título ───────────── */

/** Com som, sem som, ou só pelo botão Trailer. Vale para este aparelho. */
export type ModoDoTrailer = "som" | "mudo" | "nao";
const CHAVE = "vision.trailer";
const ouvintes = new Set<() => void>();
export function modoDoTrailer(): ModoDoTrailer {
  try {
    const v = localStorage.getItem(CHAVE);
    if (v === "som" || v === "mudo" || v === "nao") return v;
  } catch { /* sem armazenamento: o de fábrica */ }
  return ehTv() ? "som" : "mudo"; // no tablet, só um toque da pessoa liga o som
}
export function escolherModoDoTrailer(m: ModoDoTrailer) {
  try { localStorage.setItem(CHAVE, m); } catch { /* sem espaço: vale o de fábrica */ }
  ouvintes.forEach((f) => f());
}
export const useModoDoTrailer = () => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, modoDoTrailer);

/** Quem volta do filme, ou reabre o título logo depois de ver o trailer, não vê ele começar outra vez. */
const DE_NOVO = 30 * 60_000;
/** Tocando por este tempo, o trailer conta como visto. Quem só passou pela ficha encontra ele de novo na próxima. */
export const VISTO_EM = 8000;
const vistos = new Map<string, number>();
export const jaPassou = (type: string, id: string) => Date.now() - (vistos.get(`${type}/${id}`) ?? -Infinity) < DE_NOVO;
export function passou(type: string, id: string) {
  vistos.set(`${type}/${id}`, Date.now());
  if (vistos.size > 200) vistos.delete(vistos.keys().next().value as string);
}

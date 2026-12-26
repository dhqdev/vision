/**
 * O trailer de um título. Quem confere os vídeos é o servidor (GET /api/trailers): só ficam os do YouTube
 * que tocam fora de lá, os em português primeiro. Aqui fica o que a pessoa escolheu nos ajustes.
 */
import { useSyncExternalStore } from "react";
import { enc, get } from "../api";
import { withQuery } from "../router";
import { ehTv } from "../tv/tv";
import { youtubeAqui } from "../tv/youtube";

/** Um vídeo que saiu do ar há pouco ainda pode estar na lista: o player passa para o próximo. */
const VALIDADE = 6 * 3600_000;
const guardados = new Map<string, { em: number; p: Promise<string[]> }>();

/** Os vídeos do YouTube para tentar, o melhor primeiro; nenhum, se o player dele não toca neste aparelho. `conhecidos`: os que a página já trouxe. Nunca falha: sem servidor, ficam eles. */
export function buscarTrailers(type: string, id: string, conhecidos: string[]): Promise<string[]> {
  if (youtubeAqui() === "nao") return Promise.resolve([]);
  const chave = `${type}/${id}`;
  const g = guardados.get(chave);
  if (g && Date.now() - g.em < VALIDADE) return g.p;
  const p = get<{ trailers: { id: string }[] }>(withQuery(`/api/trailers/${enc(type)}/${enc(id)}`, { youtube: conhecidos.slice(0, 4).join(",") }))
    .then((r) => r.trailers.map((v) => v.id))
    .catch(() => { guardados.delete(chave); return conhecidos; });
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

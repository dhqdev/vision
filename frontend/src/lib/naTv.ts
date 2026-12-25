/**
 * Jogar para a TV: com o Vision aberto na TV (mesma conta), um toque no
 * celular e o título continua lá, do mesmo ponto. O celular vira o controle.
 *
 * O servidor só passa os recados (/api/remote/…). Aqui fica o que os dois
 * lados usam: o que a TV conta do que está passando, o que o celular pede e,
 * no celular, qual TV ele está controlando. O lado da TV é tv/remoto.ts.
 */
import { enc, get, post } from "../api";
import type { PlayState } from "../pages/Detail";
import type { StreamItem } from "../types";

/** O que a TV conta do player dela. */
export interface EstadoDaTv {
  type: string;
  id: string;
  videoId: string;
  nome: string;
  episodio?: string;
  poster?: string;
  fundo?: string;
  tocando: boolean;
  carregando: boolean;
  posicao: number;
  duracao: number;
  proximo: boolean;
  aoVivo: boolean;
  /** O vídeo não abriu, ou parou de vez: o recado que está na tela da TV. */
  erro?: string;
}
export interface TvLigada { id: string; name: string; state: EstadoDaTv | null; age: number; rev: number }
export type PedidoDaTv =
  | { type: "play"; play: PlayState; position: number }
  | { type: "pause" | "resume" | "next" | "stop" }
  | { type: "seek"; position: number }
  | { type: "skip"; seconds: number };

/* ───────────── O player desta TV (quem fala com o servidor é tv/remoto.ts) ───────────── */

export interface PlayerDaTv {
  estado: () => EstadoDaTv;
  tocar: () => void;
  pausar: () => void;
  pular: (s: number) => void;
  irPara: (t: number) => void;
  proximo: () => void;
  parar: () => void;
}
let player: PlayerDaTv | null = null;
let avisar: () => void = () => undefined;
export const playerDaTv = () => player;
export const aoMudarNaTv = (f: () => void) => { avisar = f; };
/** Algo mudou no player (pausou, trocou de título…): o celular fica sabendo. */
export const mudouNaTv = () => avisar();
export function ligarPlayerDaTv(p: PlayerDaTv): () => void {
  player = p;
  avisar();
  return () => {
    if (player === p) player = null;
    avisar();
  };
}

/* ───────────── O celular ───────────── */

export const tvsLigadas = () => get<{ tvs: TvLigada[] }>("/api/remote/tvs").then((r) => r.tvs);
/** A TV recebeu? (false: está na lista, mas não respondeu) */
export const pedirNaTv = (id: string, p: PedidoDaTv) => post<{ taken: boolean }>(`/api/remote/tvs/${enc(id)}`, p).then((r) => r.taken);
/** Como a TV está agora; com `rev`, espera algo mudar. */
export const olharTv = (id: string, rev?: number) => get<TvLigada>(`/api/remote/tvs/${enc(id)}${rev === undefined ? "" : `?rev=${rev}`}`);

const tocaNaTv = (x: StreamItem) => ["http", "hls"].includes(x.playback.kind) || (x.playback.kind === "torrent" && !!x.playback.url);
export const daParaMandar = (s: PlayState) => tocaNaTv(s.item);

/** O que vai para a TV: a mesma versão e algumas reservas, sem o que só vale neste aparelho. */
function paraEnviar(s: PlayState): PlayState {
  const limpa = (x: StreamItem): StreamItem => ({ ...x, subtitles: x.subtitles?.slice(0, 20) });
  return {
    ...s, item: limpa(s.item), alternatives: (s.alternatives ?? []).filter((x) => x !== s.item && tocaNaTv(x)).slice(0, 8).map(limpa),
    voltarPara: undefined, aviso: undefined, perfil: undefined, resumeAt: undefined,
  };
}
export const mandarParaTv = (id: string, s: PlayState, posicao: number) => pedirNaTv(id, { type: "play", play: paraEnviar(s), position: Math.max(0, posicao) });

/** A TV que este aparelho controla, e o que foi mandado para ela (para poder trazer de volta). */
export interface Controlando { tv: { id: string; name: string }; play: PlayState | null; aberto: boolean; desde: number }
const CHAVE = "vision.na-tv";
let agora: Controlando | null = (() => {
  try {
    const c = JSON.parse(sessionStorage.getItem(CHAVE) || "null") as Controlando | null;
    return c && { ...c, aberto: false };
  } catch { return null; }
})();
const ouvintes = new Set<() => void>();
export const controlando = () => agora;
export const aoControlar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export function controlar(c: Controlando | null) {
  agora = c;
  try {
    if (c) sessionStorage.setItem(CHAVE, JSON.stringify(c));
    else sessionStorage.removeItem(CHAVE);
  } catch { /* sem espaço: vale só nesta página */ }
  ouvintes.forEach((f) => f());
}

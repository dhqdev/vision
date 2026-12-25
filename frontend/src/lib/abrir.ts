/** Abrir a ficha de um título e dar o play, com as mesmas rotas do Vision. */
import { href, navigate, withQuery } from "../router";
import type { MetaPreview, TmdbDetails } from "../types";
import { aquecer } from "./aquecer";

/**
 * O que o cartão já sabia do título (capa, fundo, nome, ano...): a ficha abre com isso enquanto o resto chega.
 * `details`: a ficha em português, quando a tela de onde se veio já a tinha (a vitrine da TV).
 */
export type PreviaDaFicha = Pick<MetaPreview, "type" | "id" | "name"> & Partial<Pick<MetaPreview, "poster" | "background" | "logo" | "releaseInfo" | "imdbRating" | "description" | "genres">> & { details?: TmdbDetails };
const previas = new Map<string, PreviaDaFicha>();

export function lembrarPrevia(m: PreviaDaFicha) {
  previas.delete(`${m.type}/${m.id}`);
  previas.set(`${m.type}/${m.id}`, m);
  if (previas.size > 60) previas.delete(previas.keys().next().value as string);
}
export const previaGuardada = (type: string, id: string): PreviaDaFicha | null => previas.get(`${type}/${id}`) ?? null;

/** Abre a ficha de um título que está na tela: ela já abre com a capa, o nome e o ano dele. */
export function abrirTitulo(m: PreviaDaFicha) {
  lembrarPrevia(m);
  abrirFicha(m.type, m.id, m.releaseInfo);
}

export function rotaFicha(type: string, id: string, extra?: { video?: string; play?: boolean }): string {
  const base = href("detail", type, id).slice(1);
  return withQuery(base, { video: extra?.video, play: extra?.play ? 1 : undefined });
}

function abrirFicha(type: string, id: string, ano?: string | number) {
  aquecer(type, id, { ano });
  navigate(rotaFicha(type, id));
}

/** Abre a ficha já tocando a melhor fonte (o mesmo "Assistir agora" da ficha). */
export function assistir(type: string, id: string, video?: string, ano?: string | number) {
  aquecer(type, id, { video, ano });
  navigate(rotaFicha(type, id, { video, play: true }));
}

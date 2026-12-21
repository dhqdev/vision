/** Abrir a ficha de um título e dar o play, com as mesmas rotas do Vision. */
import { href, navigate, withQuery } from "../router";
import { aquecer } from "./aquecer";

export function rotaFicha(type: string, id: string, extra?: { video?: string; play?: boolean }): string {
  const base = href("detail", type, id).slice(1);
  return withQuery(base, { video: extra?.video, play: extra?.play ? 1 : undefined });
}

export function abrirFicha(type: string, id: string, ano?: string | number) {
  aquecer(type, id, { ano });
  navigate(rotaFicha(type, id));
}

/** Abre a ficha já tocando a melhor fonte (o mesmo "Assistir agora" da ficha). */
export function assistir(type: string, id: string, video?: string, ano?: string | number) {
  aquecer(type, id, { video, ano });
  navigate(rotaFicha(type, id, { video, play: true }));
}

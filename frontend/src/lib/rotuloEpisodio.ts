/**
 * O nome do episódio em português no player ("T1E5 · Os Sete Reinos"): a lista
 * da série vem do add-on em inglês, e a ficha já mostra o do TMDB.
 */
import { useEffect, useState } from "react";
import { enc, get } from "../api";
import type { TmdbEpisode } from "../types";

const temporadas = new Map<string, Promise<TmdbEpisode[]>>();

function temporada(id: string, n: string): Promise<TmdbEpisode[]> {
  const chave = `${id}/${n}`;
  let p = temporadas.get(chave);
  if (!p) {
    p = get<{ episodes?: TmdbEpisode[] }>(`/api/details/series/${enc(id)}/season/${n}`).then((r) => r.episodes ?? []);
    p.catch(() => temporadas.delete(chave));
    temporadas.set(chave, p);
  }
  return p;
}

export function useRotuloEpisodio(type: string, id: string, rotulo?: string): string | undefined {
  const [achado, setAchado] = useState<{ de: string; nome: string } | null>(null);
  useEffect(() => {
    const m = /^T(\d+)E(\d+)/.exec(rotulo ?? "");
    if (!m || !rotulo || type !== "series" || !/^tt\d+$/.test(id)) return;
    let vivo = true;
    temporada(id, m[1]).then((eps) => {
      const nome = eps.find((e) => e.episode === Number(m[2]))?.name;
      if (vivo && nome) setAchado({ de: rotulo, nome: `${m[0]} · ${nome}` });
    }).catch(() => undefined);
    return () => { vivo = false; };
  }, [type, id, rotulo]);
  return achado && achado.de === rotulo ? achado.nome : rotulo;
}

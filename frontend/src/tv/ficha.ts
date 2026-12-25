/** A ficha em português (TMDB) do título em foco na TV: pedida quando o controle para nele e guardada. */
import { useEffect, useState } from "react";
import { enc, get } from "../api";
import { abrirTitulo, type PreviaDaFicha } from "../lib/abrir";
import { chaveDe } from "../lib/inicio";
import type { MetaPreview, TmdbDetails } from "../types";

const fichas = new Map<string, TmdbDetails | null>();
const pedidos = new Map<string, Promise<TmdbDetails | null>>();
const temFicha = (t: string) => t === "movie" || t === "series";

export function guardarFicha(m: { type: string; id: string }, d: TmdbDetails | null) {
  fichas.set(chaveDe(m), d);
  if (fichas.size > 300) fichas.delete(fichas.keys().next().value as string);
}

export function buscarFicha(m: { type: string; id: string }): Promise<TmdbDetails | null> {
  const k = chaveDe(m);
  if (fichas.has(k)) return Promise.resolve(fichas.get(k) ?? null);
  let p = pedidos.get(k);
  if (!p) {
    p = get<{ details: TmdbDetails }>(`/api/details/${enc(m.type)}/${enc(m.id)}`).then((r) => r.details).catch(() => null)
      .then((d) => { guardarFicha(m, d); pedidos.delete(k); return d; });
    pedidos.set(k, p);
  }
  return p;
}

/** O título com a ficha em português que a TV já tem dele: a tela que abrir já nasce preenchida. */
export const comFicha = (m: PreviaDaFicha): PreviaDaFicha => ({ ...m, details: fichas.get(chaveDe(m)) ?? undefined });
/** Abre a página de um título que está na tela. */
export const abrirNaTv = (m: PreviaDaFicha) => abrirTitulo(comFicha(m));

/**
 * A ficha do título, depois de `espera` ms parado nele. undefined: ainda não
 * chegou (a sinopse em inglês do add-on espera um pouco por ela); null: não há.
 */
export function useFicha(m: MetaPreview | null, espera = 180): TmdbDetails | null | undefined {
  const k = m && temFicha(m.type) ? chaveDe(m) : "";
  const [, redesenhar] = useState(0);
  const [desistiu, setDesistiu] = useState("");
  useEffect(() => {
    if (!m || !k || fichas.has(k)) return;
    let vivo = true;
    const pedir = window.setTimeout(() => { void buscarFicha(m).then(() => { if (vivo) redesenhar((n) => n + 1); }); }, espera);
    const limite = window.setTimeout(() => { if (vivo) setDesistiu(k); }, espera + 900);
    return () => { vivo = false; window.clearTimeout(pedir); window.clearTimeout(limite); };
  }, [k, espera]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!m) return undefined;
  if (!k) return null;
  return fichas.has(k) ? fichas.get(k) : desistiu === k ? null : undefined;
}

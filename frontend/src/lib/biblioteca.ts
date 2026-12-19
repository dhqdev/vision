/**
 * "Minha lista": quais títulos estão na biblioteca, para os botões de + dos
 * cartões e da prévia. Usa as mesmas rotas da página Biblioteca e da ficha
 * (GET /api/library, PUT e DELETE /api/library/{type}/{id}).
 */
import { useSyncExternalStore } from "react";
import { del, enc, get, put } from "../api";
import type { LibraryItem } from "../types";

let ids = new Set<string>();
let carregado = false;
let carregando: Promise<void> | null = null;
let versao = 0;
const ouvintes = new Set<() => void>();
const avisar = () => { versao++; ouvintes.forEach((f) => f()); };
const chave = (type: string, id: string) => `${type}/${id}`;

export function carregarBiblioteca(forcar = false): Promise<void> {
  if (carregando && !forcar) return carregando;
  if (carregado && !forcar) return Promise.resolve();
  carregando = get<{ items: LibraryItem[] }>("/api/library")
    .then((r) => {
      ids = new Set(r.items.filter((i) => !i.removed).map((i) => chave(i.type, i.id)));
      carregado = true;
      avisar();
    })
    .catch(() => undefined)
    .finally(() => { carregando = null; });
  return carregando;
}

export function esquecerBiblioteca() {
  ids = new Set();
  carregado = false;
  avisar();
}

export function naLista(type: string, id: string): boolean {
  return ids.has(chave(type, id));
}

/** Marca na hora (a ficha já sabe o estado pelo /api/meta). */
export function marcarNaLista(type: string, id: string, sim: boolean) {
  const k = chave(type, id);
  if (sim === ids.has(k)) return;
  ids = new Set(ids);
  if (sim) ids.add(k);
  else ids.delete(k);
  avisar();
}

export async function alternarNaLista(m: { type: string; id: string; name: string; poster?: string; posterShape?: string }): Promise<boolean> {
  const estava = naLista(m.type, m.id);
  marcarNaLista(m.type, m.id, !estava);
  try {
    if (estava) await del(`/api/library/${enc(m.type)}/${enc(m.id)}`);
    else await put(`/api/library/${enc(m.type)}/${enc(m.id)}`, { name: m.name, poster: m.poster, posterShape: m.posterShape });
    return !estava;
  } catch (e) {
    marcarNaLista(m.type, m.id, estava);
    throw e;
  }
}

const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

/** Redesenha quando a lista muda. */
export function useBiblioteca(): number {
  return useSyncExternalStore(assinar, () => versao);
}

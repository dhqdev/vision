/**
 * As seções do app que têm conteúdo. A lista fica guardada no aparelho (por
 * conta): as abas já nascem certas, em vez de aparecerem todas e uma sumir
 * depois, quando o servidor responde. A cada visita ela é pedida de novo.
 */
import { useEffect, useState } from "react";
import { currentUser, get } from "../api";
import type { SectionInfo } from "../types";
import { adiantarCatalogos } from "./catalogos";

const GUARDA = "vision.secoes.v1";
interface Guardada { de: string; secoes: SectionInfo[] }
const conta = () => currentUser()?.id ?? "";
function guardada(): SectionInfo[] | null {
  try {
    const g = JSON.parse(localStorage.getItem(GUARDA) ?? "null") as Guardada | null;
    return g && g.de && g.de === conta() ? g.secoes : null;
  } catch { return null; }
}

let dono = conta();
let cache: SectionInfo[] | null = guardada();
/** O servidor já respondeu nesta visita (o guardado serve só até lá). */
let conferido = false;
let pedido: Promise<SectionInfo[]> | null = null;
const ouvintes = new Set<(s: SectionInfo[]) => void>();
/** Saiu de uma conta e entrou em outra sem recarregar: as seções da primeira não valem. */
function conferirConta() {
  if (dono === conta()) return;
  dono = conta();
  cache = guardada();
  conferido = false;
  pedido = null;
}

export function carregarSecoes(forcar = false): Promise<SectionInfo[]> {
  conferirConta();
  if (cache && conferido && !forcar) return Promise.resolve(cache);
  if (!pedido || forcar) {
    pedido = get<{ sections: SectionInfo[] }>("/api/sections")
      .then((r) => {
        conferido = true;
        // Igual ao guardado: o mesmo objeto, e nada redesenha.
        if (cache && JSON.stringify(cache) === JSON.stringify(r.sections)) return cache;
        cache = r.sections;
        try { localStorage.setItem(GUARDA, JSON.stringify({ de: conta(), secoes: r.sections } satisfies Guardada)); } catch { /* sem espaço: só na memória */ }
        ouvintes.forEach((f) => f(r.sections));
        return r.sections;
      })
      .then((secoes) => {
        // Com a primeira tela já no lugar, os gêneros das outras abas.
        window.setTimeout(() => adiantarCatalogos(["movie", "series", "anime"].filter((id) => temSecao(secoes, id))), 2500);
        return secoes;
      })
      .catch(() => cache ?? [])
      .finally(() => { pedido = null; });
  }
  return pedido;
}

/** null enquanto não sabe (as abas aparecem todas até lá). */
export function useSecoes(): SectionInfo[] | null {
  const [s, setS] = useState<SectionInfo[] | null>(() => { conferirConta(); return cache; });
  useEffect(() => {
    ouvintes.add(setS);
    void carregarSecoes();
    return () => { ouvintes.delete(setS); };
  }, []);
  return s;
}

export const temSecao = (lista: SectionInfo[] | null, id: string) => lista === null || lista.some((s) => s.id === id);

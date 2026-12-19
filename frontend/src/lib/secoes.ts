/** As seções do app que têm conteúdo (pedidas uma vez e guardadas). */
import { useEffect, useState } from "react";
import { get } from "../api";
import type { SectionInfo } from "../types";

let cache: SectionInfo[] | null = null;
let pedido: Promise<SectionInfo[]> | null = null;
const ouvintes = new Set<(s: SectionInfo[]) => void>();

export function carregarSecoes(forcar = false): Promise<SectionInfo[]> {
  if (cache && !forcar) return Promise.resolve(cache);
  if (!pedido || forcar) {
    pedido = get<{ sections: SectionInfo[] }>("/api/sections")
      .then((r) => {
        cache = r.sections;
        ouvintes.forEach((f) => f(r.sections));
        return r.sections;
      })
      .catch(() => cache ?? [])
      .finally(() => { pedido = null; });
  }
  return pedido;
}

/** null enquanto não sabe (as abas aparecem todas até lá). */
export function useSecoes(): SectionInfo[] | null {
  const [s, setS] = useState<SectionInfo[] | null>(cache);
  useEffect(() => {
    ouvintes.add(setS);
    void carregarSecoes();
    return () => { ouvintes.delete(setS); };
  }, []);
  return s;
}

export const temSecao = (lista: SectionInfo[] | null, id: string) => lista === null || lista.some((s) => s.id === id);

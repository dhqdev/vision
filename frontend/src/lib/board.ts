/**
 * As fileiras do board, aparecendo aos poucos: o servidor responde em até
 * 3 s com o que já tem (do cache, na hora) e marca `pending` os catálogos que
 * ainda não chegaram. Aqui elas aparecem como esqueleto e são pedidas de novo
 * em segundo plano, sem travar a tela, até chegarem (ou desistirmos).
 */
import { useEffect, useRef, useState } from "react";
import { errorMessage, get } from "../api";
import { withQuery } from "../router";
import type { CatalogRow } from "../types";

interface Board { rows: CatalogRow[]; pending?: number }

const memoria = new Map<string, { rows: CatalogRow[]; em: number }>();
const chave = (r: { addon: { key: string }; type: string; id: string }) => `${r.addon.key}/${r.type}/${r.id}`;

/** Fileiras que valem mostrar: com itens, ou ainda carregando. Erros ficam para o Super Admin. */
export const visiveis = (rows: CatalogRow[]) => rows.filter((r) => !r.error && (r.items.length > 0 || r.pending));

export function useBoard(params: Record<string, string | number | undefined> | null) {
  const url = params ? withQuery("/api/board", params) : "";
  const guardado = url ? memoria.get(url) : undefined;
  const [rows, setRows] = useState<CatalogRow[] | null>(guardado?.rows ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!guardado && !!url);
  const [tentativa, setTentativa] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!url) { setRows(null); setLoading(false); return; }
    const id = ++seq.current;
    const vivo = () => id === seq.current;
    const memo = memoria.get(url);
    setRows(memo?.rows ?? null);
    setLoading(!memo);
    setError(null);
    let timer = 0;
    const aplicar = (b: Board) => {
      if (!vivo()) return;
      setRows((antes) => {
        // Mantém a ordem das fileiras; troca as que chegaram.
        if (!antes) return b.rows;
        const novas = new Map(b.rows.map((r) => [chave(r), r]));
        const juntas = antes.map((r) => {
          const n = novas.get(chave(r));
          return n && !(n.pending && !r.pending) ? n : r;
        });
        for (const r of b.rows) if (!antes.some((a) => chave(a) === chave(r))) juntas.push(r);
        memoria.set(url, { rows: juntas, em: Date.now() });
        return juntas;
      });
      if (!memoria.has(url)) memoria.set(url, { rows: b.rows, em: Date.now() });
    };
    const pedir = (rodada: number) => {
      get<Board>(url)
        .then((b) => {
          aplicar(b);
          if (!vivo()) return;
          setLoading(false);
          if ((b.pending ?? 0) > 0 && rodada < 4) timer = window.setTimeout(() => pedir(rodada + 1), 2500 + rodada * 1500);
          else if (rodada >= 4) setRows((rs) => rs && rs.map((r) => (r.pending ? { ...r, pending: false } : r)));
        })
        .catch((e) => {
          if (!vivo()) return;
          setLoading(false);
          if (!memoria.has(url)) setError(errorMessage(e));
        });
    };
    pedir(0);
    return () => { seq.current++; window.clearTimeout(timer); };
  }, [url, tentativa]);

  return { rows, error, loading, reload: () => { memoria.delete(url); setTentativa((t) => t + 1); } };
}

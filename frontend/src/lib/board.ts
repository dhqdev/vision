/**
 * As fileiras do board, aparecendo aos poucos: o servidor responde em 1 s se
 * já dá para encher a tela (em até 3 s, se não dá) com o que já tem (do cache, na hora) e marca `pending` os catálogos que
 * ainda não chegaram. Aqui elas aparecem como esqueleto e são pedidas de novo
 * em segundo plano, sem travar a tela, até chegarem (ou desistirmos).
 *
 * Abrir o app: as últimas fileiras deste perfil ficam guardadas no aparelho
 * (enxutas) e aparecem na hora, com as capas já no cache do navegador; as
 * novas chegam por trás e trocam sem piscar.
 */
import { useEffect, useRef, useState } from "react";
import { errorMessage, get } from "../api";
import { idAtivo } from "../perfis/perfis";
import { withQuery } from "../router";
import type { CatalogRow, MetaPreview } from "../types";

interface Board { rows: CatalogRow[]; pending?: number }

const memoria = new Map<string, { rows: CatalogRow[]; em: number }>();

/* ───── guardado no aparelho ───── */
const GUARDA = "vision.board.v1";
/** Uma semana: depois disso as fileiras guardadas não valem mais nem para começar. */
const VALIDADE_GUARDA = 7 * 24 * 3600_000;
const chaveGuarda = (url: string) => `${idAtivo()}|${url}`;
type Guardados = Record<string, { rows: CatalogRow[]; em: number }>;
let guardados: Guardados | null = null;
function lerGuardados(): Guardados {
  if (guardados) return guardados;
  try { guardados = JSON.parse(localStorage.getItem(GUARDA) ?? "{}") as Guardados; } catch { guardados = {}; }
  return guardados;
}
/** Só o que os cartões mostram, e no máximo 24 por fileira: cabe folgado no armazenamento. */
const enxuto = (m: MetaPreview): MetaPreview => ({
  id: m.id, type: m.type, name: m.name, poster: m.poster, background: m.background, logo: m.logo, posterShape: m.posterShape,
  releaseInfo: m.releaseInfo, imdbRating: m.imdbRating, genres: m.genres?.slice(0, 3), runtime: m.runtime,
  description: m.description && m.description.length > 240 ? `${m.description.slice(0, 237)}…` : m.description,
});
let gravarDepois = 0;
function guardar(url: string, rows: CatalogRow[]) {
  const prontas = rows.filter((r) => !r.pending && !r.error && r.items.length > 0)
    .map((r) => ({ ...r, items: r.items.slice(0, 24).map(enxuto) }));
  if (!prontas.length) return;
  const g = lerGuardados();
  g[chaveGuarda(url)] = { rows: prontas, em: Date.now() };
  // Só as 6 mais recentes (perfis e telas diferentes).
  const chaves = Object.keys(g).sort((a, b) => g[b].em - g[a].em);
  for (const k of chaves.slice(6)) delete g[k];
  window.clearTimeout(gravarDepois);
  gravarDepois = window.setTimeout(() => {
    try { localStorage.setItem(GUARDA, JSON.stringify(g)); } catch { /* armazenamento cheio: fica só na memória */ }
  }, 800);
}
function guardado(url: string): { rows: CatalogRow[]; em: number } | undefined {
  const memo = memoria.get(url);
  if (memo) return memo;
  const g = lerGuardados()[chaveGuarda(url)];
  if (!g || Date.now() - g.em > VALIDADE_GUARDA) return undefined;
  return g;
}
const chave = (r: { addon: { key: string }; type: string; id: string }) => `${r.addon.key}/${r.type}/${r.id}`;

/** Fileiras que valem mostrar: com itens, ou ainda carregando. Erros ficam para o Super Admin. */
export const visiveis = (rows: CatalogRow[]) => rows.filter((r) => !r.error && (r.items.length > 0 || r.pending));

export function useBoard(params: Record<string, string | number | undefined> | null) {
  const url = params ? withQuery("/api/board", params) : "";
  const inicial = url ? guardado(url) : undefined;
  const [rows, setRows] = useState<CatalogRow[] | null>(inicial?.rows ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!inicial && !!url);
  const [tentativa, setTentativa] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!url) { setRows(null); setLoading(false); return; }
    const id = ++seq.current;
    const vivo = () => id === seq.current;
    const memo = guardado(url);
    setRows(memo?.rows ?? null);
    setLoading(!memo);
    setError(null);
    let timer = 0;
    const aplicar = (b: Board) => {
      if (!vivo()) return;
      setRows((antes) => {
        // A ordem é a do servidor (fileiras que saíram somem); uma fileira que
        // ainda está chegando fica com o que já se tinha dela, em vez do esqueleto.
        if (!antes) return b.rows;
        const velhas = new Map(antes.map((r) => [chave(r), r]));
        const juntas = b.rows.map((n) => {
          const r = velhas.get(chave(n));
          return r && n.pending && !r.pending ? r : n;
        });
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
          guardar(url, memoria.get(url)?.rows ?? b.rows);
          if ((b.pending ?? 0) > 0 && rodada < 5) timer = window.setTimeout(() => pedir(rodada + 1), 1200 + rodada * 1500);
          else if (rodada >= 5) setRows((rs) => rs && rs.map((r) => (r.pending ? { ...r, pending: false } : r)));
        })
        .catch((e) => {
          if (!vivo()) return;
          setLoading(false);
          if (!memoria.has(url) && !guardado(url)) setError(errorMessage(e));
        });
    };
    pedir(0);
    return () => { seq.current++; window.clearTimeout(timer); };
  }, [url, tentativa]);

  return { rows, error, loading, reload: () => { memoria.delete(url); setTentativa((t) => t + 1); } };
}

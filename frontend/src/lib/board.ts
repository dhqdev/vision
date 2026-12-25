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

const memoria = new Map<string, { rows: CatalogRow[]; em: number; faltam?: number }>();

/* ───── guardado no aparelho ───── */
const GUARDA = "vision.board.v2";
/** Até a versão 0.36 as telas todas ficavam num pacote só: guardar uma reescrevia as outras (1 MB na TV). */
const GUARDA_ANTIGA = "vision.board.v1";
/** Uma semana: depois disso as fileiras guardadas não valem mais nem para começar. */
const VALIDADE_GUARDA = 7 * 24 * 3600_000;
const chaveGuarda = (url: string) => `${idAtivo()}|${url}`;
interface Guardado { rows: CatalogRow[]; em: number }
/** Quando cada tela foi guardada; as fileiras dela ficam em `GUARDA|tela`. */
let indice: Record<string, number> | null = null;
function lerIndice(): Record<string, number> {
  if (indice) return indice;
  try { indice = JSON.parse(localStorage.getItem(GUARDA) ?? "null") as Record<string, number> | null; } catch { indice = null; }
  if (indice) return indice;
  indice = {};
  try {
    const antigas = JSON.parse(localStorage.getItem(GUARDA_ANTIGA) ?? "null") as Record<string, Guardado> | null;
    if (antigas) {
      localStorage.removeItem(GUARDA_ANTIGA);
      for (const k of Object.keys(antigas)) { indice[k] = antigas[k].em; localStorage.setItem(`${GUARDA}|${k}`, JSON.stringify(antigas[k])); }
      localStorage.setItem(GUARDA, JSON.stringify(indice));
    }
  } catch { /* sem espaço ou estragado: começa do zero */ }
  return indice;
}
/** Só o que os cartões mostram, e no máximo 24 por fileira: cabe folgado no armazenamento. */
const enxuto = (m: MetaPreview): MetaPreview => ({
  id: m.id, type: m.type, name: m.name, poster: m.poster, background: m.background, logo: m.logo, posterShape: m.posterShape,
  releaseInfo: m.releaseInfo, imdbRating: m.imdbRating, genres: m.genres?.slice(0, 3), runtime: m.runtime,
  description: m.description && m.description.length > 240 ? `${m.description.slice(0, 237)}…` : m.description,
});
const gravarDepois = new Map<string, number>();
/** O que já está gravado (a assinatura): igual, não grava de novo. */
const gravadas = new Map<string, string>();
function guardar(url: string, rows: CatalogRow[]) {
  const k = chaveGuarda(url);
  const prontas = rows.filter((r) => !r.pending && !r.error && r.items.length > 0);
  if (!prontas.length) return;
  const marca = assinatura(prontas);
  if (gravadas.get(k) === marca) return;
  window.clearTimeout(gravarDepois.get(k));
  // Com a tela já parada: escrever no aparelho segura a página por um instante, e na TV isso aparece.
  gravarDepois.set(k, window.setTimeout(() => {
    gravarDepois.delete(k);
    const g = lerIndice();
    g[k] = Date.now();
    // Só as 6 mais recentes (perfis e telas diferentes).
    const sobrando = Object.keys(g).sort((a, b) => g[b] - g[a]).slice(6);
    try {
      for (const x of sobrando) { delete g[x]; localStorage.removeItem(`${GUARDA}|${x}`); }
      localStorage.setItem(`${GUARDA}|${k}`, JSON.stringify({ rows: prontas.map((r) => ({ ...r, items: r.items.slice(0, 24).map(enxuto) })), em: g[k] }));
      localStorage.setItem(GUARDA, JSON.stringify(g));
      gravadas.set(k, marca);
    } catch { /* armazenamento cheio: fica só na memória */ }
  }, 2500));
}
function guardado(url: string): Guardado | undefined {
  const memo = memoria.get(url);
  if (memo) return memo;
  const k = chaveGuarda(url);
  const em = lerIndice()[k];
  if (!em || Date.now() - em > VALIDADE_GUARDA) return undefined;
  if (lidas.has(k)) return lidas.get(k) ?? undefined;
  let g: Guardado | null = null;
  try { g = JSON.parse(localStorage.getItem(`${GUARDA}|${k}`) ?? "null") as Guardado | null; } catch { /* estragado */ }
  lidas.set(k, g);
  if (g) gravadas.set(k, assinatura(g.rows));
  return g ?? undefined;
}
/** As telas lidas do aparelho nesta visita (cada uma é lida uma vez). */
const lidas = new Map<string, Guardado | null>();
/** O que se vê das fileiras, num texto só: igual ao de antes, a tela nem redesenha. */
const assinatura = (rows: CatalogRow[]) => rows.map((r) => `${chave(r)}:${r.name}${r.pending ? "?" : ""}${r.error ? "!" : ""}=${r.items.map((m) => `${m.id}~${m.name}~${m.poster ?? ""}~${m.background ?? ""}`).join(",")}`).join("|");
const chave = (r: { addon: { key: string }; type: string; id: string }) => `${r.addon.key}/${r.type}/${r.id}`;

/** Fileiras que valem mostrar: com itens, ou ainda carregando. Erros ficam para o Super Admin. */
export const visiveis = (rows: CatalogRow[]) => rows.filter((r) => !r.error && (r.items.length > 0 || r.pending));

/** Junta a resposta nova ao que se tinha, e lembra. Devolve o mesmo objeto de antes quando nada mudou. */
function juntar(url: string, b: Board, antes: CatalogRow[] | null | undefined): CatalogRow[] {
  // A ordem é a do servidor (fileiras que saíram somem); uma fileira que
  // ainda está chegando fica com o que já se tinha dela, em vez do esqueleto.
  const velhas = new Map((antes ?? []).map((r) => [chave(r), r]));
  let rows = b.rows.map((n) => {
    const r = velhas.get(chave(n));
    return r && n.pending && !r.pending ? r : n;
  });
  if (antes && assinatura(antes) === assinatura(rows)) rows = antes;
  memoria.set(url, { rows, em: Date.now(), faltam: b.pending ?? 0 });
  return rows;
}

const urlDoBoard = (params: Record<string, string | number | undefined>) => withQuery("/api/board", params);

/** Pede as fileiras de uma tela que ainda não abriu e deixa guardadas: ao abrir, aparecem na hora. */
export async function adiantarBoard(params: Record<string, string | number | undefined>): Promise<CatalogRow[]> {
  const url = urlDoBoard(params);
  const memo = memoria.get(url);
  if (memo) return memo.rows;
  const b = await get<Board>(url);
  const rows = juntar(url, b, guardado(url)?.rows);
  guardar(url, rows);
  return rows;
}

/** `fresco`: por quanto tempo (ms) o que já veio nesta visita dispensa pedir de novo. */
export function useBoard(params: Record<string, string | number | undefined> | null, fresco = 0) {
  const url = params ? urlDoBoard(params) : "";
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
    const pedir = (rodada: number) => {
      get<Board>(url)
        .then((b) => {
          // Mesmo que a pessoa já tenha saído da tela: da próxima vez ela abre com isto.
          const juntas = juntar(url, b, guardado(url)?.rows);
          guardar(url, juntas);
          if (!vivo()) return;
          setRows(juntas);
          setLoading(false);
          if ((b.pending ?? 0) > 0 && rodada < 5) timer = window.setTimeout(() => pedir(rodada + 1), 1200 + rodada * 1500);
          else if (rodada >= 5) setRows((rs) => rs && rs.map((r) => (r.pending ? { ...r, pending: false } : r)));
        })
        .catch((e) => {
          if (!vivo()) return;
          setLoading(false);
          if (!memoria.has(url) && !guardado(url)) setError(errorMessage(e));
        });
    };
    const agora = memoria.get(url);
    if (!agora || agora.faltam || Date.now() - agora.em >= fresco) pedir(0);
    return () => { seq.current++; window.clearTimeout(timer); };
  }, [url, tentativa]); // eslint-disable-line react-hooks/exhaustive-deps

  return { rows, error, loading, reload: () => { memoria.delete(url); setTentativa((t) => t + 1); } };
}

/**
 * A busca enquanto se digita, a mesma na barra, na tela de busca e na TV.
 *
 * A cada letra o servidor responde na hora com os títulos que já conhece
 * (/api/search/suggest: aceita erro de digitação, falta de acento, palavras
 * juntas) e com frases que completam o que foi escrito ("filmes de te" → "Filmes
 * de terror"). Quando a pessoa para um instante, vem a busca nos add-ons, que
 * completa a lista: primeiro o que já chegou, e de novo enquanto faltar algum.
 * Ela também entende pedidos ("comédias dos anos 90", "filmes com Tom Hanks") e
 * diz o que entendeu. O que está na tela só sai quando há outra coisa para pôr no lugar.
 */
import { useEffect, useRef, useState } from "react";
import { enc, errorMessage, get, post } from "../api";
import type { CatalogRow, MetaPreview } from "../types";
import { queTocamAqui } from "./aoVivo";

/** Parou de digitar por este tempo: busca nos add-ons. */
const PAROU_MS = 260;
/** Faltou add-on responder: pergunta de novo, cada vez mais espaçado. */
const DE_NOVO_MS = [500, 700, 1000, 1500, 2000, 3000];
/** Voltou para um termo de há pouco: a resposta já está aqui. */
const VALE_MS = 5 * 60_000;
const GUARDADOS = 60;

/** Ator, atriz ou quem dirige. */
export interface Pessoa { id: number; name: string; photo?: string }

export interface Achados {
  /** O termo a que os títulos respondem. */
  q: string;
  itens: MetaPreview[];
  /** Por catálogo (só da busca completa). */
  linhas: CatalogRow[];
  /** O termo com os erros de digitação consertados. */
  corrigido: string;
  /** O pedido como o servidor entendeu ("Filmes de terror dos anos 90"); vazio quando o termo é só um nome. */
  entendido: string;
  /** Quem tem esse nome no cinema e na TV. */
  pessoas: Pessoa[];
  /** Veio da busca de verdade; antes dela, são só as sugestões. */
  daBusca: boolean;
  /** Todos os add-ons já responderam. */
  completo: boolean;
}

interface Sugestoes { items: MetaPreview[]; corrected?: string; phrases?: string[] }
/** `late`: os títulos do pedido ainda não chegaram; o que veio só tem as palavras dele no nome. */
interface Completa { rows: CatalogRow[]; merged: MetaPreview[]; corrected?: string; pending?: number; understood?: string; people?: Pessoa[]; late?: boolean }

/** Frases para quem ainda não digitou nada, mostrando o que dá para pedir (mudam a cada dia). */
export const IDEIAS_DE_BUSCA = "/api/search/ideas";
/** O que se busca ao escolher uma pessoa (na busca, ou no elenco de um título). */
export const buscaDaPessoa = (nome: string) => `Filmes e séries com ${nome}`;

const guardados = new Map<string, { em: number; a: Achados }>();
const guardar = (a: Achados) => {
  guardados.delete(a.q);
  guardados.set(a.q, { em: Date.now(), a });
  if (guardados.size > GUARDADOS) guardados.delete(guardados.keys().next().value as string);
};
const lembrar = (q: string) => {
  const g = guardados.get(q);
  return g && Date.now() - g.em < VALE_MS ? g.a : null;
};

const SEM_FRASES: string[] = [];
const mesmoTexto = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function useBusca(termo: string): { achados: Achados | null; frases: string[]; buscando: boolean; erro: string | null } {
  const t = termo.trim().replace(/\s+/g, " ").slice(0, 100);
  const [achados, setAchados] = useState<Achados | null>(null);
  const [frases, setFrases] = useState<{ q: string; lista: string[] }>({ q: "", lista: SEM_FRASES });
  const [erro, setErro] = useState<string | null>(null);
  /** O que a pessoa digitou por último: resposta de um termo que ela já largou não entra. */
  const agora = useRef(t);
  agora.current = t;

  useEffect(() => {
    setErro(null);
    if (!t) { setAchados(null); return; }
    const antes = lembrar(t);
    if (antes) setAchados(antes);
    let vivo = true;
    let relogio = 0;
    let veioCompleta = !!antes;

    get<Sugestoes>(`/api/search/suggest?q=${enc(t)}`).then((r) => {
      if (vivo) setFrases({ q: t, lista: (r.phrases ?? SEM_FRASES).filter((f) => !mesmoTexto(f, t)) });
      // Digitando depressa, a resposta de "ving" ainda serve para "vinga" enquanto a dela não chega.
      const serve = vivo || (agora.current.startsWith(t) && agora.current !== t);
      if (!serve || veioCompleta || !r.items.length) return;
      setAchados((a) => (a && a.q.length > t.length && agora.current.startsWith(a.q) ? a : { q: t, itens: queTocamAqui(r.items), linhas: [], corrigido: r.corrected ?? "", entendido: "", pessoas: [], daBusca: false, completo: false }));
    }).catch(() => undefined); // sem as sugestões, a busca completa ainda vem
    if (antes) return () => { vivo = false; };

    const completa = (vez: number) => {
      get<Completa>(`/api/search?q=${enc(t)}&save=false&quick=true`).then((r) => {
        if (!vivo) return;
        const falta = !!r.pending && vez < DE_NOVO_MS.length;
        const a: Achados = { q: t, itens: queTocamAqui(r.merged ?? []), linhas: (r.rows ?? []).map((l) => ({ ...l, items: queTocamAqui(l.items ?? []) })), corrigido: r.corrected ?? "", entendido: r.understood ?? "", pessoas: (r.people ?? []).filter((p) => !mesmoTexto(buscaDaPessoa(p.name), t)), daBusca: true, completo: !falta };
        if (a.completo) guardar(a);
        // Ainda sem nada (ou sem o que foi pedido) e faltando gente responder: não troca o que está na tela.
        if ((a.itens.length && !r.late) || a.completo) { veioCompleta = true; setAchados(a); }
        if (falta) relogio = window.setTimeout(() => completa(vez + 1), DE_NOVO_MS[vez]);
      }).catch((e) => { if (vivo) setErro(errorMessage(e)); });
    };
    // Uma letra só: as sugestões bastam (os add-ons devolveriam qualquer coisa).
    if (t.length > 1) relogio = window.setTimeout(() => completa(0), PAROU_MS);
    return () => { vivo = false; window.clearTimeout(relogio); };
  }, [t]);

  const atual = t ? achados : null;
  // Mudou para outra coisa ("batman" → "shrek"): o que estava na tela não serve mais.
  const serve = atual && (t.startsWith(atual.q) || atual.q.startsWith(t)) ? atual : null;
  const combinam = t && (t.startsWith(frases.q) || frases.q.startsWith(t)) ? frases.lista : SEM_FRASES;
  return { achados: serve, frases: combinam, buscando: !!t && !erro && !(serve?.q === t && (serve.completo || t.length === 1)), erro: serve ? null : erro };
}

/** Guarda o termo nas buscas recentes (uma vez por termo seguido). */
let ultimoGuardado = "";
export function guardarBusca(q: string): boolean {
  const t = q.trim();
  if (t.length < 2 || ultimoGuardado === t.toLowerCase()) return false;
  ultimoGuardado = t.toLowerCase();
  void post("/api/search/history", { q: t }).catch(() => undefined);
  return true;
}
/** Limpou o histórico: o mesmo termo pode entrar de novo. */
export const esquecerBuscaGuardada = () => { ultimoGuardado = ""; };

/** Os títulos por tipo; o tipo do que mais combina vem primeiro. */
export function porTipo(itens: readonly MetaPreview[]): [string, MetaPreview[]][] {
  const grupos = new Map<string, MetaPreview[]>();
  for (const m of itens) {
    const l = grupos.get(m.type);
    if (l) l.push(m);
    else grupos.set(m.type, [m]);
  }
  const ordem = ["movie", "series", "anime"];
  const lugar = (t: string) => (t === itens[0]?.type ? -1 : ordem.includes(t) ? ordem.indexOf(t) : 99);
  return [...grupos.entries()].sort((a, b) => lugar(a[0]) - lugar(b[0]));
}

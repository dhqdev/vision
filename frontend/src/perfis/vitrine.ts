/**
 * Os títulos em alta da semana (TMDB, pelo servidor: GET /api/trending) que
 * enfeitam a escolha de perfil. Sem TMDB configurado, vêm dos catálogos do
 * Início. Ficam guardados por 6 horas para a tela abrir já com imagem.
 */
import { useEffect, useState } from 'react';
import { get } from '../api';
import { enderecoDaImagem } from '../tv/ponte';
import type { CatalogRow } from '../types';

export interface ItemVitrine {
  titulo: string;
  tipo: 'f' | 's';
  ano: string;
  fundo: string;   // backdrop (paisagem)
  cartaz: string;  // pôster (retrato)
  resumo: string;
  /** Gêneros em português (até 3). */
  generos?: string[];
  /** Posição na lista de em alta da semana (1 = o mais visto). */
  posicao?: number;
}

const CHAVE = 'vision-vitrine-v1';
const VALIDADE = 6 * 3_600_000;

function lerCache(): { em: number; itens: ItemVitrine[] } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && Array.isArray(v.itens) ? v : null;
  } catch { return null; }
}

let pedido: Promise<ItemVitrine[]> | null = null;

type Alta = { title: string; type: string; year?: string; backdrop: string; poster: string; overview?: string; genres?: string[]; position: number };

async function buscar(): Promise<ItemVitrine[]> {
  let itens: ItemVitrine[] = [];
  try {
    const r = await get<{ items: Alta[] }>('/api/trending');
    itens = r.items.map((x) => ({
      titulo: x.title, tipo: x.type === 'movie' ? 'f' : 's', ano: x.year ?? '', fundo: x.backdrop, cartaz: x.poster,
      resumo: x.overview ?? '', generos: x.genres, posicao: x.position,
    }));
  } catch {
    // Sem TMDB: os destaques dos catálogos do Início (sem posição de "em alta").
    const r = await get<{ rows: CatalogRow[] }>('/api/board?section=home&limit=12&perAddon=1');
    const vistos = new Set<string>();
    for (const row of r.rows) {
      for (const m of row.items) {
        if (!m.background || !m.poster || vistos.has(m.id)) continue;
        vistos.add(m.id);
        itens.push({
          titulo: m.name, tipo: m.type === 'movie' ? 'f' : 's', ano: String(m.releaseInfo ?? '').slice(0, 4),
          fundo: m.background, cartaz: m.poster, resumo: m.description ?? '', generos: (m.genres ?? []).slice(0, 3),
        });
      }
    }
    itens = itens.slice(0, 20);
  }
  if (itens.length) {
    try { localStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), itens })); } catch { /* cheio */ }
  }
  return itens;
}

/** Os títulos em alta: o que está guardado já na primeira pintura, e a lista nova quando chegar. */
export function useVitrine(): ItemVitrine[] {
  const [itens, setItens] = useState<ItemVitrine[]>(() => lerCache()?.itens ?? []);
  useEffect(() => {
    const c = lerCache();
    if (c && Date.now() - c.em < VALIDADE && c.itens.length) return;
    let vivo = true;
    pedido ??= buscar().finally(() => { pedido = null; });
    pedido.then((l) => { if (vivo && l.length) setItens(l); }).catch(() => { /* fica o que tinha */ });
    return () => { vivo = false; };
  }, []);
  return itens;
}

/**
 * O destaque desta abertura do app. É o mesmo em todas as telas de perfil (não
 * troca de imagem ao ir de escolher para gerenciar, nem quando a lista nova
 * chega) e, quando dá, é o que ficou preparado na visita anterior: a imagem dele
 * já está baixada e aparece na hora (ver `prepararProximaVitrine`).
 */
const CHAVE_PROXIMO = 'vision-vitrine-proximo';
let daVisita: ItemVitrine | null = null;

const ouvintesDestaque = new Set<() => void>();

/** Troca o destaque (a escolha de perfil passa pelos títulos em alta, um de cada vez). */
export function trocarDestaque(i: ItemVitrine): void {
  daVisita = i;
  ouvintesDestaque.forEach((f) => f());
}

export function useDestaque(itens: ItemVitrine[]): ItemVitrine | null {
  const [, setV] = useState(0);
  useEffect(() => {
    const f = () => setV((n) => n + 1);
    ouvintesDestaque.add(f);
    return () => { ouvintesDestaque.delete(f); };
  }, []);
  return destaqueDaVisita(itens);
}

function destaqueDaVisita(itens: ItemVitrine[]): ItemVitrine | null {
  if (daVisita || !itens.length) return daVisita;
  const top = itens.slice(0, 10);
  let guardado: string | null = null;
  try { guardado = localStorage.getItem(CHAVE_PROXIMO); } catch { /* sem armazenamento */ }
  daVisita = top.find((i) => i.fundo === guardado) ?? top[Math.floor(Math.random() * top.length)];
  return daVisita;
}

/** A mesma regra do <picture> da escolha de perfil: pôster no celular em pé, cena larga no resto. */
export const MIDIA_CARTAZ = '(max-width: 640px), (max-aspect-ratio: 4/5)';
export const cartazGrande = (i: ItemVitrine) => i.cartaz;

let preparada = false;
/** Sorteia a imagem da próxima abertura e já a baixa, com a tela parada. Uma vez por visita. */
export function prepararProximaVitrine(atual: ItemVitrine, itens: ItemVitrine[]): void {
  if (preparada) return;
  preparada = true;
  const outros = itens.slice(0, 10).filter((i) => i.fundo !== atual.fundo);
  if (!outros.length) return;
  const proximo = outros[Math.floor(Math.random() * outros.length)];
  try { localStorage.setItem(CHAVE_PROXIMO, proximo.fundo); } catch { /* cheio */ }
  const baixar = () => {
    const img = new Image();
    img.src = enderecoDaImagem(window.matchMedia(MIDIA_CARTAZ).matches ? cartazGrande(proximo) : proximo.fundo);
  };
  const ocioso = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  window.setTimeout(() => { if (ocioso) ocioso(baixar, { timeout: 8000 }); else baixar(); }, 3000);
}


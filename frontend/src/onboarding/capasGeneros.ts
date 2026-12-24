/**
 * A capa de cada gênero do onboarding: a imagem larga de um título daquele
 * gênero, sem repetir o mesmo título em dois gêneros. Primeiro os em alta da
 * semana (/api/trending, que já vêm com os gêneros em português); para o que
 * faltar, o primeiro título do gênero nos catálogos (lib/porGenero). Ficam
 * guardadas por 3 dias para a tela abrir já com imagem.
 */
import { useEffect, useState } from 'react';
import { get } from '../api';
import { titulosDoGenero } from '../lib/porGenero';
import { GENEROS, generoDoNome } from './generos';

const CHAVE = 'vision-capas-generos-v1';
const VALIDADE = 3 * 86_400_000;
/** Faltou a capa de algum gênero (internet lenta passa dos 6 s): tenta de novo bem antes. */
const VALIDADE_INCOMPLETA = 3_600_000;

type Capas = Record<string, string>;
type Alta = { title: string; backdrop?: string; genres?: string[] };

function lerCache(): { em: number; capas: Capas } | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && v.capas && typeof v.capas === 'object' ? v : null;
  } catch { return null; }
}

let pedido: Promise<Capas> | null = null;

async function buscar(): Promise<Capas> {
  const capas: Capas = {};
  const usados = new Set<string>();
  const altas = await get<{ items: Alta[] }>('/api/trending').then((r) => r.items).catch(() => [] as Alta[]);
  for (const a of altas) {
    if (!a.backdrop || usados.has(a.title)) continue;
    const g = (a.genres ?? []).map(generoDoNome).find((x) => x && !capas[x.id]);
    if (!g) continue;
    capas[g.id] = a.backdrop;
    usados.add(a.title);
  }
  const faltam = GENEROS.filter((g) => !capas[g.id]);
  // Quatro de cada vez, e no máximo 6 s: o onboarding não fica esperando capa.
  const limite = Date.now() + 6000;
  for (let i = 0; i < faltam.length && Date.now() < limite; i += 4) {
    await Promise.all(faltam.slice(i, i + 4).map(async (g) => {
      const itens = await titulosDoGenero(g, g.id === 'reality' || g.id === 'kids' ? ['series', 'movie'] : ['movie']).catch(() => []);
      const m = itens.find((x) => x.background && !usados.has(x.name));
      if (m?.background) { capas[g.id] = m.background; usados.add(m.name); }
    }));
  }
  if (Object.keys(capas).length) {
    try { localStorage.setItem(CHAVE, JSON.stringify({ em: Date.now(), capas })); } catch { /* cheio */ }
  }
  return capas;
}

/** As capas como promessa (o onboarding espera um pouco por elas antes de abrir). */
export function carregarCapasGeneros(): Promise<Capas> {
  const c = lerCache();
  const vale = c && GENEROS.every((g) => c.capas[g.id]) ? VALIDADE : VALIDADE_INCOMPLETA;
  if (c && Date.now() - c.em < vale && Object.keys(c.capas).length) return Promise.resolve(c.capas);
  pedido ??= buscar().finally(() => { pedido = null; });
  return pedido.catch(() => c?.capas ?? {});
}

export function useCapasGeneros(): Capas {
  const [capas, setCapas] = useState<Capas>(() => lerCache()?.capas ?? {});
  useEffect(() => {
    let vivo = true;
    carregarCapasGeneros().then((x) => { if (vivo && Object.keys(x).length) setCapas(x); }).catch(() => { /* fica no degradê */ });
    return () => { vivo = false; };
  }, []);
  return capas;
}

/**
 * Gêneros favoritos de cada perfil (escolhidos no onboarding ou nos Ajustes),
 * que montam as fileiras "Porque você curte ..." no Início. Ficam no aparelho,
 * um conjunto por perfil, sem mudar nada no servidor.
 */
import { useSyncExternalStore } from 'react';
import { GENEROS } from '../onboarding/generos';
import { assinar as assinarPerfis, idAtivo } from './perfis';

export const EVENTO_GOSTOS = 'vision-gostos-mudou';
const IDS = new Set<string>(GENEROS.map((g) => g.id));
const chave = (perfil: string) => `vision.gostos.${perfil}`;

/** Os ids marcados de um perfil, na ordem em que foram escolhidos. */
export function gostosDe(perfil: string = idAtivo()): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(chave(perfil)) || '[]');
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && IDS.has(x)))] : [];
  } catch { return []; }
}

export function definirGostos(ids: string[], perfil: string = idAtivo()): void {
  try { localStorage.setItem(chave(perfil), JSON.stringify(ids.filter((x) => IDS.has(x)))); } catch { /* cheio */ }
  window.dispatchEvent(new Event(EVENTO_GOSTOS));
}

let cache = { chave: '', ids: [] as string[] };
function instantaneo(): string[] {
  const ids = gostosDe();
  const k = `${idAtivo()}|${ids.join(',')}`;
  if (k !== cache.chave) cache = { chave: k, ids };
  return cache.ids;
}
function assinar(f: () => void): () => void {
  window.addEventListener(EVENTO_GOSTOS, f);
  window.addEventListener('storage', f);
  const sair = assinarPerfis(f);
  return () => { window.removeEventListener(EVENTO_GOSTOS, f); window.removeEventListener('storage', f); sair(); };
}

/** Os gêneros do perfil ativo, que mudam ao escolher ou trocar de perfil. */
export function useGostos(): string[] {
  return useSyncExternalStore(assinar, instantaneo, instantaneo);
}

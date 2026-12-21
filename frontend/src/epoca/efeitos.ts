/**
 * Os efeitos da época (neve no Natal, confete no Carnaval, balões no Dia das
 * Crianças...): qual vale hoje e se a pessoa deixou ligados (Ajustes ›
 * Aparência; fica guardado no aparelho).
 */
import { useSyncExternalStore } from 'react';
import { epocaAtual } from './epocas';
import type { Clima } from './temas';

export type { Clima } from './temas';

const CHAVE = 'vision.efeitos-epoca';
const ouvintes = new Set<() => void>();

function lerLigado(): boolean {
  try { return localStorage.getItem(CHAVE) !== '0'; } catch { return true; }
}

let ligado = lerLigado();

export function efeitosLigados(): boolean {
  return ligado;
}

export function ligarEfeitos(sim: boolean) {
  ligado = sim;
  try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch { /* aba anônima */ }
  ouvintes.forEach((f) => f());
}

function assinar(f: () => void) {
  ouvintes.add(f);
  const deOutraAba = (e: StorageEvent) => { if (e.key === CHAVE) { ligado = lerLigado(); f(); } };
  window.addEventListener('storage', deOutraAba);
  return () => { ouvintes.delete(f); window.removeEventListener('storage', deOutraAba); };
}

/** O clima de hoje: a data comemorativa da vez (uns dias antes dela até o dia). */
export function climaDaEpoca(): Clima | null {
  const e = epocaAtual();
  return e === 'padrao' ? null : e;
}

/** O clima que o app mostra agora (nada fora das datas ou com os efeitos desligados). */
export function useClima(): Clima | null {
  const sim = useSyncExternalStore(assinar, efeitosLigados, () => true);
  return sim ? climaDaEpoca() : null;
}

/** Os efeitos estão ligados (mesmo fora das datas): para o interruptor dos Ajustes. */
export function useEfeitosLigados(): boolean {
  return useSyncExternalStore(assinar, efeitosLigados, () => true);
}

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
  avisar();
}

/** De quanto em quanto tempo se olha se o dia virou: a TV e o app do celular passam dias abertos. */
const OLHAR_O_DIA_MS = 10 * 60_000;
let relogioDoDia = 0;
const avisar = () => ouvintes.forEach((f) => f());
const deOutraAba = (e: StorageEvent) => { if (e.key === CHAVE) { ligado = lerLigado(); avisar(); } };

function assinar(f: () => void) {
  ouvintes.add(f);
  if (ouvintes.size === 1) {
    window.addEventListener('storage', deOutraAba);
    document.addEventListener('visibilitychange', avisar);
    relogioDoDia = window.setInterval(avisar, OLHAR_O_DIA_MS);
  }
  return () => {
    ouvintes.delete(f);
    if (ouvintes.size) return;
    window.removeEventListener('storage', deOutraAba);
    document.removeEventListener('visibilitychange', avisar);
    window.clearInterval(relogioDoDia);
  };
}

// Vídeo passando numa tela (a TV ao vivo), ou a escolha de perfil por cima de tudo: o que cai para enquanto isso.
let videosTocando = 0;
const ouvintesDoVideo = new Set<() => void>();
const avisarVideo = () => ouvintesDoVideo.forEach((f) => f());
/** Para o clima (um vídeo tocando, uma tela cobrindo tudo); devolve a função que solta a pausa. */
export function pausarClima(): () => void {
  videosTocando++;
  avisarVideo();
  let solto = false;
  return () => {
    if (solto) return;
    solto = true;
    videosTocando = Math.max(0, videosTocando - 1);
    avisarVideo();
  };
}
const assinarVideo = (f: () => void) => { ouvintesDoVideo.add(f); return () => { ouvintesDoVideo.delete(f); }; };
/** O clima está parado por um vídeo ou por uma tela que cobre tudo. */
export function useClimaPausado(): boolean {
  return useSyncExternalStore(assinarVideo, () => videosTocando > 0, () => false);
}

let hoje: { minuto: number; clima: Clima | null } | null = null;
/** O clima de hoje: a data comemorativa da vez (uns dias antes dela até o dia). */
export function climaDaEpoca(): Clima | null {
  const minuto = Math.floor(Date.now() / 60_000);
  if (hoje?.minuto !== minuto) {
    const e = epocaAtual();
    hoje = { minuto, clima: e === 'padrao' ? null : e };
  }
  return hoje!.clima;
}

const climaAgora = () => (ligado ? climaDaEpoca() : null);
/** O clima que o app mostra agora (nada fora das datas ou com os efeitos desligados). Muda sozinho quando a data vira. */
export function useClima(): Clima | null {
  return useSyncExternalStore(assinar, climaAgora, () => null);
}

/** Os efeitos estão ligados (mesmo fora das datas): para o interruptor dos Ajustes. */
export function useEfeitosLigados(): boolean {
  return useSyncExternalStore(assinar, efeitosLigados, () => true);
}

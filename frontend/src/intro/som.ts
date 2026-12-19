/**
 * O som da intro: um arquivo curto por época (public/sons/intro/<época>.mp3),
 * marcado nas batidas da animação (pulos, a pancada no "i", o pingo e o
 * aceno). Só toca depois de um toque, clique ou tecla (o navegador não deixa
 * antes); sem isso, a intro fica em silêncio. Dá para desligar em Ajustes > Mais
 * (a mesma chave que vai junto com a conta).
 */
import type { Epoca } from './epocas';
import { ehTv } from './aparelho';

const CHAVE = 'vision-som-entrada';
const EVENTO = 'vision-som-entrada';
/**
 * Na TV, 30% do volume em que ela está: o volume do elemento é uma fração do volume do aparelho,
 * e o som da intro inteiro estourava nas caixas da TV.
 */
export const VOLUME_NA_TV = 0.3;
const volume = () => (ehTv() ? VOLUME_NA_TV : 0.6);

export function somDaIntroLigado(): boolean {
  try { return localStorage.getItem(CHAVE) !== '0'; } catch { return true; }
}
export function ligarSomDaIntro(sim: boolean): void {
  try { localStorage.setItem(CHAVE, sim ? '1' : '0'); } catch { /* armazenamento bloqueado */ }
  window.dispatchEvent(new Event(EVENTO));
}
export function aoMudarSomDaIntro(f: () => void): () => void {
  window.addEventListener(EVENTO, f);
  return () => window.removeEventListener(EVENTO, f);
}

const prontos = new Map<Epoca, HTMLAudioElement>();

/** Já baixa o som (enquanto a escolha de perfil está aberta), para tocar junto com o primeiro quadro. */
export function prepararSomDaIntro(epoca: Epoca): void {
  if (!somDaIntroLigado() || prontos.has(epoca) || typeof Audio === 'undefined') return;
  try {
    const a = new Audio(`/sons/intro/${epoca}.mp3`);
    a.preload = 'auto';
    a.load();
    prontos.set(epoca, a);
  } catch { /* sem áudio */ }
}

/** Toca o som da época e devolve como parar: com um fade curto (pulou) ou na hora (`imediato`). */
export function tocarSomDaIntro(epoca: Epoca): (imediato?: boolean) => void {
  if (!somDaIntroLigado()) return () => {};
  prepararSomDaIntro(epoca);
  const a = prontos.get(epoca);
  prontos.delete(epoca);
  if (!a) return () => {};
  const VOLUME = volume();
  a.volume = VOLUME;
  a.play().catch(() => { /* bloqueado sem toque: fica em silêncio */ });
  let parado = false;
  return (imediato) => {
    if (parado) return;
    parado = true;
    if (imediato) { a.pause(); return; }
    const inicio = performance.now();
    const baixar = () => {
      const u = Math.min(1, (performance.now() - inicio) / 260);
      try { a.volume = VOLUME * (1 - u); } catch { /* iOS não muda o volume: só pausa */ }
      if (u < 1) requestAnimationFrame(baixar);
      else a.pause();
    };
    requestAnimationFrame(baixar);
  };
}

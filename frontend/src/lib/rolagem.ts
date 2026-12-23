/**
 * A página está rolando? Enquanto o dedo (ou a roda do mouse) leva a tela, o que
 * é só enfeite dá passagem: a neve e as luzinhas param onde estão e seguem assim
 * que a tela para. Sobra o aparelho inteiro para a rolagem, que é o que a pessoa
 * sente na mão.
 *
 * Digitar vale igual: o teclado subindo e cada letra também disputam o aparelho
 * com o enfeite, e a neve chegava a dobrar o tempo de cada letra.
 *
 * Vale para tudo que rola (a página, a ficha, uma fileira). Quem precisa parar
 * assina aqui. De propósito não há uma classe no <html>: trocá-la obrigaria o
 * navegador a refazer o estilo da página inteira, justo no começo da rolagem.
 */

/** Sem nenhum movimento por este tempo, a rolagem acabou. */
const PAROU_MS = 170;
/** Digitando, as pausas entre uma letra e outra são maiores. */
const PAROU_DE_DIGITAR_MS = 1500;

let rolando = false;
/** Até quando segurar, se nada mais acontecer. */
let ate = 0;
let relogio = 0;
const ouvintes = new Set<(rolando: boolean) => void>();

function mudar(sim: boolean) {
  if (sim === rolando) return;
  rolando = sim;
  ouvintes.forEach((f) => f(sim));
}

function conferir() {
  const falta = ate - performance.now();
  if (falta > 0) { relogio = window.setTimeout(conferir, falta); return; }
  relogio = 0;
  mudar(false);
}

function segurar(ms: number) {
  ate = Math.max(ate, performance.now() + ms);
  if (relogio) return;
  relogio = window.setTimeout(conferir, ms);
  mudar(true);
}

if (typeof document !== "undefined") {
  // Na captura: a rolagem de dentro (a ficha, uma fileira) não sobe até o documento.
  document.addEventListener("scroll", () => segurar(PAROU_MS), { passive: true, capture: true });
  const digitando = (e: Event) => {
    if (/^(INPUT|TEXTAREA)$/.test((e.target as Element | null)?.tagName ?? "")) segurar(PAROU_DE_DIGITAR_MS);
  };
  document.addEventListener("focusin", digitando, { passive: true });
  document.addEventListener("input", digitando, { passive: true, capture: true });
}

export const estaRolando = () => rolando;

/** Avisa quando a rolagem começa e quando acaba; devolve a função que para de avisar. */
export function aoMudarRolagem(f: (rolando: boolean) => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

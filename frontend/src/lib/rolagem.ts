/**
 * A página está rolando? Enquanto o dedo (ou a roda do mouse) leva a tela, o que
 * é só enfeite dá passagem: a neve e as luzinhas param onde estão e seguem assim
 * que a tela para. Sobra o aparelho inteiro para a rolagem, que é o que a pessoa
 * sente na mão.
 *
 * Vale para tudo que rola (a página, a ficha, uma fileira). Quem precisa parar
 * assina aqui. De propósito não há uma classe no <html>: trocá-la obrigaria o
 * navegador a refazer o estilo da página inteira, justo no começo da rolagem.
 */

/** Sem nenhum movimento por este tempo, a rolagem acabou. */
const PAROU_MS = 170;

let rolando = false;
let ultimo = 0;
let relogio = 0;
const ouvintes = new Set<(rolando: boolean) => void>();

function mudar(sim: boolean) {
  if (sim === rolando) return;
  rolando = sim;
  ouvintes.forEach((f) => f(sim));
}

function conferir() {
  const falta = PAROU_MS - (performance.now() - ultimo);
  if (falta > 0) { relogio = window.setTimeout(conferir, falta); return; }
  relogio = 0;
  mudar(false);
}

if (typeof document !== "undefined") {
  // Na captura: a rolagem de dentro (a ficha, uma fileira) não sobe até o documento.
  document.addEventListener("scroll", () => {
    ultimo = performance.now();
    if (relogio) return;
    relogio = window.setTimeout(conferir, PAROU_MS);
    mudar(true);
  }, { passive: true, capture: true });
}

export const estaRolando = () => rolando;

/** Avisa quando a rolagem começa e quando acaba; devolve a função que para de avisar. */
export function aoMudarRolagem(f: (rolando: boolean) => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

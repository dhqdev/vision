/**
 * A luz que acompanha o mouse nos botões de vidro (styles/vidro.css): um só
 * ouvinte para o app inteiro diz ao botão debaixo do ponteiro onde ele está.
 * Só onde há mouse; no toque e na TV não faz nada.
 */
const ALVOS = ".btn, .ajc-botao, .ajc-cartao, .ajc-interruptor, .av-botao, .aj-idioma, .chip, .pf-aba, .pf-voltar, .dlg-botao, .adm-primario, .adm-secundario, .adm-perigo, .adm-cartao";

export function ligarLuzDoVidro(): void {
  if (!window.matchMedia?.("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
  let alvo: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let quadro = 0;
  const pintar = () => {
    quadro = 0;
    if (!alvo) return;
    const r = alvo.getBoundingClientRect();
    alvo.style.setProperty("--lx", `${Math.round(x - r.left)}px`);
    alvo.style.setProperty("--ly", `${Math.round(y - r.top)}px`);
  };
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    alvo = (e.target as Element | null)?.closest?.<HTMLElement>(ALVOS) ?? null;
    if (!alvo) return;
    x = e.clientX;
    y = e.clientY;
    if (!quadro) quadro = requestAnimationFrame(pintar);
  }, { passive: true });
}

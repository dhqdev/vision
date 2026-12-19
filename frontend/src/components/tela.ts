import { useEffect, useState } from "react";

/** Celular (em pé ou deitado): a barra de baixo no lugar da barra do topo. */
export const CONSULTA_CELULAR = "(max-width: 768px), (orientation: landscape) and (max-height: 520px) and (pointer: coarse)";
/** Tela de toque sem mouse (tablet, celular). */
export const CONSULTA_TOQUE = "(hover: none) and (pointer: coarse)";

function bate(consulta: string): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(consulta).matches;
}

export function useConsulta(consulta: string): boolean {
  const [sim, setSim] = useState(() => bate(consulta));
  useEffect(() => {
    const mq = window.matchMedia?.(consulta);
    if (!mq) return;
    const f = () => setSim(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [consulta]);
  return sim;
}

export const useEhCelular = () => useConsulta(CONSULTA_CELULAR);
export const ehToque = () => bate(CONSULTA_TOQUE);
export const poucoMovimento = () => bate("(prefers-reduced-motion: reduce)");

/** Troca de aba com a tela nova entrando para o lado da aba escolhida (transicaoTela do Ovion). */
let pendente: "frente" | "tras" | null = null;
export function trocarTela(trocar: () => void, direcao: -1 | 0 | 1 = 0): void {
  if (poucoMovimento()) { trocar(); return; }
  pendente = direcao > 0 ? "frente" : direcao < 0 ? "tras" : null;
  trocar();
}
/** O App chama ao montar a tela nova. */
export function telaTrocou(): void {
  const h = document.documentElement;
  if (pendente) h.dataset.direcaoTela = pendente;
  else delete h.dataset.direcaoTela;
  pendente = null;
}

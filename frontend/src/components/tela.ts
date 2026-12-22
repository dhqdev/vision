import { useEffect, useState } from "react";
import { ehTv } from "../tv/tv";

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
/** A TV também diz "sem mouse": lá quem manda é o controle remoto. */
export const ehToque = () => !ehTv() && bate(CONSULTA_TOQUE);
export const poucoMovimento = () => bate("(prefers-reduced-motion: reduce)");

/**
 * Troca de aba: a tela nova entra deslizando do lado da aba escolhida e a
 * antiga sai pelo outro, como páginas lado a lado (o App monta as duas).
 */
export type Direcao = "frente" | "tras";
let pendente: Direcao | null = null;
export function trocarTela(trocar: () => void, direcao: -1 | 0 | 1 = 0): void {
  if (poucoMovimento()) { trocar(); return; }
  pendente = direcao > 0 ? "frente" : direcao < 0 ? "tras" : null;
  trocar();
}
/** Para onde a troca em andamento desliza (o App lê ao trocar de tela). */
export const direcaoPendente = (): Direcao | null => pendente;
/** O App chama depois de montar a tela nova. */
export function telaTrocou(): void {
  pendente = null;
}

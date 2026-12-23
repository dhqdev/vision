import { useEffect, useLayoutEffect, useState } from "react";
import { ehTv } from "../tv/tv";

/** Celular (em pé ou deitado): a barra de baixo no lugar da barra do topo. */
export const CONSULTA_CELULAR = "(max-width: 768px), (orientation: landscape) and (max-height: 520px) and (pointer: coarse)";
/**
 * Celular deitado: pouca altura (styles/deitado.css). A largura mínima é por causa
 * do teclado: em pé, ele encolhe a tela e ela fica "deitada" sem ninguém virar nada.
 */
export const CONSULTA_DEITADO = "(orientation: landscape) and (min-width: 480px) and (max-height: 520px) and (pointer: coarse)";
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
export const useDeitado = () => useConsulta(CONSULTA_DEITADO);
/** A TV também diz "sem mouse": lá quem manda é o controle remoto. */
export const ehToque = () => !ehTv() && bate(CONSULTA_TOQUE);
/**
 * Quem navega com o dedo (celular, tablet). Aqui só o ponteiro conta: muitos
 * celulares da Samsung dizem ter `hover` sem ter mouse nenhum.
 */
export const NO_DEDO = bate("(pointer: coarse)") && !ehTv();
/** O que só aparece com o mouse em cima nem precisa ser montado (a mesma condição que o esconde em telas.css). */
export const SEM_MOUSE = bate("(hover: none), (pointer: coarse)");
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

/**
 * Uma classe no <html> enquanto a tela está aberta ("player-aberto", "tv-aberta").
 * É o lugar de um `body:has(...)` no CSS, que obriga o navegador a refazer o
 * estilo da página inteira a cada letra digitada em qualquer campo.
 */
const classesDaPagina = new Map<string, number>();
export function useClasseDaPagina(classe: string, sim = true): void {
  useLayoutEffect(() => {
    if (!sim) return;
    classesDaPagina.set(classe, (classesDaPagina.get(classe) ?? 0) + 1);
    document.documentElement.classList.add(classe);
    return () => {
      const n = (classesDaPagina.get(classe) ?? 1) - 1;
      classesDaPagina.set(classe, n);
      if (n <= 0) document.documentElement.classList.remove(classe);
    };
  }, [classe, sim]);
}

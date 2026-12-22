/**
 * Cada tela do app no layout do Ovion. A barra de vidro do topo não fica aqui:
 * o App a mantém montada e parada enquanto as telas deslizam por baixo.
 * O App diz qual aba está acesa e quem está logado.
 */
import { createContext, useContext, type ReactNode } from "react";
import type { User } from "../../types";
import { BotaoVoltar } from "./Voltar";
import type { Secao } from "./secao";

interface Casca { secao: Secao; user: User }

export const ContextoCasca = createContext<Casca | null>(null);
/** A tela está de saída (deslizando para fora enquanto a nova entra). */
export const ContextoSaindo = createContext(false);

export function useCasca(): Casca | null {
  return useContext(ContextoCasca);
}

export function Tela({ className = "", children }: { className?: string; children: ReactNode }) {
  const casca = useCasca();
  return (
    <div className={`tela tela-com-barra ${className}`.trim()}>
      {casca && <BotaoVoltar />}
      {children}
    </div>
  );
}

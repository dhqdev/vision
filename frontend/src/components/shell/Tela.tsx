/**
 * Cada tela do app no layout do Ovion: o miolo com a barra de vidro do topo
 * dentro dela (como lá, para a busca da barra poder esconder o resto da tela).
 * O App diz qual aba está acesa e quem está logado.
 */
import { createContext, useContext, type ReactNode } from "react";
import type { User } from "../../types";
import { BarraTopo } from "./Navegacao";
import { BotaoVoltar } from "./Voltar";
import type { Secao } from "./secao";

interface Casca { secao: Secao; user: User }

export const ContextoCasca = createContext<Casca | null>(null);

export function useCasca(): Casca | null {
  return useContext(ContextoCasca);
}

export function Tela({ className = "", busca = true, children }: { className?: string; busca?: boolean; children: ReactNode }) {
  const casca = useCasca();
  return (
    <div className={`tela tela-com-barra ${className}`.trim()}>
      {casca && <BarraTopo secao={casca.secao} user={casca.user} mostrarBusca={busca} />}
      {casca && <BotaoVoltar />}
      {children}
    </div>
  );
}

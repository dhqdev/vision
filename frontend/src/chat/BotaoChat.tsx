/** O balão do chat com o selo de não lidas (barra do topo, Início no celular, Ajustes). Some sem conta. */
import { useSyncExternalStore } from "react";
import { accessToken, onAuthChange } from "../api";
import { abrirChat, useChat } from "./estado";
import "../styles/raiz-chat.css";

export const BALAO = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.3 9.3 0 0 1-3.9-.8L3 20.5l1.4-4.3A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" />
    <path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01" strokeWidth="2.6" />
  </svg>
);

const assinarConta = (f: () => void) => onAuthChange(() => f());

export function useTemConta(): boolean {
  return useSyncExternalStore(assinarConta, () => !!accessToken());
}

export function SeloChat({ n }: { n: number }) {
  if (n <= 0) return null;
  return <span className="ch-selo" aria-hidden="true">{n > 9 ? "9+" : n}</span>;
}

export function BotaoChat({ className = "barra-chat" }: { className?: string }) {
  const c = useChat();
  const conta = useTemConta();
  if (!conta) return null;
  const rotulo = c.suporte ? "Mensagens dos usuários" : "Falar com o suporte";
  return (
    <button type="button" className={className} onClick={abrirChat} title={rotulo}
      aria-label={c.naoLidas ? `${rotulo} (${c.naoLidas} não lidas)` : rotulo}>
      {BALAO}
      <SeloChat n={c.naoLidas} />
    </button>
  );
}

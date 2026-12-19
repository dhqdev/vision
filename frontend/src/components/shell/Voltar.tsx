/**
 * Celular: botão de voltar em todas as telas (menos o Início). Volta para a
 * tela anterior; aberta direto por um link, volta para o Início.
 */
import { goBack, sobrepoe, useRoute } from "../../router";

export function BotaoVoltar() {
  const route = useRoute();
  // Início não tem para onde voltar; a ficha e o player têm o próprio botão.
  if (route.parts.length === 0 || sobrepoe(route.path)) return null;
  return (
    <button type="button" className="vs-voltar-celular" onClick={() => goBack("/")} aria-label="Voltar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
  );
}

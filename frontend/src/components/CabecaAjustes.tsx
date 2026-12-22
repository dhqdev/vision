/** O alto das telas de configuração: voltar para os Ajustes, o título e o que a tela quiser pôr à direita. */
import type { ReactNode } from "react";
import { navigate } from "../router";
import "../styles/preferencias.css";

/** No painel (/admin) a mesma tela aparece dentro de uma aba: não há para onde voltar. */
const NO_PAINEL = /^\/admin(\/|$)/.test(window.location.pathname);

export function CabecaAjustes({ titulo, sobre, children }: { titulo: string; sobre?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pf-topo">
      {!NO_PAINEL && (
        <button type="button" className="pf-voltar" onClick={() => navigate("/ajustes")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
          Ajustes
        </button>
      )}
      <div className="pf-topo-texto">
        <h1>{titulo}</h1>
        {sobre && <p>{sobre}</p>}
      </div>
      {children}
    </header>
  );
}

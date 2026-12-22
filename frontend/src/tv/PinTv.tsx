/** O PIN do perfil na TV: um teclado de números na tela; os números do controle também servem. */
import { useEffect, useRef } from "react";
import { aoTeclar } from "./controle";

export interface DadosDoPin { titulo: string; motivo: string; codigo: string; erro: boolean; conferindo: boolean; aoMudar: (v: string) => void; aoCancelar: () => void }

export function PinTv({ titulo, motivo, codigo, erro, conferindo, aoMudar, aoCancelar }: DadosDoPin) {
  const agora = useRef({ codigo, conferindo, aoMudar });
  agora.current = { codigo, conferindo, aoMudar };
  const por = (n: string) => { const a = agora.current; if (!a.conferindo && a.codigo.length < 4) a.aoMudar(a.codigo + n); };
  useEffect(() => aoTeclar((t) => { if (!/^[0-9]$/.test(t)) return false; por(t); return true; }), []);
  return (
    <div className="tv-pin">
      <h1 id="perfis-titulo">{titulo}</h1>
      <p>{motivo}</p>
      <div className={`tv-pin-casas${erro ? " errado" : ""}`} aria-label={`${codigo.length} de 4 números`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < codigo.length ? "cheia" : ""} />)}</div>
      <p className="tv-pin-erro" role="alert">{erro ? "PIN errado. Tente de novo." : ""}</p>
      <div className="tv-pin-teclas">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <button key={n} type="button" data-tv-inicio={n === "5" ? "" : undefined} onClick={() => por(n)}>{n}</button>)}
        <button type="button" className="texto" onClick={aoCancelar}>Cancelar</button>
        <button type="button" onClick={() => por("0")}>0</button>
        <button type="button" className="texto" onClick={() => aoMudar(codigo.slice(0, -1))}>Apagar</button>
      </div>
    </div>
  );
}

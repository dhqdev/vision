/** A barrinha do rádio: aparece em todas as telas (menos no Rádio) enquanto uma estação toca. */
import "../styles/ao-vivo.css";
import { alternarPausa, pararRadio, useRadio } from "../lib/radio";
import { navigate } from "../router";

export function MiniRadio({ escondido }: { escondido: boolean }) {
  const r = useRadio();
  if (!r.estacao || escondido) return null;
  const f = r.fase;
  const tocando = f?.tipo === "tocando" && !r.pausado;
  const linha = !f ? "" : f.tipo === "tocando" ? (r.pausado ? "Pausado" : "No ar") : f.tipo === "fora" ? "Fora do ar" : f.tipo === "bloqueado" ? "Toque para ouvir" : "Conectando…";
  return (
    <div className={`mini-radio${tocando ? " tocando" : ""}`} role="region" aria-label="Rádio tocando">
      <button type="button" className="mini-radio-abrir" onClick={() => navigate("/radio")} title="Abrir o Rádio">
        <span className="mini-radio-logo">
          {r.estacao.poster ? <img src={r.estacao.poster} alt="" referrerPolicy="no-referrer" /> : <b>♪</b>}
        </span>
        <span className="mini-radio-texto"><strong>{r.estacao.name}</strong><small>{linha}</small></span>
      </button>
      <button type="button" className="mini-radio-btn" onClick={alternarPausa} aria-label={tocando ? "Pausar" : "Tocar"}>{tocando ? "❚❚" : "▶"}</button>
      <button type="button" className="mini-radio-btn" onClick={pararRadio} aria-label="Parar o rádio">✕</button>
    </div>
  );
}

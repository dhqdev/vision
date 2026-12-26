/** O trailer numa janela por cima da página, sem sair do Vision: o botão Trailer da ficha no tablet, no celular e no computador. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { pausarClima } from "../epoca/efeitos";
import { VideoDoTrailer, type ControleDoTrailer, type EstadoDoTrailer } from "./VideoDoTrailer";
import { buscarTrailers, type Fonte } from "./trailer";
import "./trailer.css";

interface Props { type: string; id: string; titulo: string; trailers: string[]; aoFechar: () => void }

export function JanelaDoTrailer({ type, id, titulo, trailers, aoFechar }: Props) {
  const [fontes, setFontes] = useState<Fonte[] | null>(null);
  const [estado, setEstado] = useState<EstadoDoTrailer>("abrindo");
  const caixa = useRef<HTMLDivElement>(null);
  const controle = useRef<ControleDoTrailer | null>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  const [antes] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(pausarClima, []);
  useEffect(() => {
    let vivo = true;
    void buscarTrailers(type, id, trailers).then((l) => { if (vivo) setFontes(l); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    caixa.current?.querySelector<HTMLElement>("button")?.focus();
    // Antes da ficha, que também fecha com Esc.
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar.current(); return; }
      if (e.key !== "Tab" || !caixa.current) return;
      const itens = [...caixa.current.querySelectorAll<HTMLElement>("button, a[href], video, iframe")];
      const i = itens.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      itens[e.shiftKey ? (i <= 0 ? itens.length - 1 : i - 1) : (i + 1) % itens.length]?.focus();
    };
    window.addEventListener("keydown", tecla, true);
    return () => { window.removeEventListener("keydown", tecla, true); if (antes?.isConnected) antes.focus(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const nada = estado === "falhou" || fontes?.length === 0;
  return createPortal(
    <div className="trailer-janela" onPointerDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div ref={caixa} className="trailer-caixa" role="dialog" aria-modal="true" aria-label={`Trailer de ${titulo}`}>
        <header>
          <p><small>Trailer</small>{titulo}</p>
          <button type="button" onClick={aoFechar} aria-label="Fechar o trailer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="trailer-tela">
          {nada ? (
            <div className="trailer-nada">
              <p>O trailer não abriu aqui.</p>
              {trailers[0] && <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(trailers[0])}`} target="_blank" rel="noreferrer">Abrir no YouTube</a>}
            </div>
          ) : (
            <>
              {estado === "abrindo" && <span className="trailer-anel" aria-hidden="true" />}
              {fontes && <VideoDoTrailer fontes={fontes} titulo={titulo} som botoes controle={controle} aoEstado={setEstado} />}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

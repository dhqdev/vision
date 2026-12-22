/**
 * Sugestões dentro do player: outros títulos parecidos com o que está passando
 * (do gênero dele, lib/porGenero). Abre pelo botão "Mais títulos" e sozinho no
 * fim do filme; escolher um leva para a ficha dele (o progresso já foi salvo).
 */
import { useEffect, useState } from "react";
import { parecidosCom } from "../../lib/porGenero";
import { ehTv } from "../../tv/tv";
import type { MetaPreview } from "../../types";
import { Trilho } from "../Trilho";
import { imagemPara } from "../../lib/imagens";

/** Carrega as sugestões uma vez por título, só quando forem pedidas. */
export function useSugestoes(tipo: string, id: string, pedir: boolean): MetaPreview[] | null {
  const [itens, setItens] = useState<MetaPreview[] | null>(null);
  useEffect(() => {
    if (!pedir || itens) return;
    let vivo = true;
    parecidosCom(tipo, id).then((r) => vivo && setItens(r.itens)).catch(() => vivo && setItens([]));
    return () => { vivo = false; };
  }, [tipo, id, pedir, itens]);
  return itens;
}

export function SugestoesDoPlayer({ itens, fim, aoFechar, aoEscolher }: {
  itens: MetaPreview[] | null;
  /** No fim do vídeo: o título muda e o painel fica maior. */
  fim: boolean;
  aoFechar: () => void;
  aoEscolher: (m: MetaPreview) => void;
}) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); aoFechar(); } };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [aoFechar]);

  return (
    <div className={`pv-sugestoes${fim ? " fim" : ""}`} data-tv-janela="" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) aoFechar(); }}>
      <section className="pv-sugestoes-painel" aria-label="Mais títulos">
        <header>
          <div>
            <h3>{fim ? "Assista a seguir" : "Mais títulos para você"}</h3>
            <p>Parecidos com o que você está vendo</p>
          </div>
          <button type="button" className="pv-sugestoes-fechar" onClick={aoFechar} aria-label="Fechar as sugestões">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        {itens === null ? (
          <div className="pv-sugestoes-lista carregando" aria-busy="true" aria-label="Carregando as sugestões">
            {Array.from({ length: 8 }, (_, i) => <span key={i} className="pv-sugestao-esqueleto" style={{ animationDelay: `${i * 80}ms` }} />)}
          </div>
        ) : itens.length === 0 ? (
          <>
            <p className="pv-sugestoes-vazio">Nada parecido por aqui agora. Volte à ficha para ver o catálogo.</p>
            {ehTv() && <button type="button" className="tv-botao" onClick={aoFechar}>Voltar ao vídeo</button>}
          </>
        ) : (
          <Trilho rotulo="Sugestões" faixaClassName="pv-sugestoes-lista">
            {itens.map((m, i) => (
              <button key={`${m.type}/${m.id}`} type="button" className="pv-sugestao" onClick={() => aoEscolher(m)} title={m.name} style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
                <span className="pv-sugestao-capa">
                  {m.poster ? <img src={imagemPara(m.poster, "capa")} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <b aria-hidden="true">{m.name.charAt(0)}</b>}
                  {m.imdbRating && <i className="pv-sugestao-nota">★ {m.imdbRating}</i>}
                </span>
                <span className="pv-sugestao-nome">{m.name}</span>
                {m.releaseInfo && <small>{m.releaseInfo}</small>}
              </button>
            ))}
          </Trilho>
        )}
      </section>
    </div>
  );
}

/** O ícone do botão "Mais títulos" (cartazes empilhados). */
export const IconeMaisTitulos = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="6" width="7" height="12" rx="1.5" /><rect x="14" y="6" width="7" height="12" rx="1.5" /><path d="M10 9.5h4M10 14.5h4" />
  </svg>
);

/**
 * "Não sabe o que ver?": uma faixa de capas que corre de um lado para o outro
 * e vai freando até parar num título sorteado (como uma roleta), com Assistir,
 * Detalhes e Sortear de novo.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ehTv } from "../tv/tv";
import { abrirTitulo, assistir } from "../lib/abrir";
import type { MetaPreview } from "../types";
import "../styles/sorteio.css";

const ANTES = 30; // capas que passam antes da sorteada

function embaralhar<T>(l: T[]): T[] {
  const a = [...l];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function Sorteio({ titulos, descricao, aoFechar }: {
  titulos: MetaPreview[];
  /** "séries de Drama", "filmes"… */
  descricao: string;
  aoFechar: () => void;
}) {
  const pool = useMemo(() => {
    const vistos = new Set<string>();
    return titulos.filter((m) => m.poster && !vistos.has(m.id) && vistos.add(m.id));
  }, [titulos]);
  const [rodada, setRodada] = useState(0);
  const [parou, setParou] = useState(false);
  const faixa = useRef<HTMLDivElement>(null);
  const janela = useRef<HTMLDivElement>(null);

  // A faixa da rodada: capas embaralhadas e a sorteada na posição ANTES.
  const { capas, escolhida } = useMemo(() => {
    if (!pool.length) return { capas: [] as MetaPreview[], escolhida: null as MetaPreview | null };
    const escolhida = pool[Math.floor(Math.random() * pool.length)];
    const capas: MetaPreview[] = [];
    while (capas.length < ANTES) capas.push(...embaralhar(pool));
    capas.length = ANTES;
    capas.push(escolhida, ...embaralhar(pool).slice(0, 6));
    return { capas, escolhida };
  }, [pool, rodada]); // eslint-disable-line react-hooks/exhaustive-deps

  // Gira: a faixa anda rápido e freia até a sorteada ficar no meio.
  useLayoutEffect(() => {
    const f = faixa.current;
    const j = janela.current;
    if (!f || !j || !capas.length) return;
    setParou(false);
    const capa = f.children[0] as HTMLElement | undefined;
    if (!capa) return;
    const passo = capa.offsetWidth + parseFloat(getComputedStyle(f).columnGap || "0");
    const meio = j.clientWidth / 2 - capa.offsetWidth / 2;
    const de = meio - passo * 2;
    const ate = meio - passo * ANTES + (Math.random() - 0.5) * capa.offsetWidth * 0.3;
    const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const anim = f.animate(
      [{ transform: `translateX(${de}px)` }, { transform: `translateX(${ate}px)` }],
      { duration: calmo ? 1 : 3400, easing: "cubic-bezier(0.08, 0.6, 0.14, 1)", fill: "forwards" },
    );
    // Depois de parar, ajeita a sorteada bem no meio.
    anim.finished.then(() => {
      f.animate([{ transform: `translateX(${ate}px)` }, { transform: `translateX(${meio - passo * ANTES}px)` }],
        { duration: 260, easing: "ease-out", fill: "forwards" });
      setParou(true);
    }).catch(() => undefined);
    return () => anim.cancel();
  }, [capas]);

  // Na TV, o controle vai direto para o Assistir quando a roleta para.
  const assistirRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (parou && ehTv()) assistirRef.current?.focus({ preventScroll: true }); }, [parou]);

  const fechar = useCallback(() => aoFechar(), [aoFechar]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); } };
    window.addEventListener("keydown", k, true);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k, true); document.body.style.overflow = antes; };
  }, [fechar]);

  return createPortal(
    <div className="sorteio-fundo" onClick={fechar}>
      <div className="sorteio" role="dialog" aria-modal="true" aria-label="Sorteio" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="sorteio-fechar" onClick={fechar} aria-label="Fechar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        <header className="sorteio-topo">
          <h2>Não sabe o que ver?</h2>
          <p>{pool.length ? (parou ? "Que tal este?" : `Sorteando entre ${descricao}…`) : `Ainda carregando ${descricao}…`}</p>
        </header>
        <div className={`sorteio-janela${parou ? " parou" : ""}`} ref={janela}>
          <div className="sorteio-faixa" ref={faixa}>
            {capas.map((m, i) => (
              <div key={`${rodada}-${i}`} className={`sorteio-capa${i === ANTES ? " sorteada" : ""}`}>
                <img src={m.poster} alt="" referrerPolicy="no-referrer" decoding="async" draggable={false} />
              </div>
            ))}
          </div>
          <span className="sorteio-mira" aria-hidden="true" />
        </div>
        <div className={`sorteio-resultado${parou && escolhida ? " visivel" : ""}`} aria-live="polite">
          {escolhida && (
            <>
              <strong>{escolhida.name}</strong>
              <small>{[escolhida.releaseInfo, escolhida.imdbRating ? `★ ${escolhida.imdbRating}` : ""].filter(Boolean).join(" · ")}</small>
              <div className="sorteio-acoes" data-tv-linha="">
                <button ref={assistirRef} type="button" className="sorteio-play" disabled={!parou} onClick={() => { fechar(); assistir(escolhida.type, escolhida.id, undefined, escolhida.releaseInfo); }}>
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>
                  Assistir
                </button>
                <button type="button" className="sorteio-vidro" disabled={!parou} onClick={() => { fechar(); abrirTitulo(escolhida); }}>Detalhes</button>
                <button type="button" className="sorteio-vidro" disabled={!parou} onClick={() => setRodada((n) => n + 1)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4.5h-4.5" /></svg>
                  Sortear de novo
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Uma faixa que rola para o lado (pílulas de categoria, filtros): no
 * computador ganha setas nas pontas, a roda do mouse anda para o lado (se a
 * página estava parada), dá para arrastar com o mouse e as bordas somem num
 * degradê quando há mais coisa escondida. No toque, é só deslizar. A pílula
 * escolhida vem para o meio.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { estaRolando } from "../lib/rolagem";
import "../styles/trilho.css";

export function Trilho({ children, rotulo, className = "", faixaClassName = "", ativo }: {
  children: ReactNode;
  rotulo: string;
  className?: string;
  faixaClassName?: string;
  /** Muda quando a escolha muda: a pílula com a classe "ativa" vem para o meio. */
  ativo?: string;
}) {
  const faixa = useRef<HTMLDivElement>(null);
  const [borda, setBorda] = useState({ esq: false, dir: false });

  const medir = useCallback(() => {
    const el = faixa.current;
    if (!el) return;
    const esq = el.scrollLeft > 4;
    const dir = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setBorda((b) => (b.esq === esq && b.dir === dir ? b : { esq, dir }));
  }, []);

  useLayoutEffect(() => {
    const el = faixa.current;
    if (!el) return;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    const mo = new MutationObserver(medir);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [medir]);

  // A roda do mouse (para cima e para baixo) anda para o lado; nas pontas, a página
  // rola normal. E se a página já vinha rolando e a faixa só passou embaixo do
  // mouse, ela continua: a faixa não segura a rolagem no meio do caminho.
  useEffect(() => {
    const el = faixa.current;
    if (!el) return;
    let andouEm = -Infinity;
    const roda = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return;
      const noInicio = el.scrollLeft <= 0 && e.deltaY < 0;
      const noFim = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0;
      if (noInicio || noFim) return;
      const agora = performance.now();
      if (estaRolando() && agora - andouEm > 250) return;
      andouEm = agora;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => el.removeEventListener("wheel", roda);
  }, []);

  // Arrastar com o mouse; um arrasto não vira clique na pílula onde terminou.
  const arrasto = useRef<{ x: number; inicio: number; andou: boolean } | null>(null);
  const aoApertar = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !faixa.current) return;
    arrasto.current = { x: e.clientX, inicio: faixa.current.scrollLeft, andou: false };
  };
  const aoMover = (e: React.PointerEvent) => {
    const a = arrasto.current;
    const el = faixa.current;
    if (!a || !el) return;
    const dx = e.clientX - a.x;
    if (!a.andou && Math.abs(dx) < 6) return;
    if (!a.andou) { a.andou = true; el.setPointerCapture(e.pointerId); el.classList.add("arrastando"); }
    el.scrollLeft = a.inicio - dx;
  };
  const aoSoltar = (e: React.PointerEvent) => {
    const el = faixa.current;
    if (arrasto.current?.andou && el) {
      el.classList.remove("arrastando");
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      const engolir = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
      el.addEventListener("click", engolir, { capture: true, once: true });
      window.setTimeout(() => el.removeEventListener("click", engolir, { capture: true }), 0);
    }
    arrasto.current = null;
  };

  // A pílula escolhida vem para o meio (só a faixa rola, a página fica parada).
  useEffect(() => {
    const el = faixa.current;
    const alvo = el?.querySelector<HTMLElement>(".ativa");
    if (!el || !alvo) return;
    const esq = alvo.offsetLeft - (el.clientWidth - alvo.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, esq), behavior: "smooth" });
  }, [ativo]);

  const rolar = (lado: -1 | 1) => {
    const el = faixa.current;
    if (el) el.scrollBy({ left: lado * Math.max(120, el.clientWidth * 0.7), behavior: "smooth" });
  };

  return (
    <div className={`trilho ${className}`.trim()} data-esq={borda.esq || undefined} data-dir={borda.dir || undefined}>
      <button type="button" className="trilho-seta esq" onClick={() => rolar(-1)} aria-label="Ver as anteriores" tabIndex={-1} disabled={!borda.esq}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
      </button>
      <div ref={faixa} className={`trilho-faixa ${faixaClassName}`.trim()} role="group" aria-label={rotulo} onScroll={medir}
        onPointerDown={aoApertar} onPointerMove={aoMover} onPointerUp={aoSoltar} onPointerCancel={aoSoltar}>
        {children}
      </div>
      <button type="button" className="trilho-seta dir" onClick={() => rolar(1)} aria-label="Ver as próximas" tabIndex={-1} disabled={!borda.dir}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </button>
    </div>
  );
}

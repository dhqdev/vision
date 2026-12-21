/**
 * Escolha de uma opção entre poucas, com a pílula branca deslizando até a
 * escolhida (como os controles segmentados dos apps de cinema).
 */
import { useLayoutEffect, useRef, useState } from "react";
import "../styles/segmentado.css";

export function Segmentado<T extends string>({ opcoes, valor, aoEscolher, rotulo, className }: {
  opcoes: readonly { valor: T; nome: string }[];
  valor: T;
  aoEscolher: (v: T) => void;
  rotulo: string;
  className?: string;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pilula, setPilula] = useState<{ x: number; w: number; primeira: boolean } | null>(null);

  useLayoutEffect(() => {
    const c = caixa.current;
    if (!c) return;
    const medir = () => {
      const el = c.querySelector<HTMLElement>('[aria-checked="true"]');
      setPilula((p) => (el ? { x: el.offsetLeft, w: el.offsetWidth, primeira: !p } : null));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(c);
    return () => ro.disconnect();
  }, [valor, opcoes]);

  return (
    <div ref={caixa} className={`seg${className ? ` ${className}` : ""}`} role="radiogroup" aria-label={rotulo}>
      {pilula && <span className={`seg-pilula${pilula.primeira ? " sem-animacao" : ""}`} style={{ width: pilula.w, transform: `translateX(${pilula.x}px)` }} aria-hidden="true" />}
      {opcoes.map((o) => (
        <button key={o.valor} type="button" role="radio" aria-checked={o.valor === valor} className={o.valor === valor ? "on" : undefined}
          onClick={() => aoEscolher(o.valor)}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}

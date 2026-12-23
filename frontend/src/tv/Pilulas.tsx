/** Os filtros do alto das telas da TV, lado a lado. A escolhida recebe o foco ao voltar para eles. */
import { useLayoutEffect, useRef, type ReactNode } from "react";

export interface PilulaTv { id: string; nome: ReactNode; ativa?: boolean; aoEscolher: () => void }

export function Pilulas({ itens, className = "", rotulo }: { itens: PilulaTv[]; className?: string; rotulo: string }) {
  const trilho = useRef<HTMLDivElement>(null);
  // Muitas pílulas (os gêneros): a fila anda junto com o foco, sem rolar a tela.
  const mover = (el: HTMLElement | null | undefined) => {
    const t = trilho.current;
    if (!t || !el) return;
    const sobra = Math.max(0, t.scrollWidth - (t.parentElement?.clientWidth ?? 0));
    t.style.transform = `translate3d(${-Math.min(sobra, Math.max(0, el.offsetLeft - 260))}px,0,0)`;
  };
  useLayoutEffect(() => mover(trilho.current?.querySelector<HTMLElement>("[aria-pressed='true']")), [itens.length]);
  return (
    <div className={`tv-pilulas ${className}`.trim()}>
      <div ref={trilho} role="group" aria-label={rotulo} data-tv-linha="" data-tv-memoria="" data-tv-parado=""
        onFocus={(e) => mover((e.target as HTMLElement).closest("button"))}>
        {itens.map((p) => (
          <button key={p.id} type="button" className={`tv-pilula${p.ativa ? " ativa" : ""}`} aria-pressed={!!p.ativa} data-tv-inicio={p.ativa ? "" : undefined} onClick={p.aoEscolher}>{p.nome}</button>
        ))}
      </div>
    </div>
  );
}

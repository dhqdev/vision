/**
 * Uma tela da TV feita de blocos, um embaixo do outro (a ficha): o bloco do
 * foco para sempre no mesmo lugar e os outros andam com ele.
 */
import { useCallback, useRef, type FocusEvent, type ReactNode } from "react";

/** `folga`: quanto do alto fica livre acima do bloco. O primeiro (o destaque) fica encostado no topo. */
export function Secoes({ children, folga = 90, className = "" }: { children: ReactNode; folga?: number; className?: string }) {
  const pilha = useRef<HTMLDivElement>(null);
  const focou = useCallback((e: FocusEvent<HTMLElement>) => {
    const p = pilha.current;
    if (!p) return;
    let bloco: HTMLElement | null = e.target as HTMLElement;
    while (bloco && bloco.parentElement !== p) bloco = bloco.parentElement;
    if (!bloco) return;
    const primeiro = bloco === p.firstElementChild;
    // Um bloco mais alto que a tela (a lista de fontes) anda junto com a linha do foco.
    const alvo = (e.target as HTMLElement).closest<HTMLElement>("[data-tv-linha]") ?? (e.target as HTMLElement);
    const dentro = bloco.offsetHeight > 900 ? Math.max(0, alvo.offsetTop - 300) : 0;
    const y = primeiro ? 0 : Math.max(0, bloco.offsetTop + dentro - folga);
    p.style.transform = `translate3d(0,${-y}px,0)`;
    p.parentElement?.classList.toggle("desceu", !primeiro);
  }, [folga]);
  return <div ref={pilha} className={`tv-secoes ${className}`.trim()} data-tv-pilha="" data-tv-parado="" onFocus={focou}>{children}</div>;
}

/** Uma fila de coisas que anda de lado, com o foco parado na esquerda. */
export function Fila({ children, className = "", rotulo, memoria = true }: { children: ReactNode; className?: string; rotulo?: string; memoria?: boolean }) {
  const trilho = useRef<HTMLDivElement>(null);
  const focou = (e: FocusEvent<HTMLElement>) => {
    const t = trilho.current;
    if (!t) return;
    let item: HTMLElement | null = e.target as HTMLElement;
    while (item && item.parentElement !== t) item = item.parentElement;
    if (!item) return;
    const sobra = Math.max(0, t.scrollWidth - (t.parentElement?.clientWidth ?? 1700));
    t.style.transform = `translate3d(${-Math.min(sobra, Math.max(0, item.offsetLeft))}px,0,0)`;
  };
  return (
    <div className={`tv-fila ${className}`.trim()}>
      <div ref={trilho} role="group" aria-label={rotulo} data-tv-linha="" data-tv-memoria={memoria ? "" : undefined} onFocus={focou}>{children}</div>
    </div>
  );
}

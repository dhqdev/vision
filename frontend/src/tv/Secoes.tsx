/**
 * Uma tela da TV feita de blocos, um embaixo do outro (a ficha): o bloco do
 * foco para sempre no mesmo lugar e os outros andam com ele.
 */
import { useEffect, useRef, type FocusEvent, type ReactNode } from "react";

/** A altura da tela. */
const ALTO = 1080;
/** Do destaque, o que cabe os botões com folga: com menos do que isto à vista, ele some. */
const RESTO_DO_ALTO = 210;

/** `folga`: quanto do alto fica livre acima do bloco. O primeiro (o destaque) fica encostado no topo. `aoMudar`: a tela saiu do destaque, ou voltou a ele. */
export function Secoes({ children, folga = 90, className = "", aoMudar }: { children: ReactNode; folga?: number; className?: string; aoMudar?: (noAlto: boolean) => void }) {
  const pilha = useRef<HTMLDivElement>(null);
  const noFoco = useRef<HTMLElement | null>(null);
  const avisar = useRef({ aoMudar, noAlto: true });
  avisar.current.aoMudar = aoMudar;
  const alinhar = useRef(() => {
    const p = pilha.current, el = noFoco.current;
    let bloco = el;
    while (bloco && bloco.parentElement !== p) bloco = bloco.parentElement;
    if (!p || !el || !bloco) return;
    const alto = p.firstElementChild as HTMLElement, primeiro = bloco === alto;
    // Um bloco mais alto que a tela (a lista de fontes) anda junto com a linha do foco.
    const dentro = bloco.offsetHeight > 900 ? Math.max(0, (el.closest<HTMLElement>("[data-tv-linha]") ?? el).offsetTop - 300) : 0;
    // O fim da tela é o fim: os últimos blocos (o elenco) ficam embaixo, com os de antes à vista, em vez de
    // subirem deixando um vazio.
    const y = primeiro ? 0 : Math.max(0, Math.min(p.offsetHeight - ALTO, bloco.offsetTop + dentro - folga));
    p.style.transform = `translate3d(0,${-y}px,0)`;
    const tela = p.parentElement?.classList;
    tela?.toggle("desceu", !primeiro);
    tela?.toggle("sem-alto", !primeiro && alto.offsetHeight - y < RESTO_DO_ALTO);
    if (avisar.current.noAlto !== primeiro) { avisar.current.noAlto = primeiro; avisar.current.aoMudar?.(primeiro); }
  }).current;
  // Um bloco que chega depois (os parecidos, entre as fontes e o elenco) muda o lugar dos outros: o do foco continua à vista.
  useEffect(() => {
    const p = pilha.current;
    if (!p) return;
    const vigia = new MutationObserver(() => { if (noFoco.current && !p.firstElementChild?.contains(noFoco.current)) alinhar(); });
    vigia.observe(p, { childList: true, subtree: true });
    return () => vigia.disconnect();
  }, [alinhar]);
  const focou = (e: FocusEvent<HTMLElement>) => { noFoco.current = e.target as HTMLElement; alinhar(); };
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

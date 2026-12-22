import { useEffect, useId, useRef } from "react";
import { estaRolando } from "../lib/rolagem";

/** De quanto em quanto tempo o brilho atravessa a marca de novo. */
const ENTRE_BRILHOS_MS = 20_000;

/**
 * A marca do Vision: um V de duas fitas arredondadas, uma lilás e uma violeta,
 * que se cruzam embaixo; onde elas se encontram fica um ponto de luz, o foco
 * (é "visão"). Sem ladrilho, só o traço.
 *
 * O efeito (styles/efeitos.css):
 * - ao aparecer, as fitas descem abertas e se fecham no V, como um olho que
 *   foca; quando elas se encontram, o foco acende e solta uma onda de luz;
 * - parada, ela descansa: de tempos em tempos um brilho atravessa o V, e só.
 *   Nada nela roda sem parar: uma animação dentro do SVG obriga o navegador a
 *   refazer a página inteira a cada quadro (60 vezes por segundo, em toda tela
 *   com a marca), e isso sozinho pesava na rolagem do celular;
 * - com o mouse em cima (dentro de um link ou botão), as fitas se abrem um
 *   pouco, o foco cresce e solta outra onda; ao clicar, a marca afunda.
 * Quem pede menos movimento vê a marca parada. `quieta` desliga tudo (para
 * marcas repetidas, como o avatar em cada mensagem do chat).
 *
 * O ícone do app e o favicon (public/) usam o mesmo desenho, num fundo escuro.
 */
export function MarcaVision({ tamanho = 32, className = "", quieta = false }: { tamanho?: number; className?: string; quieta?: boolean }) {
  // Um id por desenho: com o mesmo id, o gradiente some quando o primeiro desenho está escondido.
  const id = `vs-marca-${useId().replace(/:/g, "")}`;
  const parada = quieta || (typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const brilho = `url(#${id}-b)`;
  const passa = useRef<SVGAnimateTransformElement>(null);
  useEffect(() => {
    if (parada) return;
    const t = window.setInterval(() => {
      const a = passa.current;
      // Escondida (a barra do computador no celular), em outra aba ou com a página rolando: fica para a próxima.
      if (!a || document.hidden || estaRolando() || !a.ownerSVGElement?.getClientRects().length) return;
      try { a.beginElement(); } catch { /* navegador sem SMIL: fica parada */ }
    }, ENTRE_BRILHOS_MS);
    return () => window.clearInterval(t);
  }, [parada]);
  return (
    <svg className={`marca-vision${quieta ? " marca-quieta" : ""} ${className}`.trim()} width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-e`} x1="14" y1="14" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ede9fe" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id={`${id}-d`} x1="50" y1="14" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        {/* O brilho que atravessa o V: uma faixa clara que anda da esquerda para a direita. */}
        <linearGradient id={`${id}-b`} x1="-40" y1="0" x2="-8" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
          {!parada && <animateTransform ref={passa} attributeName="gradientTransform" type="translate" values="0 0; 112 0" dur="1.4s" begin="1.1s" fill="freeze" />}
        </linearGradient>
        <radialGradient id={`${id}-f`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#f5f3ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Cada fita gira em volta do vértice (32, 47): é assim que o V se fecha e se abre. */}
      <g className="marca-lado marca-lado-d">
        <path className="marca-fita marca-fita-d" d="M50 15 L32 47" pathLength={1} fill="none" stroke={`url(#${id}-d)`} strokeWidth="11" strokeLinecap="round" />
        <path className="marca-v-brilho" d="M50 15 L32 47" fill="none" stroke={brilho} strokeWidth="11" strokeLinecap="round" opacity="0.5" />
      </g>
      <g className="marca-lado marca-lado-e">
        <path className="marca-fita marca-fita-e" d="M14 15 L32 47" pathLength={1} fill="none" stroke={`url(#${id}-e)`} strokeWidth="11" strokeLinecap="round" />
        <path className="marca-v-brilho" d="M14 15 L32 47" fill="none" stroke={brilho} strokeWidth="11" strokeLinecap="round" opacity="0.5" />
      </g>
      {!parada && <circle className="marca-onda" cx="32" cy="46" r="9" fill="none" stroke="#ddd6fe" strokeWidth="1.6" />}
      <circle className="marca-foco" cx="32" cy="46" r="8.5" fill={`url(#${id}-f)`} />
    </svg>
  );
}

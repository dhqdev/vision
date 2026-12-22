import { useId } from "react";

/**
 * A marca do Vision: um V de duas fitas arredondadas, uma lilás e uma violeta,
 * que se cruzam embaixo; onde elas se encontram fica um ponto de luz, o foco
 * (é "visão"). Sem ladrilho, só o traço.
 *
 * O efeito: ao aparecer, as duas fitas descem e se encontram, e o foco acende;
 * depois, de tempos em tempos, um brilho passa pelo V. Com o mouse em cima, o
 * foco brilha mais. Quem pede menos movimento vê a marca parada.
 *
 * O ícone do app e o favicon (public/) usam o mesmo desenho, num fundo escuro.
 */
export function MarcaVision({ tamanho = 32, className = "" }: { tamanho?: number; className?: string }) {
  // Um id por desenho: com o mesmo id, o gradiente some quando o primeiro desenho está escondido.
  const id = `vs-marca-${useId().replace(/:/g, "")}`;
  const parada = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return (
    <svg className={`marca-vision ${className}`.trim()} width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-e`} x1="14" y1="14" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ede9fe" />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <linearGradient id={`${id}-d`} x1="50" y1="14" x2="32" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="-40" y1="0" x2="-8" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
          {!parada && <animateTransform attributeName="gradientTransform" type="translate" values="0 0; 112 0; 112 0" keyTimes="0; 0.2; 1" dur="7s" begin="1.6s" repeatCount="indefinite" />}
        </linearGradient>
        <radialGradient id={`${id}-f`}>
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#f5f3ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#c4b5fd" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path className="marca-fita marca-fita-d" d="M50 15 L32 47" pathLength={1} fill="none" stroke={`url(#${id}-d)`} strokeWidth="11" strokeLinecap="round" />
      <path className="marca-fita marca-fita-e" d="M14 15 L32 47" pathLength={1} fill="none" stroke={`url(#${id}-e)`} strokeWidth="11" strokeLinecap="round" opacity="0.94" />
      <path className="marca-v-brilho" d="M14 15 L32 47 L50 15" fill="none" stroke={`url(#${id}-b)`} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" />
      <circle className="marca-foco" cx="32" cy="46" r="8.5" fill={`url(#${id}-f)`} />
    </svg>
  );
}

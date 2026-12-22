import { useId } from "react";

/**
 * A marca do Vision: um V branco, firme, num ladrilho violeta com brilho no
 * alto (o mesmo desenho do ícone do app, do favicon e da tela de instalar).
 */
export function MarcaVision({ tamanho = 32, className = "" }: { tamanho?: number; className?: string }) {
  // Um id por desenho: com o mesmo id, o gradiente some quando o primeiro desenho está escondido.
  const id = `vs-marca-${useId().replace(/:/g, "")}`;
  return (
    <svg className={`marca-vision ${className}`.trim()} width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="0.55" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#4c1d95" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-v`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#ede9fe" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id}-f)`} />
      <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#${id}-b)`} />
      <path d="M15 17.5h11.2L32 33.2l5.8-15.7H49L36.4 46.3a4.6 4.6 0 0 1-8.8 0Z" fill={`url(#${id}-v)`} />
    </svg>
  );
}

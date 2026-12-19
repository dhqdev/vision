import { useId } from "react";

/** A marca do Vision: um anel violeta com o play dentro (o mesmo desenho do ícone do app). */
export function MarcaVision({ tamanho = 32, className = "" }: { tamanho?: number; className?: string }) {
  // Um id por desenho: com o mesmo id, o gradiente some quando o primeiro desenho está escondido.
  const g = `vs-marca-${useId().replace(/:/g, "")}`;
  return (
    <svg className={`marca-vision ${className}`} width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="0.5" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="24" fill="none" stroke={`url(#${g})`} strokeWidth="7" strokeLinecap="round" strokeDasharray="118 33" transform="rotate(-50 32 32)" />
      <path d="M27 21.5v21a1.6 1.6 0 0 0 2.4 1.4l17.2-10.5a1.6 1.6 0 0 0 0-2.8L29.4 20.1A1.6 1.6 0 0 0 27 21.5Z" fill="#fff" />
    </svg>
  );
}

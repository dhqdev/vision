import { memo, useEffect, useId, useRef, type CSSProperties } from "react";
import { estaRolando } from "../lib/rolagem";
import folhas from "./marca/folhas.json";

/** De quanto em quanto tempo ela se mexe de novo, parada, e quanto dura cada gesto (styles/marca.css). */
const ENTRE_GESTOS_MS = 20_000;
const ENTRADA_MS = 1900;
const ACENO_MS = 2300;
const naTv = () => typeof document !== "undefined" && document.documentElement.classList.contains("modo-tv");

/**
 * A marca do Vision: oito folhas de luz empilhadas em espiral, cada uma menor e mais girada que a
 * de baixo, do azul ao rosa, com um ponto de luz no centro. É um olho, uma lente e uma galáxia.
 * O desenho vem de scripts/marca (desenho.mjs), que também gera o favicon e os ícones.
 *
 * O efeito (styles/marca.css):
 * - ao aparecer, o olho abre de uma fresta com as folhas alinhadas, elas torcem em cascata até
 *   formar a espiral, e a luz do centro acende e solta uma onda;
 * - parada, ela descansa: de tempos em tempos a espiral se solta e volta, como uma íris, e só.
 *   Nada nela roda sem parar: uma animação dentro do SVG obriga o navegador a refazer a página
 *   inteira a cada quadro (60 vezes por segundo, em toda tela com a marca), e isso sozinho pesava
 *   na rolagem do celular;
 * - com o mouse em cima (dentro de um link ou botão), a íris se abre, a luz cresce e solta outra
 *   onda; ao clicar, a marca afunda.
 * Quem pede menos movimento vê a marca parada. `quieta` é a repetida (o avatar em cada mensagem do
 * chat): uma imagem só, sem nada disso. Na TV também, e já pronta (PNG): lá quem se mexe é a marca da abertura.
 */
export const MarcaVision = memo(function MarcaVision({ tamanho = 32, className = "", quieta = false }: { tamanho?: number; className?: string; quieta?: boolean }) {
  // Um id por desenho: com o mesmo id, o degradê some quando o primeiro desenho está escondido.
  const id = `vs-marca-${useId().replace(/\W/g, "")}`;
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = svg.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let fim = window.setTimeout(() => el.removeAttribute("data-gesto"), ENTRADA_MS);
    const vez = window.setInterval(() => {
      // Escondida (a barra do computador no celular), em outra aba ou com a página rolando: fica para a próxima.
      if (document.hidden || estaRolando() || !el.getClientRects().length) return;
      el.setAttribute("data-gesto", "acena");
      window.clearTimeout(fim);
      fim = window.setTimeout(() => el.removeAttribute("data-gesto"), ACENO_MS);
    }, ENTRE_GESTOS_MS);
    return () => { window.clearInterval(vez); window.clearTimeout(fim); };
  }, []);
  if (quieta || naTv()) return <img className={`marca-vision ${className}`.trim()} src={naTv() ? "/icons/marca-tv.png" : "/icons/marca.svg"} width={tamanho} height={tamanho} alt="" />;
  const cor = (nome: string | number) => `url(#${id}-${nome})`;
  const linha = ([x1, y1, x2, y2]: number[]) => ({ x1, y1, x2, y2, gradientUnits: "userSpaceOnUse" as const });
  return (
    <svg ref={svg} className={`marca-vision ${className}`.trim()} data-gesto="entra" width={tamanho} height={tamanho} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        {folhas.map((f, k) => (
          <linearGradient key={k} id={`${id}-${k}`} {...linha(f.luz)}>
            <stop offset="0.1" stopColor={f.cores[0]} /><stop offset="0.55" stopColor={f.cores[1]} /><stop offset="0.95" stopColor={f.cores[2]} />
          </linearGradient>
        ))}
        {/* O fio de luz na beirada de cada folha, do lado de onde a luz vem. */}
        {folhas.map((f, k) => k > 0 && (
          <linearGradient key={k} id={`${id}-b${k}`} {...linha(f.luz)}>
            <stop offset="0.05" stopColor="#fff" stopOpacity="0.55" /><stop offset="0.62" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        ))}
        <radialGradient id={`${id}-h`} cx="0" cy="0" r="13" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.42" stopColor="#ffbdf3" stopOpacity="0.52" /><stop offset="1" stopColor="#b45cff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-n`} cx="0" cy="0" r="5.4" gradientUnits="userSpaceOnUse">
          <stop offset="0.55" stopColor="#fff" /><stop offset="1" stopColor="#ffe9fb" />
        </radialGradient>
      </defs>
      {/* Tudo em volta do meio (0, 0): é em volta dele que as folhas giram. */}
      <g transform="translate(32 32)">
        <g className="marca-olho">
          {folhas.map((f, k) => (
            <g key={k} className="marca-folha" style={{ "--k": k } as CSSProperties}>
              {k > 0 && <path d={f.d} transform={`translate(.35 .7) rotate(${f.giro})`} fill={f.sombra} stroke={f.sombra} strokeWidth={f.traco} opacity="0.6" />}
              <path d={f.d} transform={`rotate(${f.giro})`} fill={cor(k)} stroke={k > 0 ? cor(`b${k}`) : undefined} strokeWidth="0.45" />
            </g>
          ))}
        </g>
        <g transform={`rotate(${folhas[0].giro})`}><path className="marca-onda" d={folhas[0].d} fill="none" stroke="#b796ff" opacity="0" /></g>
        <g className="marca-luz"><circle className="marca-halo" r="13" fill={cor("h")} /><circle r="5.4" fill={cor("n")} /></g>
      </g>
    </svg>
  );
});

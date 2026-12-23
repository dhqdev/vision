/**
 * O efeito de avançar e voltar: três setas correm para o lado do pulo e o
 * total aparece embaixo, sem clarear a tela. Toques seguidos somam
 * ("30 segundos") sem reiniciar o efeito, como nos apps de vídeo.
 */
export interface Ponto { x: number; y: number }

export interface Salto {
  lado: "volta" | "avanca";
  /** Segundos somados nesta sequência de toques. */
  total: number;
  /** Muda a cada toque (refaz as setas). */
  n: number;
  /** Veio de um botão de pular à vista: o contador fica logo abaixo dele, sem cobrir o ícone. */
  botao?: Ponto;
}

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

export function SaltoLateral({ salto }: { salto: Salto }) {
  const sinal = salto.lado === "avanca" ? "+" : "−";
  const centro: Ponto = salto.botao ?? { x: salto.lado === "volta" ? 0.2 : 0.8, y: 0.5 };
  return (
    <div className={`pv-salto ${salto.lado}${salto.botao ? " do-botao" : ""}`} aria-hidden="true">
      <span className="pv-salto-miolo" style={{ left: pct(centro.x), top: pct(centro.y) }}>
        {!salto.botao && (
          <span key={`s${salto.n}`} className="pv-salto-setas">
            <i /><i /><i />
          </span>
        )}
        <span key={`t${salto.total}`} className="pv-salto-total">{sinal}{salto.total} s</span>
      </span>
    </div>
  );
}

/**
 * Gira a seta do botão de pular, no sentido do pulo, e dá um pulinho no número.
 * São dois desenhos sobrepostos, cada um animado inteiro: animar uma parte de
 * dentro do SVG quebra no Safari (ele perde o centro, e o número saía do círculo).
 */
export function girarIcone(botao: HTMLElement | null, sentido: 1 | -1) {
  const seta = botao?.querySelector<SVGSVGElement>(".pv-pulo-seta");
  const numero = botao?.querySelector<SVGSVGElement>(".pv-pulo-num");
  if (!seta || !numero || typeof seta.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  // Toques seguidos: a volta recomeça, sem uma por cima da outra.
  for (const el of [seta, numero]) el.getAnimations?.().forEach((a) => a.cancel());
  seta.animate(
    [
      { transform: "rotate(0deg)" },
      { transform: `rotate(${sentido * 300}deg)`, offset: 0.6 },
      { transform: `rotate(${sentido * 360}deg)` },
    ],
    { duration: 560, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" },
  );
  numero.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.18)", offset: 0.35 }, { transform: "scale(1)" }],
    { duration: 420, easing: "ease-out" },
  );
}

/** O ícone de pular (seta circular com o número de segundos dentro). */
export function IconePulo({ sentido, segundos, traco = 1.5 }: { sentido: 1 | -1; segundos: number; traco?: number }) {
  return (
    <span className="pv-pulo" aria-hidden="true">
      <svg className="pv-pulo-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={traco} strokeLinecap="round" strokeLinejoin="round">
        {sentido < 0
          ? <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 3.8v3.4h3.4" /></>
          : <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 3.8v3.4h-3.4" /></>}
      </svg>
      <svg className="pv-pulo-num" viewBox="0 0 24 24">
        <text x="12" y="14.3" fontSize="6.5" fill="currentColor" textAnchor="middle" fontWeight="600">{segundos}</text>
      </svg>
    </span>
  );
}

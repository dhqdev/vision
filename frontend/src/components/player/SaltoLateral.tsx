/**
 * O efeito de avançar e voltar: a lateral da tela acende numa meia-lua de luz,
 * uma onda sai do ponto do toque, três setas correm para o lado do pulo e o
 * total aparece embaixo. Toques seguidos somam ("30 segundos") sem reiniciar
 * o efeito, como nos apps de vídeo.
 */
export interface Ponto { x: number; y: number }

export interface Salto {
  lado: "volta" | "avanca";
  /** Segundos somados nesta sequência de toques. */
  total: number;
  /** Muda a cada toque (refaz a onda). */
  n: number;
  /** Onde foi o toque (frações do player): a onda nasce ali. */
  onda?: Ponto;
  /** Veio de um botão de pular à vista: o contador fica logo abaixo dele, sem cobrir o ícone. */
  botao?: Ponto;
}

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

export function SaltoLateral({ salto }: { salto: Salto }) {
  const sinal = salto.lado === "avanca" ? "+" : "−";
  const centro: Ponto = salto.botao ?? { x: salto.lado === "volta" ? 0.2 : 0.8, y: 0.5 };
  const onda = salto.onda ?? centro;
  return (
    <div className={`pv-salto ${salto.lado}${salto.botao ? " do-botao" : ""}`} aria-hidden="true">
      <span className="pv-salto-luz" />
      <span key={salto.n} className="pv-salto-onda" style={{ left: pct(onda.x), top: pct(onda.y) }} />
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

/** Gira o ícone circular do botão de pular, no sentido do pulo. */
export function girarIcone(botao: HTMLElement | null, sentido: 1 | -1) {
  const seta = botao?.querySelector<SVGGElement>(".pv-giro");
  if (!seta || typeof seta.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  seta.animate(
    [
      { transform: "rotate(0deg)" },
      { transform: `rotate(${sentido * 300}deg)`, offset: 0.6 },
      { transform: `rotate(${sentido * 360}deg)` },
    ],
    { duration: 560, easing: "cubic-bezier(0.25, 0.8, 0.25, 1)" },
  );
  botao?.querySelector("text")?.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.35)", offset: 0.35 }, { transform: "scale(1)" }],
    { duration: 420, easing: "ease-out" },
  );
}

/** O ícone de pular (seta circular com o número de segundos dentro). */
export function IconePulo({ sentido, segundos, traco = 1.5 }: { sentido: 1 | -1; segundos: number; traco?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={traco} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g className="pv-giro">
        {sentido < 0
          ? <><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 3.8v3.4h3.4" /></>
          : <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.5 3.8v3.4h-3.4" /></>}
      </g>
      <text className="pv-pulo-num" x="12" y="15" fontSize="6.5" fill="currentColor" stroke="none" textAnchor="middle" fontWeight="600">{segundos}</text>
    </svg>
  );
}

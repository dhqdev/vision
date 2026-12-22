/**
 * "Ainda está assistindo?": depois de alguns episódios seguidos sem ninguém
 * mexer, o próximo espera a resposta. Quem dormiu não perde o ponto da série, e
 * o servidor não fica passando vídeo para uma sala vazia.
 */
import { useEffect, useRef } from "react";
import { ehTv } from "../../tv/tv";

export function AindaAssistindo({ nome, logo, fundo, proximo, aoContinuar, aoParar }: {
  nome: string;
  logo?: string;
  fundo?: string;
  /** O episódio que espera ("T1E4 · Título"). */
  proximo: string;
  aoContinuar: () => void;
  aoParar: () => void;
}) {
  const botoes = useRef<HTMLDivElement>(null);
  const parar = useRef(aoParar);
  parar.current = aoParar;

  // Teclado e controle da TV: enquanto a pergunta está na tela, as teclas são
  // dela (as setas trocam de botão em vez de avançar o vídeo que acabou).
  useEffect(() => {
    const lista = () => Array.from(botoes.current?.querySelectorAll("button") ?? []);
    lista()[0]?.focus({ preventScroll: true });
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (!document.fullscreenElement) { e.preventDefault(); parar.current(); } // em tela cheia, o Esc só sai dela
        return;
      }
      if (ehTv()) return; // na TV quem anda pelos botões é o controle remoto (tv/controle.ts)
      e.stopPropagation();
      const b = lista();
      const i = b.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Tab") { e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus(); }
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); b[Math.min(i + 1, b.length - 1)]?.focus(); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); b[Math.max(i - 1, 0)]?.focus(); }
      else if (i < 0 && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); b[0]?.focus(); }
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, []);

  return (
    <div className="pv-janela pv-pergunta" role="dialog" aria-modal="true" aria-labelledby="pv-pergunta-titulo" aria-describedby="pv-pergunta-proximo" onClick={(e) => e.stopPropagation()}>
      {fundo && <img className="pv-janela-fundo" src={fundo} alt="" referrerPolicy="no-referrer" decoding="async" />}
      <div className="pv-janela-miolo">
        {logo
          ? <img className="pv-pergunta-logo" src={logo} alt={nome} referrerPolicy="no-referrer" decoding="async" />
          : <span className="pv-pergunta-nome">{nome}</span>}
        <strong id="pv-pergunta-titulo">Ainda está assistindo?</strong>
        <p id="pv-pergunta-proximo">A seguir: {proximo}</p>
        <div className="pv-janela-botoes" ref={botoes} data-tv-linha="">
          <button type="button" className="pv-janela-btn claro" onClick={aoContinuar}>Continuar assistindo</button>
          <button type="button" className="pv-janela-btn" onClick={aoParar}>Parar por aqui</button>
        </div>
      </div>
    </div>
  );
}

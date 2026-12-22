/**
 * O fundo do app, em camadas, do mais longe ao mais perto: o céu escuro com as
 * manchas de cor, as estrelas (duas distâncias), a luz que se move devagar, a
 * imagem do destaque desfocada (que tinge tudo) e as colinas no pé da tela.
 * Cada camada anda um pouco diferente com o mouse e com a rolagem: é isso que
 * dá a profundidade. Tudo em transform e opacity, no compositor; parado para
 * quem pede menos movimento e na TV. Também o botão de voltar ao topo, com o
 * anel que enche conforme a página rola.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ehTv } from "../../epoca/aparelho";
import { useClima } from "../../epoca/efeitos";
import { TEMAS } from "../../epoca/temas";

let imagem: string | null = null;
const ouvintes = new Set<() => void>();

/** A tela em destaque diz qual imagem tinge o fundo (null volta ao degradê). */
export function definirFundo(url: string | null | undefined) {
  const nova = url || null;
  if (nova === imagem) return;
  imagem = nova;
  ouvintes.forEach((f) => f());
}

const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
const atual = () => imagem;

/** Usa a imagem enquanto a tela está aberta. */
export function useFundo(url: string | null | undefined) {
  useEffect(() => {
    if (!url) return;
    definirFundo(url);
  }, [url]);
}

interface Camada { url: string; n: number }

/** As camadas acompanham o mouse (as de perto andam mais). Só onde há mouse. */
function useParalaxe(caixa: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = caixa.current;
    if (!el || ehTv() || !window.matchMedia?.("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
    let quadro = 0;
    let alvo = [0, 0];
    let pos = [0, 0];
    const andar = () => {
      pos = pos.map((v, i) => v + (alvo[i] - v) * 0.07);
      el.style.setProperty("--mx", pos[0].toFixed(3));
      el.style.setProperty("--my", pos[1].toFixed(3));
      quadro = Math.abs(alvo[0] - pos[0]) + Math.abs(alvo[1] - pos[1]) > 0.004 ? requestAnimationFrame(andar) : 0;
    };
    const mexeu = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      alvo = [(e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1];
      if (!quadro) quadro = requestAnimationFrame(andar);
    };
    window.addEventListener("pointermove", mexeu, { passive: true });
    return () => { window.removeEventListener("pointermove", mexeu); cancelAnimationFrame(quadro); };
  }, [caixa]);
}

/** As colinas do pé da tela, três fileiras: a de trás clara e enevoada, a da frente quase preta. */
const COLINAS = [
  "M0 118 C160 70 300 96 440 74 C600 48 720 92 900 62 C1080 32 1220 84 1440 52 V220 H0 Z",
  "M0 142 C180 116 280 150 470 120 C640 94 800 146 980 114 C1150 84 1300 128 1440 104 V220 H0 Z",
  "M0 176 C220 142 380 184 580 156 C780 128 940 180 1130 154 C1270 134 1370 160 1440 148 V220 H0 Z",
];

/** `vidro`: nas telas de configuração, manchas de cor que andam atrás das superfícies de vidro. */
export function FundoAmbiente({ vidro = false }: { vidro?: boolean }) {
  const url = useSyncExternalStore(assinar, atual, atual);
  const clima = useClima();
  const [camadas, setCamadas] = useState<Camada[]>([]);
  const conta = useRef(0);
  const caixa = useRef<HTMLDivElement>(null);
  useParalaxe(caixa);

  // Troca com fusão: a imagem nova entra por cima e a antiga sai quando ela terminou de aparecer.
  useEffect(() => {
    if (!url) { setCamadas([]); return; }
    let vivo = true;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.onload = () => {
      if (!vivo) return;
      const n = ++conta.current;
      setCamadas((c) => [...c.slice(-1), { url, n }]);
      window.setTimeout(() => { if (vivo) setCamadas((c) => c.filter((x) => x.n >= n)); }, 1400);
    };
    img.src = url;
    return () => { vivo = false; };
  }, [url]);

  return (
    <div ref={caixa} className={`fundo-ambiente${clima ? ` com-clima clima-${clima}` : ""}`} aria-hidden="true"
      style={clima ? ({ "--clima-1": TEMAS[clima].fundo[0], "--clima-2": TEMAS[clima].fundo[1] } as React.CSSProperties) : undefined}>
      <span className="fundo-estrelas longe" />
      <span className="fundo-estrelas perto" />
      <span className="fundo-luz" />
      {camadas.map((c) => <img key={c.n} src={c.url} alt="" referrerPolicy="no-referrer" />)}
      <span className={`fundo-vidro${vidro ? " aceso" : ""}`}><i /><i /><i /></span>
      <svg className="fundo-colinas" viewBox="0 0 1440 220" preserveAspectRatio="none">
        {COLINAS.map((d, i) => <path key={i} d={d} />)}
      </svg>
    </div>
  );
}

/** Voltar ao topo: aparece depois de rolar um pouco, com o anel do quanto já rolou. */
export function BotaoTopo() {
  const botao = useRef<HTMLButtonElement>(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    let pedido = 0;
    const medir = () => {
      pedido = 0;
      const el = document.scrollingElement || document.documentElement;
      const max = el.scrollHeight - el.clientHeight;
      const y = el.scrollTop;
      setVisivel(y > 700);
      botao.current?.style.setProperty("--rolado", String(max > 0 ? Math.min(1, y / max) : 0));
    };
    const aoRolar = () => { if (!pedido) pedido = requestAnimationFrame(medir); };
    medir();
    window.addEventListener("scroll", aoRolar, { passive: true });
    window.addEventListener("resize", aoRolar);
    return () => {
      window.removeEventListener("scroll", aoRolar);
      window.removeEventListener("resize", aoRolar);
      if (pedido) cancelAnimationFrame(pedido);
    };
  }, []);
  return (
    <button ref={botao} type="button" className={`botao-topo${visivel ? " visivel" : ""}`} aria-label="Voltar ao topo" tabIndex={visivel ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
      </svg>
    </button>
  );
}

/**
 * O fundo do app: a imagem do destaque, desfocada e escura, tinge a tela toda
 * (como uma luz ambiente que acompanha o título em cartaz). Sem imagem, fica
 * um degradê suave da época. Também o botão de voltar ao topo, com o anel que
 * enche conforme a página rola.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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

export function FundoAmbiente() {
  const url = useSyncExternalStore(assinar, atual, atual);
  const clima = useClima();
  const [camadas, setCamadas] = useState<Camada[]>([]);
  const conta = useRef(0);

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
    <div className={`fundo-ambiente${clima ? ` com-clima clima-${clima}` : ""}`} aria-hidden="true"
      style={clima ? ({ "--clima-1": TEMAS[clima].fundo[0], "--clima-2": TEMAS[clima].fundo[1] } as React.CSSProperties) : undefined}>
      {camadas.map((c) => <img key={c.n} src={c.url} alt="" referrerPolicy="no-referrer" />)}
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

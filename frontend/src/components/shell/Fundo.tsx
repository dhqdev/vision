/**
 * O fundo do app, em camadas, do mais longe ao mais perto: o céu escuro com as
 * manchas de cor, as estrelas (duas distâncias), a luz, a imagem do destaque
 * borrada (que tinge tudo) e as colinas no pé da tela. As estrelas de perto e as
 * colinas andam com o mouse e com a rolagem, cada uma no seu passo, e o céu fica
 * parado: é isso que dá a profundidade. Tudo em transform e opacity, no
 * compositor; parado para quem pede menos movimento. Também o botão de voltar ao
 * topo, com o anel que enche conforme a página rola.
 *
 * O fundo está atrás de tudo, em toda tela, então o que ele custa se paga em
 * cada quadro da rolagem: cada camada solta do tamanho da tela é uma tela
 * inteira a mais para o aparelho juntar. Por isso só é solto o que se mexe. O
 * céu, as estrelas de longe, a luz e a vinheta são pintados numa folha só, e a
 * imagem já vem borrada, com a vinheta dela (ImagemBorrada). No celular, no
 * tablet e na TV, sem mouse, as estrelas de perto também vão na folha (.quieto).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CanvasBorrado, carregarMiuda } from "../ImagemBorrada";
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

interface Camada { img: HTMLImageElement; n: number }

/** A última imagem que ficou pronta: quem monta depois já nasce com ela, sem piscar. */
let pronta: { url: string; img: HTMLImageElement } | null = null;

/** A imagem do destaque. Troca com fusão: a nova entra por cima e a antiga sai quando ela terminou de aparecer. */
function useCamadas(): Camada[] {
  const url = useSyncExternalStore(assinar, atual, atual);
  const [camadas, setCamadas] = useState<Camada[]>(() => (url && pronta?.url === url ? [{ img: pronta.img, n: 0 }] : []));
  const conta = useRef(0);
  const naTela = useRef(camadas.length ? url : null);
  useEffect(() => {
    if (!url) { naTela.current = null; setCamadas([]); return; }
    if (naTela.current === url) return;
    let vivo = true;
    carregarMiuda(url).then((img) => {
      if (!vivo) return;
      pronta = { url, img };
      naTela.current = url;
      const n = ++conta.current;
      setCamadas((c) => [...c.slice(-1), { img, n }]);
      window.setTimeout(() => { if (vivo) setCamadas((c) => c.filter((x) => x.n >= n)); }, 1400);
    }).catch(() => undefined);
    return () => { vivo = false; };
  }, [url]);
  return camadas;
}

/**
 * A vinheta (a mesma do ::after, em layout.css) pintada em cima da imagem: ela
 * passa 12% da tela para cada lado, e a vinheta vale para a tela.
 */
function vinheta(g: CanvasRenderingContext2D, larg: number, alt: number) {
  const tela = { x: larg * 0.12 / 1.24, y: alt * 0.12 / 1.24, l: larg / 1.24, a: alt / 1.24 };
  const baixo = g.createLinearGradient(0, tela.y, 0, tela.y + tela.a);
  baixo.addColorStop(0, "rgba(10, 10, 15, 0)");
  baixo.addColorStop(1, "rgba(10, 10, 15, 0.16)");
  g.fillStyle = baixo;
  g.fillRect(0, 0, larg, alt);
  g.save();
  g.translate(tela.x + tela.l * 0.5, tela.y + tela.a * 0.42);
  g.scale(tela.l * 1.2, tela.a * 0.95);
  const bordas = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  bordas.addColorStop(0.55, "rgba(5, 4, 9, 0)");
  bordas.addColorStop(1, "rgba(5, 4, 9, 0.5)");
  g.fillStyle = bordas;
  g.fillRect(-2, -2, 4, 4);
  g.restore();
}

const comMouse = () => !ehTv() && !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

/** As camadas acompanham o mouse (as de perto andam mais). Só onde há mouse. */
function useParalaxe(caixa: React.RefObject<HTMLDivElement | null>, ligada: boolean) {
  useEffect(() => {
    const el = caixa.current;
    if (!el || !ligada || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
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
  }, [caixa, ligada]);
}

/** As colinas do pé da tela, três fileiras: a de trás clara e enevoada, a da frente quase preta. */
const COLINAS = [
  "M0 118 C160 70 300 96 440 74 C600 48 720 92 900 62 C1080 32 1220 84 1440 52 V220 H0 Z",
  "M0 142 C180 116 280 150 470 120 C640 94 800 146 980 114 C1150 84 1300 128 1440 104 V220 H0 Z",
  "M0 176 C220 142 380 184 580 156 C780 128 940 180 1130 154 C1270 134 1370 160 1440 148 V220 H0 Z",
];

/** Quanto as manchas do vidro levam para apagar (a transição de .fundo-vidro, em vidro.css). */
const MANCHAS_APAGAM = 700;

/**
 * As manchas de cor das telas de configuração (vidro.css). Só existem enquanto
 * aparecem: escondidas, seguiriam andando por trás de todas as outras telas.
 */
function ManchasDoVidro({ acesas }: { acesas: boolean }) {
  const [montadas, setMontadas] = useState(acesas);
  useEffect(() => {
    if (acesas) { setMontadas(true); return; }
    const t = window.setTimeout(() => setMontadas(false), MANCHAS_APAGAM);
    return () => window.clearTimeout(t);
  }, [acesas]);
  if (!acesas && !montadas) return null;
  return <span className={`fundo-vidro${acesas ? " aceso" : ""}`}><i /><i /><i /></span>;
}

/** `vidro`: nas telas de configuração, manchas de cor atrás das superfícies de vidro. */
export function FundoAmbiente({ vidro = false }: { vidro?: boolean }) {
  const clima = useClima();
  const caixa = useRef<HTMLDivElement>(null);
  const [mouse] = useState(comMouse);
  useParalaxe(caixa, mouse);
  return (
    <div ref={caixa} className={`fundo-ambiente${mouse ? "" : " quieto"}${clima ? ` com-clima clima-${clima}` : ""}`} aria-hidden="true" style={coresDoClima(clima)}>
      <Ceu />
      <ManchasDoVidro acesas={vidro} />
      <svg className="fundo-colinas" viewBox="0 0 1440 220" preserveAspectRatio="none">
        {COLINAS.map((d, i) => <path key={i} d={d} />)}
      </svg>
    </div>
  );
}

const coresDoClima = (clima: ReturnType<typeof useClima>) =>
  clima ? ({ "--clima-1": TEMAS[clima].fundo[0], "--clima-2": TEMAS[clima].fundo[1] } as React.CSSProperties) : undefined;

/** Do céu até a imagem do destaque: o que aparece no alto da tela. */
function Ceu() {
  const camadas = useCamadas();
  return (
    <>
      <span className="fundo-estrelas longe" />
      <span className="fundo-luz" />
      <span className="fundo-estrelas perto" />
      {camadas.map((c) => <CanvasBorrado key={c.n} img={c.img} raio={72} saturacao={1.5} brilho={0.6} porCima={vinheta} className={`fundo-imagem${c.n ? "" : " de-antes"}`} />)}
      <span className="fundo-alto" />
    </>
  );
}

/**
 * O mesmo fundo outra vez, só na faixa do alto da tela, atrás de uma barra presa ali (o campo da busca no
 * celular): o que rola por baixo dela some, e a faixa não vira uma tarja de outra cor. Com a página no
 * começo não há nada para esconder, e quem aparece é o próprio fundo.
 */
export function FaixaDoFundo() {
  const clima = useClima();
  const faixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ver = () => faixa.current?.classList.toggle("rolou", window.scrollY > 0);
    ver();
    window.addEventListener("scroll", ver, { passive: true });
    return () => window.removeEventListener("scroll", ver);
  }, []);
  return (
    <div ref={faixa} className="faixa-do-fundo" aria-hidden="true">
      <div className={`fundo-ambiente quieto${clima ? ` com-clima clima-${clima}` : ""}`} style={coresDoClima(clima)}><Ceu /></div>
    </div>
  );
}

/** Voltar ao topo: aparece depois de rolar um pouco, com o anel do quanto já rolou. */
export function BotaoTopo() {
  const botao = useRef<HTMLButtonElement>(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    let pedido = 0;
    let anel = -1;
    const medir = () => {
      pedido = 0;
      const y = window.scrollY;
      setVisivel(y > 700);
      if (y <= 700) return; // escondido: nada para medir nem para pintar
      // O anel anda de 2 em 2 por cento: menos que isso ninguém vê, e cada mudança é uma pintura.
      const el = document.documentElement;
      const max = el.scrollHeight - el.clientHeight;
      const novo = max > 0 ? Math.round(Math.min(1, y / max) * 50) / 50 : 0;
      if (novo === anel) return;
      anel = novo;
      botao.current?.style.setProperty("--rolado", String(novo));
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

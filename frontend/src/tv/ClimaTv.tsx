/**
 * Os enfeites das datas comemorativas na TV: os mesmos do site, na mesma data
 * (epoca/epocas.ts), com os mesmos desenhos. O jeito de mostrar é que é outro, para
 * a TV não pesar.
 *
 * No site, o que cai é desenhado de novo 30 vezes por segundo num canvas do tamanho
 * da tela. Aqui cada peça é desenhada uma vez só, numa imagem pequena, e quem a move é
 * o CSS (styles/tv-epoca.css e tv-caminhos.css), com transform: o trabalho é da placa de
 * vídeo, e a página fica livre para o controle. O Natal tem mais do que o site: um festão,
 * neve em cima dos cartões, o trenó e uma vila, em imagens prontas (scripts/enfeites). E mais:
 *  - nada disto existe antes de a primeira tela abrir e o controle descansar;
 *  - apertou uma tecla, tudo espera parado até o controle descansar de novo;
 *  - a TV é medida com as peças caindo: a que não dá conta fica com menos, ou só com
 *    os enfeites parados (enfeites.ts guarda o resultado);
 *  - sem ninguém mexer por uns minutos, para de cair.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EnfeiteDaMarca } from "../epoca/Ambiente";
import { useClimaPausado } from "../epoca/efeitos";
import { PECAS_VARAL } from "../epoca/enfeites";
import { PROPORCAO, VARIANTES, figura, tom, type Figura } from "../epoca/figuras";
import { ACIMA, brasa, cristalDesenhado, curva, desenharMonte, flocoMacio, monteDe, preparar } from "../epoca/pincel";
import { TEMAS, type Clima, type Desenho, type EspecParticula, type Tema } from "../epoca/temas";
import { MarcaVision } from "../components/Marca";
import { guardarFolego, jaMedida, useEnfeitesTv, type Folego } from "./enfeites";

/** Da mesa para o sofá: o que o site desenha fica maior na TV, e o que cai, maior ainda. */
const MAIOR = 1.7, CAINDO = 2;
/** Quanto o controle descansa antes de os enfeites voltarem a se mexer. */
const DESCANSO_MS = 900;
/** Depois disto sem ninguém mexer no controle, para de cair. */
const DORME_MS = 6 * 60_000;
/** Menos quadros por segundo do que isto, com as peças caindo, é travado: fica com menos, ou parado. */
const QUADROS_BONS = 26;

const ALTO = 1080;

const entre = (a: number, b: number) => a + Math.random() * (b - a);
const sortear = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];
const TECLAS = ["keydown", "mousemove"] as const;

/** Chama `f` quando ninguém mexe no controle há `ms`. Devolve como desistir. */
function comCalma(ms: number, f: () => void): () => void {
  let t = 0;
  const contar = () => { window.clearTimeout(t); t = window.setTimeout(() => { parar(); f(); }, ms); };
  const parar = () => { window.clearTimeout(t); TECLAS.forEach((n) => window.removeEventListener(n, contar, true)); };
  TECLAS.forEach((n) => window.addEventListener(n, contar, true));
  contar();
  return parar;
}

/* ───────────── O que cai ───────────── */

/**
 * Tudo aqui é desenhado uma vez só: o desenho sai do processador, e a placa de vídeo recebe a imagem
 * pronta. Os degradês dos fogos, desenhados por ela, derrubavam o emulador do Google TV (Android 14).
 */
const UMA_VEZ: CanvasRenderingContext2DSettings = { willReadFrequently: true };

function tela(larg: number, alt: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(larg));
  cv.height = Math.max(1, Math.round(alt));
  return [cv, cv.getContext("2d", UMA_VEZ)];
}

/** Uma cópia do desenho pronto, no tamanho em que aparece. */
function copia(img: HTMLCanvasElement, larg: number, alt = larg): HTMLCanvasElement {
  const [cv, c] = tela(larg, alt);
  c?.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

/** Liga um movimento da folha de estilo. O nome antigo (webkit) serve a todas as TVs. */
function mexer(el: HTMLElement, classe: string, segundos: number) {
  el.className = `ct ct-${classe}`;
  el.style.webkitAnimationDuration = `${segundos.toFixed(2)}s`;
  el.style.webkitAnimationDelay = `${(-Math.random() * segundos).toFixed(2)}s`; // já no meio do caminho
}

/** Os caminhos que têm o espelho deles: um ou outro, para não irem todas para o mesmo lado. */
const umDosDois = (caminho: string) => `${caminho}-${Math.random() < 0.5 ? 1 : 2}`;

/**
 * Uma peça: o próprio desenho, com uma animação só, que tem o caminho e o jeito dele no ar.
 * Cada animação é uma camada na placa de vídeo da TV, e o fim de cada volta acorda a
 * página: por isso é uma por peça, e comprida.
 */
function peca(desenho: HTMLElement, larg: number, caminho: string, segundos: number, alfa = 1): HTMLElement {
  mexer(desenho, caminho, segundos);
  desenho.style.left = `${Math.round(entre(20, 1900 - larg))}px`;
  if (alfa < 1) desenho.style.opacity = alfa.toFixed(2);
  return desenho;
}

/**
 * A neve cai em punhados: uns flocos desenhados juntos, longe uns dos outros, numa
 * imagem só. São dezenas de flocos com o peso de poucas peças. Três distâncias: os de
 * longe são pequenos e lentos, os de perto, grandes e rápidos.
 */
const DISTANCIAS = [
  { flocos: 15, tam: [4, 6], alfa: [0.4, 0.65], vel: 40 },
  { flocos: 9, tam: [7, 10], alfa: [0.65, 0.9], vel: 62 },
  { flocos: 5, tam: [12, 16], alfa: [0.55, 0.8], vel: 92 },
] as const;
const PUNHADO = { l: 440, a: 280 };
function punhado(d: (typeof DISTANCIAS)[number]): HTMLElement {
  const [cv, c] = tela(PUNHADO.l, PUNHADO.a);
  for (let i = 0; i < d.flocos; i++) {
    const t = entre(d.tam[0], d.tam[1]);
    if (c) c.globalAlpha = entre(d.alfa[0], d.alfa[1]);
    // Um floco em cada fatia da largura: eles não se amontoam.
    c?.drawImage(flocoMacio(t), ((i + Math.random() * 0.8) / d.flocos) * (PUNHADO.l - t), Math.random() * (PUNHADO.a - t), t, t);
  }
  return peca(cv, PUNHADO.l, umDosDois("neva"), 1400 / (d.vel * entre(0.85, 1.15)));
}

/** O jeito de cada figura no ar, como no site (Ambiente.tsx, desenharFigura). */
function daFigura(e: EspecParticula, f: Figura): HTMLElement {
  const [t0, t1] = e.tam ?? [10, 16], [v0, v1] = e.vel ?? [18, 32];
  const perto = Math.random(), larg = (t0 + (t1 - t0) * perto) * CAINDO, alt = larg * (PROPORCAO[f] ?? 1);
  const vel = (v0 + (v1 - v0) * perto) * 1.6, alfa = 0.76 + 0.24 * perto;
  const img = copia(figura(f, sortear(e.cores ?? ["#ffffff"]), Math.round(larg), Math.floor(Math.random() * (VARIANTES[f] ?? 1))), larg, alt);
  if (e.voa) {
    // As asas batem por conta própria, dentro de quem atravessa a tela.
    const fora = document.createElement("i");
    mexer(fora, umDosDois("voa"), 2100 / entre(48, 90));
    mexer(img, "bate", entre(3, 4.4));
    img.style.opacity = alfa.toFixed(2);
    fora.style.top = `${Math.round(entre(60, 640))}px`;
    fora.appendChild(img);
    return fora;
  }
  if (e.sobe) return peca(img, larg, umDosDois("sobe"), 1300 / vel, alfa);
  const cai = 1200 / vel;
  if (f === "brilho") return peca(img, larg, "pisca", cai);
  if (f === "coracao" || f === "letras" || f === "sorriso") return peca(img, larg, umDosDois("balanca"), cai, alfa);
  return peca(img, larg, umDosDois(e.vira ? "folha" : "gira"), cai, alfa);
}

function daEspec(e: EspecParticula): HTMLElement {
  if (e.tipo === "neve") return punhado(sortear(DISTANCIAS));
  if (e.tipo === "confete") {
    const t = entre(5, 8) * CAINDO, papel = document.createElement("i");
    papel.style.cssText = `width:${t.toFixed(1)}px;height:${(t * 0.7).toFixed(1)}px;background:${sortear(e.cores ?? ["#ffffff"])}`;
    return peca(papel, t, umDosDois("papel"), 1200 / entre(68, 104), 0.95);
  }
  if (e.tipo === "faisca") {
    const t = entre(6, 13) * CAINDO;
    return peca(copia(brasa(sortear(e.cores ?? ["#ffb020"])), t), t, "brasa", entre(6, 11));
  }
  return daFigura(e, e.figura ?? "estrela");
}

/** O trenó do Papai Noel: cruza o céu, embaixo do festão, e volta a passar um minuto depois. */
function treno(): HTMLElement {
  const t = document.createElement("i");
  t.className = "ct ct-treno";
  return t;
}

/** Como fazer cada peça que cai nesta data. */
function pecasDoClima(tema: Tema, folego: Folego): (() => HTMLElement)[] {
  const muitas = folego === 2;
  if (tema.particulas[0].tipo === "neve") {
    const cristal = () => peca(copia(cristalDesenhado(), entre(24, 34)), 34, umDosDois("gira"), 1200 / entre(34, 48), entre(0.75, 0.95));
    return [...(muitas ? [5, 4, 3] : [3, 3, 2]).flatMap((n, i) => Array.from({ length: n }, () => () => punhado(DISTANCIAS[i]))), ...Array.from({ length: muitas ? 4 : 2 }, () => cristal), treno];
  }
  // As mais cheias do site (Carnaval, Namorados) são as mais cheias aqui.
  const n = Math.round((muitas ? 26 : 13) * Math.min(1.25, Math.max(0.8, tema.max / 76)));
  const total = tema.particulas.reduce((s, e) => s + e.peso, 0);
  return tema.particulas.flatMap((e) => Array.from({ length: Math.max(1, Math.round((n * e.peso) / total)) }, () => () => daEspec(e)));
}

/** Um estouro de fogos inteiro, já aberto; o CSS o faz crescer e sumir. */
function estouro(cores: string[]): HTMLCanvasElement {
  const lado = 340, [cv, c] = tela(lado, lado);
  if (!c) return cv;
  const cor = sortear(cores), outra = sortear(cores), n = 30;
  c.translate(lado / 2, lado / 2);
  c.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.16, r = (i % 2 ? 0.98 : 0.72) * entre(0.9, 1) * (lado / 2 - 6), daVez = i % 3 ? cor : outra;
    const x = Math.cos(a), y = Math.sin(a), g = c.createLinearGradient(x * r * 0.42, y * r * 0.42, x * r, y * r);
    g.addColorStop(0, "rgba(255, 255, 255, 0)");
    g.addColorStop(0.7, daVez);
    g.addColorStop(1, "#ffffff");
    c.strokeStyle = g;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(x * r * 0.42, y * r * 0.42);
    c.lineTo(x * r, y * r);
    c.stroke();
  }
  return cv;
}
/** Os fogos: de tempos em tempos um estouro, cada vez num canto do céu. Devolve como parar. */
function soltarFogos(caixa: HTMLElement, cores: string[], folego: Folego): () => void {
  const estouros = Array.from({ length: folego + 1 }, () => estouro(cores));
  let t = 0, vez = 0;
  const soltar = () => {
    t = window.setTimeout(soltar, entre(2400, 4600));
    if (document.hidden || !/ mexe/.test(caixa.parentElement?.className ?? "")) return;
    const cv = estouros[vez++ % estouros.length], antes = cv.parentElement, i = document.createElement("i");
    i.className = "ct-fogo";
    i.style.left = `${Math.round(entre(180, 1400))}px`;
    i.style.top = `${Math.round(entre(-30, 190))}px`;
    i.appendChild(cv);
    if (antes) caixa.removeChild(antes);
    caixa.appendChild(i);
  };
  t = window.setTimeout(soltar, 1500);
  return () => window.clearTimeout(t);
}

/** Quadros por segundo da página, contados por `ms`. */
function contarQuadros(ms: number, aoSaber: (porSegundo: number) => void): () => void {
  let n = 0, comeco = 0, pedido = requestAnimationFrame(function conta(t) {
    if (!comeco) comeco = t;
    if (t - comeco >= ms) { aoSaber((n * 1000) / (t - comeco)); return; }
    n++;
    pedido = requestAnimationFrame(conta);
  });
  return () => cancelAnimationFrame(pedido);
}

/** Com as peças já caindo e o controle parado, vê se a TV dá conta. Uma conta ruim é conferida antes de valer. */
function medir(folego: Folego, vez = 0): () => void {
  let parar = comCalma(1500, () => {
    parar = contarQuadros(1600, (porSegundo) => {
      if (document.hidden) { parar = medir(folego, vez); return; }
      if (porSegundo >= QUADROS_BONS) guardarFolego(folego);
      else if (vez === 0) parar = medir(folego, 1);
      else guardarFolego((folego - 1) as Folego);
    });
  });
  return () => parar();
}

/** As peças da data, soltas numa caixa por cima do app, sem receber clique nem foco. */
function Caindo({ clima, folego }: { clima: Clima; folego: Folego }) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const tema = TEMAS[clima];
    const fazer = pecasDoClima(tema, folego);
    // Umas poucas por vez, para não segurar a página; entram todas juntas no fim.
    const prontas = document.createDocumentFragment();
    const parar: (() => void)[] = [];
    let t = window.setTimeout(function seguir() {
      for (let k = 0; k < 4 && fazer.length; k++) prontas.appendChild(fazer.pop()!());
      if (fazer.length) { t = window.setTimeout(seguir, 16); return; }
      el.appendChild(prontas);
      el.className += " acesa";
      if (tema.fogos) parar.push(soltarFogos(el, tema.fogos, folego));
      if (!jaMedida()) parar.push(medir(folego));
    }, 0);
    return () => { window.clearTimeout(t); parar.forEach((f) => f()); el.textContent = ""; el.className = "clima-tv"; };
  }, [clima, folego]);
  return <div ref={caixa} className="clima-tv" />;
}

/* ───────────── O varal ───────────── */

/** Os arcos do fio. Começam um pouco para fora, para a primeira peça inteira ficar logo depois do menu. */
const ARCO = 64, ARCOS = 31, ANTES = -16, LARGURA = 1920;

const comAlfa = (cor: string, a: number) => tom(cor, 0).replace("rgb(", "rgba(").replace(")", `, ${a})`);
/** O clarão de uma em cada três lâmpadas: um pedaço do varal, que se repete na tela toda. Imagem pronta: como degradê da página, derrubava o Google TV. */
function luzAcesa(n: number, cor: string, y: number): string {
  const larg = ARCO * 3, raio = 34, [cv, c] = tela(larg, 70), meio = ANTES + (n + 0.5) * ARCO;
  if (!c) return "";
  // Quem passa da borda do pedaço continua do outro lado.
  for (const x of [meio - larg, meio, meio + larg]) {
    const g = c.createRadialGradient(x, y, 0, x, y, raio);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.22, comAlfa(tom(cor, 0.35), 0.9));
    g.addColorStop(0.45, comAlfa(cor, 0.4));
    g.addColorStop(1, comAlfa(cor, 0));
    c.fillStyle = g;
    c.fillRect(x - raio, y - raio, raio * 2, raio * 2);
  }
  return cv.toDataURL();
}

/** O varal na borda de cima da tela: o fio e, em dois grupos que balançam um para cada lado, as peças da data. */
function Varal({ clima }: { clima: Clima }) {
  const { tipo, cores, fio } = TEMAS[clima].varal;
  const queda = tipo === "luzes" ? 25 : 19;
  const fios = Array.from({ length: ARCOS }, (_, i) => `M${ANTES + i * ARCO} 1 Q${ANTES + (i + 0.5) * ARCO} ${queda} ${ANTES + (i + 1) * ARCO} 1`).join("");
  const alto = (1 + queda) / 2;
  const grupo = (n: number, cada: number, desenho: (i: number) => ReactNode) =>
    Array.from({ length: ARCOS }, (_, i) => i).filter((i) => i % cada === n).map((i) => <g key={i} transform={`translate(${ANTES + (i + 0.5) * ARCO} ${alto})`}>{desenho(i)}</g>);
  const caixa = { width: LARGURA, height: 70, viewBox: `0 0 ${LARGURA} 70` };
  const cor = (i: number) => cores[i % cores.length];
  const luzes = useMemo(() => (tipo === "luzes" ? [0, 1, 2].map((n) => luzAcesa(n, cores[n % cores.length], alto + 15)) : []), [tipo, cores, alto]);
  return (
    <div className="varal-tv">
      <svg {...caixa}>
        <path d={fios} fill="none" stroke={tom(fio, 0.12)} strokeWidth="2.6" />
        {tipo === "luzes" && <path d={fios} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1" strokeDasharray="3 5" />}
        {tipo === "luzes" && grupo(0, 1, (i) => <Lampada cor={cor(i)} />)}
      </svg>
      {tipo === "luzes"
        ? luzes.map((luz, n) => <i key={n} className={`varal-tv-luz varal-tv-luz-${n}`} style={{ backgroundImage: `url(${luz})` }} />)
        : [0, 1].map((n) => (
          <svg key={n} {...caixa} className={`varal-tv-pecas varal-tv-pecas-${n}`}>
            {grupo(n, 2, (i) => <g transform="scale(1.8) translate(-10 -1)">{PECAS_VARAL[tipo](cor(i), i)}</g>)}
          </svg>
        ))}
    </div>
  );
}

/** No Natal, em vez do varal, um festão de pinheiro com laços, bolas e luzinhas: uma imagem que se repete e, por cima, três só com as luzes acesas. */
const Festao = () => <div className="varal-tv festao-tv"><i /><i /><i /></div>;

/** Uma lâmpada apagada (quase): o soquete, o vidro e o brilho do vidro. */
const Lampada = ({ cor }: { cor: string }) => (
  <>
    <path d="M0 27C-5.6 24-8.4 17-7.4 11C-6.6 5.4 6.6 5.4 7.4 11C8.4 17 5.6 24 0 27Z" fill={tom(cor, -0.12)} />
    <path d="M0 27C-5.6 24-8.4 17-7.4 11C-6.8 7-2 6 0 6Z" fill="#fff" opacity="0.14" />
    <path d="M-3.8 11.4C-4.4 14-3.8 17.4-2.6 19.6" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" />
    <rect x="-4.6" y="-1.6" width="9.2" height="9" rx="2" fill="#1c3a26" /><path d="M-4.6 1.6H4.6M-4.6 4.6H4.6" stroke="#0c1c12" strokeWidth="1" />
  </>
);

/* ───────────── O conjunto, por cima do app ───────────── */

let vestida = "";
function vestir(clima: Clima | null) {
  const nova = clima ? `data-${clima}` : "", raiz = document.documentElement.classList;
  if (nova === vestida) return;
  if (vestida) raiz.remove(vestida);
  if (nova) raiz.add(nova);
  vestida = nova;
}

/** O varal e o que cai. Ficam no app inteiro, menos no player e na TV ao vivo; `coberto` (a ficha, que é limpa como no site), esperam parados. `ceu`: a tela tem o destaque no alto, por onde o trenó do Natal passa. */
export function ClimaTv({ coberto, ceu }: { coberto?: boolean; ceu?: boolean }) {
  const { clima, folego } = useEnfeitesTv();
  const pausado = useClimaPausado() || !!coberto;
  const caixa = useRef<HTMLDivElement>(null);
  const [calmo, setCalmo] = useState(false);
  // Primeiro a tela abre; os enfeites chegam quando ninguém está esperando por nada.
  useEffect(() => (clima && !calmo && !pausado ? comCalma(DESCANSO_MS, () => setCalmo(true)) : undefined), [clima, calmo, pausado]);

  // O que é só estilo (a neve em cima dos cartões) segue a classe na raiz. Ela fica depois de posta: sair para um filme e voltar não a tira e põe de novo.
  useEffect(() => { if (!clima || calmo) vestir(clima); }, [clima, calmo]);

  const aparece = !!clima && calmo;
  useEffect(() => {
    const el = caixa.current;
    if (!el || !aparece || !folego) return;
    let espera = 0, sono = 0;
    const jeito = (c: string) => { el.className = `enfeites-tv${c}`; };
    const seguir = () => {
      espera = 0;
      if (pausado) return;
      jeito(" anda mexe");
      sono = window.setTimeout(() => jeito(" anda dorme"), DORME_MS);
    };
    const parar = () => {
      if (!espera) { jeito(" anda"); window.clearTimeout(sono); } else window.clearTimeout(espera);
      espera = window.setTimeout(seguir, DESCANSO_MS);
    };
    jeito(" anda");
    seguir();
    TECLAS.forEach((n) => window.addEventListener(n, parar, true));
    return () => { window.clearTimeout(espera); window.clearTimeout(sono); jeito(""); TECLAS.forEach((n) => window.removeEventListener(n, parar, true)); };
  }, [aparece, folego, pausado]);

  if (!clima || !calmo) return null;
  return (
    <div ref={caixa} className="enfeites-tv" data-ceu={ceu ? "" : undefined} aria-hidden="true">
      {clima === "natal" ? <Festao /> : <Varal clima={clima} />}
      {folego > 0 && <Caindo clima={clima} folego={folego} />}
    </div>
  );
}

/* ───────────── O que fica dentro das telas ───────────── */

/** O enfeite da data (gorro, coroa, chapéu de palha...) em cima do que vier dentro: a foto do perfil no menu, a marca. */
export function EnfeitadoTv({ tamanho, classe = "avatar-tv", children }: { tamanho: number; classe?: string; children: ReactNode }) {
  const { clima } = useEnfeitesTv();
  return (
    <span className={`enfeitado-tv ${classe}`} style={{ width: tamanho, height: tamanho }}>
      {children}
      {/* O lugar de cada enfeite é medido na marca do site, de 38 px (styles/epoca.css). */}
      {clima && <span className="enfeitado-tv-enfeite" style={{ transform: `scale(${(tamanho / 38).toFixed(3)})` }}><EnfeiteDaMarca clima={clima} /></span>}
    </span>
  );
}

/** A marca, com o enfeite da data. */
export const MarcaTv = ({ tamanho }: { tamanho: number }) => <EnfeitadoTv tamanho={tamanho} classe="marca-tv"><MarcaVision tamanho={tamanho} /></EnfeitadoTv>;

/** A neve, as pétalas ou o confete que já juntaram em cima de um botão grande. */
export function MonteTv() {
  const { clima } = useEnfeitesTv();
  const ref = useRef<HTMLCanvasElement>(null);
  const junta = clima && TEMAS[clima].acumula ? clima : null;
  useLayoutEffect(() => {
    const cv = ref.current, larg = cv?.parentElement?.offsetWidth ?? 0;
    if (!cv || !junta || !larg) return;
    const raio = 36, c = cv.getContext("2d", UMA_VEZ);
    cv.width = larg;
    cv.height = Math.ceil(ACIMA * MAIOR + raio);
    cv.style.top = `${-ACIMA * MAIOR}px`;
    if (c) montinho(c, junta, larg, raio);
  }, [junta]);
  return junta && <canvas ref={ref} className="monte-tv" aria-hidden="true" />;
}

/** O montinho parado, alto como quem já caiu a noite toda; a borda da peça fica em y = ACIMA (na medida da TV). */
function montinho(c: CanvasRenderingContext2D, clima: Clima, larg: number, raio: number) {
  const prep = preparar(TEMAS[clima]), w = larg / MAIOR, r = raio / MAIOR;
  const guardado = monteDe(`tv:${clima}:${larg}`, w, prep.paleta.length), p = { monte: { h: guardado.h.slice(), cor: guardado.cor }, w, raio: r };
  // Na descida da borda não para nada: o montinho afina até sumir.
  p.monte.h.forEach((h, i) => { p.monte.h[i] = Math.min(2.8, 1.25 + h) * (r ? Math.max(0, 1 - (curva(p, i) / r) * 2.2) : 1); });
  c.save();
  c.scale(MAIOR, MAIOR);
  desenharMonte(c, p, prep);
  c.restore();
}

/** Quantos px da TV tem cada quadradinho da cena, para cada um do site. */
const PIXEL = 1.4;
const CENA = { l: 1920, a: 160, chao: 24 };

function pixels(c: CanvasRenderingContext2D, d: Desenho, x: number, y: number, celula: number, atras: boolean) {
  d.arte.forEach((linha, j) => {
    for (let i = 0; i < linha.length; i++) {
      const cor = d.cores[linha[i]];
      if (!cor) continue;
      c.fillStyle = atras ? tom(cor, -0.24) : cor;
      c.fillRect(Math.round(x + i * celula), Math.round(y + j * celula), Math.ceil(celula), Math.ceil(celula));
    }
  });
}

/** A cena de pixel da data (pinheiros e boneco de neve, fogueira, abóboras...) no pé da tela, com a saudação. */
function Cena({ clima }: { clima: Clima }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tema = TEMAS[clima];
  useLayoutEffect(() => {
    const cv = ref.current, c = cv?.getContext("2d", UMA_VEZ);
    if (!cv || !c) return;
    const { grupos, chao } = tema.cena, piso = CENA.a - CENA.chao;
    c.clearRect(0, 0, CENA.l, CENA.a);
    // As colinas ao longe (as mesmas do rodapé do site, numa caixa de 1200 x 100).
    c.save();
    c.translate(0, 18);
    c.scale(CENA.l / 1200, (piso - 14) / 100);
    c.fillStyle = chao[1];
    for (const [alfa, y0, pontos] of [[0.16, 62, [120, 30, 260, 34, 380, 56, 500, 78, 620, 84, 760, 50, 900, 16, 1040, 20, 1200, 58]], [0.3, 82, [160, 52, 300, 66, 460, 78, 620, 90, 760, 58, 900, 74, 1040, 90, 1100, 88, 1200, 70]]] as const) {
      c.globalAlpha = alfa;
      c.beginPath();
      c.moveTo(0, y0);
      for (let i = 0; i < pontos.length; i += 6) c.bezierCurveTo(pontos[i], pontos[i + 1], pontos[i + 2], pontos[i + 3], pontos[i + 4], pontos[i + 5]);
      c.lineTo(1200, 101);
      c.lineTo(0, 101);
      c.fill();
    }
    c.restore();
    // Os três grupos: um em cada ponta e um no meio do que o menu deixa livre.
    const vao = 10;
    grupos.forEach((pecas, g) => {
      const larguras = pecas.map((p) => p.d.arte[0].length * p.celula * PIXEL);
      const total = larguras.reduce((s, l) => s + l, 0) + vao * (pecas.length - 1);
      let x = g === 0 ? 190 : g === 1 ? 1040 - total / 2 : 1850 - total;
      pecas.forEach((p, i) => {
        const celula = p.celula * PIXEL, noAr = p.classe === "flutua" ? 24 : p.classe === "voa" ? 36 : p.classe === "atras" ? 5 : 0;
        pixels(c, p.d, x, piso + 3 - noAr - p.d.arte.length * celula, celula, p.classe === "atras");
        x += larguras[i] + vao;
      });
    });
    c.fillStyle = chao[0];
    c.fillRect(0, piso, CENA.l, CENA.chao);
    for (let x = 0; x < CENA.l; x += 92) { c.fillRect(x, piso - 4, 21, 4); c.fillRect(x + 29, piso - 4, 9, 4); c.fillRect(x + 55, piso - 4, 29, 4); }
    c.fillStyle = chao[1];
    c.fillRect(0, CENA.a - 7, CENA.l, 7);
    if (tema.acumula) { c.save(); c.translate(0, piso - ACIMA * MAIOR); montinho(c, clima, CENA.l, 0); c.restore(); }
  }, [clima, tema]);
  return (
    <div className="cena-tv" aria-hidden="true">
      <canvas ref={ref} width={CENA.l} height={CENA.a} />
      <strong style={{ color: tom(tema.varal.cores[0], 0.45) }}>{tema.saudacao}</strong>
    </div>
  );
}

/** A do Natal: uma vila na neve, numa imagem pronta, e as luzes da árvore, que piscam por cima. */
const Vila = ({ acesa }: { acesa: boolean }) => <div className={`cena-tv vila-tv${acesa ? " acesa" : ""}`} aria-hidden="true"><i /><strong>{TEMAS.natal.saudacao}</strong></div>;

/** A cena no fim de uma tela (a última fileira, uma lista vazia). Espera a tela assentar. `sobra`: quanto da tela está livre embaixo; sem lugar para ela, não aparece. */
export function CenaTv({ sobra = ALTO }: { sobra?: number }) {
  const { clima, folego } = useEnfeitesTv();
  const [vez, setVez] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setVez(true), 450); return () => window.clearTimeout(t); }, []);
  if (!clima || !vez || sobra < (clima === "natal" ? 236 : CENA.a - 12)) return null;
  return clima === "natal" ? <Vila acesa={folego > 0} /> : <Cena clima={clima} />;
}

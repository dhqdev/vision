/**
 * O clima da data comemorativa por cima do app (o tema de cada data está em
 * temas.ts): neve no Natal, confete no Carnaval, pétalas na Páscoa, corações no
 * Dia dos Namorados, faíscas e fogos na Festa Junina, balões no Dia das
 * Crianças, morcegos e folhas no Halloween...
 *
 * O que cai e toca o alto das peças marcadas com data-neve (a barra do topo,
 * a barra do celular, o chão do rodapé) fica ali, formando um montinho com as
 * cores do que caiu. O que cai vai num canvas por cima de tudo, sem capturar
 * toque nem clique; o montinho vai num canvas pequeno DENTRO de cada peça, logo
 * acima da borda: anda junto com ela na rolagem do celular (a barra do Safari
 * encolhendo não o separa da barra) e some com ela (busca aberta).
 *
 * É enfeite e se comporta como enfeite: desenha 30 quadros por segundo (o que
 * cai devagar não pede mais), só mede as peças de vez em quando e para tudo
 * enquanto a página rola. Passando a tela com o dedo ninguém repara num floco
 * parado, mas todo mundo sente a página engasgar.
 */
import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { ehTv } from './aparelho';
import { ENFEITES, GorroNatal, PECAS_VARAL } from './enfeites';
import { PROPORCAO, VARIANTES, figura, tom, type Figura } from './figuras';
import { TEMAS, type Clima, type Desenho, type EspecParticula, type Tema } from './temas';
import { NO_DEDO } from '../components/tela';
import { aoMudarRolagem, estaRolando } from '../lib/rolagem';
import '../styles/epoca.css';

/** Largura de cada coluna do que se acumula, em px da tela. */
const CELULA = 3;
/** Altura máxima do montinho, em colunas empilhadas. */
const MONTE_MAX = 3;
/** Quanto o canvas do montinho sobe acima da borda da peça, em px. */
const ACIMA = MONTE_MAX * CELULA + 3;
/** O descanso entre um quadro e o próximo: com a espera pela tela, dá uns 30 por segundo. */
const DESCANSO_MS = 24;
/** De quanto em quanto tempo a posição das peças é medida: elas quase não se mexem. */
const MEDIR_MS = 250;

/* ───────────── desenhos ───────────── */

/** Um desenho de pixel em SVG (a cena do rodapé). */
export function DesenhoPixel({ d, celula, className, style }: { d: Desenho; celula?: number; className?: string; style?: CSSProperties }) {
  const rects: ReactNode[] = [];
  d.arte.forEach((linha, y) => {
    for (let x = 0; x < linha.length; x++) {
      const c = d.cores[linha[x]];
      if (c) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1.04} height={1.04} fill={c} />);
    }
  });
  const larg = d.arte[0].length;
  return (
    <svg className={className} style={style} viewBox={`0 0 ${larg} ${d.arte.length}`} shapeRendering="crispEdges" aria-hidden="true"
      {...(celula ? { width: larg * celula, height: d.arte.length * celula } : {})}>
      {rects}
    </svg>
  );
}

/**
 * A neve do Natal: floco redondo e macio (borda esfumada), em
 * três profundidades, e de vez em quando um cristal de seis pontas girando.
 * As imagens ficam prontas uma vez só, já na densidade da tela.
 */
const flocos = new Map<number, HTMLCanvasElement>();
function flocoMacio(diam: number): HTMLCanvasElement {
  const chave = Math.round(diam * 2);
  const pronto = flocos.get(chave);
  if (pronto) return pronto;
  const esc = 3;
  const lado = Math.ceil(diam * esc) + 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = lado;
  const c = cv.getContext('2d');
  if (c) {
    const r = lado / 2;
    const g = c.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.92)');
    g.addColorStop(1, 'rgba(235,244,255,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(r, r, r, 0, Math.PI * 2);
    c.fill();
  }
  flocos.set(chave, cv);
  return cv;
}
let cristalPronto: HTMLCanvasElement | null = null;
function cristalDesenhado(): HTMLCanvasElement {
  if (cristalPronto) return cristalPronto;
  const lado = 60;
  const cv = document.createElement('canvas');
  cv.width = cv.height = lado;
  const c = cv.getContext('2d');
  if (c) {
    c.translate(lado / 2, lado / 2);
    c.strokeStyle = '#ffffff';
    c.lineCap = 'round';
    c.shadowColor = 'rgba(200, 225, 255, 0.9)';
    c.shadowBlur = 4;
    for (let k = 0; k < 6; k++) {
      c.save();
      c.rotate((k * Math.PI) / 3);
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -24); c.stroke();
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(0, -10); c.lineTo(-6, -16); c.moveTo(0, -10); c.lineTo(6, -16); c.stroke();
      c.beginPath(); c.moveTo(0, -17); c.lineTo(-4, -21); c.moveTo(0, -17); c.lineTo(4, -21); c.stroke();
      c.restore();
    }
    c.beginPath(); c.arc(0, 0, 3.2, 0, Math.PI * 2); c.fillStyle = '#ffffff'; c.fill();
  }
  cristalPronto = cv;
  return cv;
}

/** A faísca da fogueira: um ponto de brasa com o brilho em volta. */
const brasas = new Map<string, HTMLCanvasElement>();
function brasa(cor: string): HTMLCanvasElement {
  const pronta = brasas.get(cor);
  if (pronta) return pronta;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const c = cv.getContext('2d');
  if (c) {
    const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, tom(cor, 0.5));
    g.addColorStop(0.36, cor);
    g.addColorStop(1, 'rgba(255, 120, 0, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
  }
  brasas.set(cor, cv);
  return cv;
}

/* ───────────── montinhos ───────────── */

interface Monte { h: Float32Array; cor: Uint8Array }

/** Os montinhos ficam guardados enquanto o app está aberto (trocar de tela não derrete nada). */
const montes = new Map<string, Monte>();

function monteDe(chave: string, largura: number, paleta: number): Monte {
  const cols = Math.max(1, Math.ceil(largura / CELULA));
  const antes = montes.get(chave);
  if (antes && antes.h.length === cols) return antes;
  const h = new Float32Array(cols);
  const cor = new Uint8Array(cols * MONTE_MAX);
  if (antes) {
    // A peça mudou de largura (busca aberta, janela): estica o que já tinha.
    for (let i = 0; i < cols; i++) {
      const j = Math.min(antes.h.length - 1, Math.floor((i / cols) * antes.h.length));
      h[i] = antes.h[j];
      for (let k = 0; k < MONTE_MAX; k++) cor[i * MONTE_MAX + k] = antes.cor[j * MONTE_MAX + k];
    }
  } else {
    // Já começa com uma camada fina e irregular, como se tivesse caído antes.
    for (let i = 0; i < cols; i++) {
      h[i] = 0.5 + 0.6 * Math.abs(Math.sin(i * 0.37) + Math.sin(i * 0.11 + 1.3)) * 0.5 + Math.random() * 0.35;
      for (let k = 0; k < MONTE_MAX; k++) cor[i * MONTE_MAX + k] = Math.floor(Math.random() * paleta);
    }
  }
  const m = { h, cor };
  montes.set(chave, m);
  return m;
}

/* ───────────── o que cai (ou sobe) ───────────── */

interface Particula {
  tipo: EspecParticula['tipo'];
  x: number; y: number; vy: number; vx: number;
  fase: number; giro: number; amp: number;
  /** Lado (neve, confete, faísca) ou largura e altura da figura. */
  tam: number; larg: number; alto: number;
  alfa: number; cor: string;
  /** Índice da cor na paleta do montinho. */
  tinta: number;
  img: HTMLCanvasElement | null;
  figura: Figura | null;
  vira: boolean; sobe: boolean; voa: boolean;
  /** Floco grande (cristal): brilha devagar enquanto cai. */
  cristal: boolean;
  /** O giro no próprio eixo (rad) e a velocidade dele (rad por segundo). */
  rot: number; vrot: number;
  /** Faísca: segundos de vida que restam e o total. */
  vida: number; total: number;
}

/** Como é cada pedacinho do montinho: papel picado, pétala/folha, ou redondo. */
type Pedaco = 'papel' | 'petala' | 'redondo';
const PEDACO: Partial<Record<Figura, Pedaco>> = {
  petala: 'petala', folha: 'petala', 'folha-seca': 'petala', ipe: 'petala', flor: 'petala', pena: 'petala', coracao: 'redondo', sorriso: 'redondo', estrela: 'redondo',
};

interface Preparo { tema: Tema; paleta: string[]; indice: Map<string, number>; pesoTotal: number; pedaco: Pedaco }

function preparar(tema: Tema): Preparo {
  const paleta: string[] = [];
  const indice = new Map<string, number>();
  const guardar = (c: string) => { if (!indice.has(c)) { indice.set(c, paleta.length); paleta.push(c); } };
  for (const e of tema.particulas) {
    if (e.sobe || e.voa) continue; // o que sobe ou voa nunca pousa
    if (e.tipo === 'neve') guardar('#ffffff');
    e.cores?.forEach(guardar);
  }
  if (!paleta.length) guardar('#ffffff');
  const maior = [...tema.particulas].filter((e) => !e.sobe && !e.voa).sort((a, b) => b.peso - a.peso)[0];
  const pedaco = (maior?.figura && PEDACO[maior.figura]) || 'papel';
  return { tema, paleta, indice, pesoTotal: tema.particulas.reduce((s, e) => s + e.peso, 0), pedaco };
}

function sortearEspec(p: Preparo): EspecParticula {
  let r = Math.random() * p.pesoTotal;
  for (const e of p.tema.particulas) { r -= e.peso; if (r <= 0) return e; }
  return p.tema.particulas[0];
}

const entre = (a: number, b: number) => a + Math.random() * (b - a);

function nova(p: Preparo, w: number, h: number, entrando: boolean): Particula {
  const e = sortearEspec(p);
  const sobe = !!e.sobe;
  const base: Particula = {
    tipo: e.tipo, x: Math.random() * w, y: 0, vy: 0, vx: -3 + Math.random() * 7,
    fase: Math.random() * Math.PI * 2, giro: 0.5 + Math.random() * 0.8, amp: 6 + Math.random() * 14,
    tam: 2, larg: 2, alto: 2, alfa: 1, cor: '#ffffff', tinta: 0, img: null, figura: null, vira: !!e.vira, sobe, voa: !!e.voa,
    vida: 0, total: 0, cristal: false, rot: 0, vrot: 0,
  };
  if (e.tipo === 'neve') {
    // Três profundidades: longe (pequeno, apagado, devagar), meio e perto (grande e rápido).
    const sorte = Math.random();
    base.tinta = p.indice.get('#ffffff') ?? 0;
    if (sorte < 0.06) {
      base.cristal = true;
      base.img = cristalDesenhado();
      base.rot = Math.random() * Math.PI;
      base.vrot = 0.24;
      base.tam = entre(13, 19);
      base.vy = entre(16, 26);
      base.amp = entre(14, 28);
      base.giro = entre(0.3, 0.7);
      base.alfa = entre(0.75, 0.95);
    } else if (sorte < 0.5) {
      base.tam = entre(2, 3.2);
      base.vy = entre(12, 22);
      base.amp = entre(4, 10);
      base.alfa = entre(0.35, 0.6);
    } else if (sorte < 0.88) {
      base.tam = entre(3.6, 5.2);
      base.vy = entre(22, 34);
      base.alfa = entre(0.65, 0.9);
    } else {
      base.tam = entre(6.5, 9);
      base.vy = entre(36, 52);
      base.amp = entre(16, 30);
      base.alfa = entre(0.55, 0.8);
    }
    if (!base.cristal) base.img = flocoMacio(base.tam);
  } else if (e.tipo === 'confete') {
    const cores = e.cores ?? ['#ffffff'];
    base.tam = entre(4, 7);
    base.vy = 42 + Math.random() * 22;
    base.alfa = 0.95;
    base.rot = Math.random() * Math.PI;
    base.vrot = entre(-2.4, 2.4);
    base.cor = cores[Math.floor(Math.random() * cores.length)];
    base.tinta = p.indice.get(base.cor) ?? 0;
  } else if (e.tipo === 'figura' && e.figura) {
    const cores = e.cores ?? ['#ffffff'];
    const [t0, t1] = e.tam ?? [10, 16];
    const [v0, v1] = e.vel ?? [18, 32];
    // As maiores estão mais perto: caem mais depressa e mais nítidas.
    const perto = Math.random();
    base.figura = e.figura;
    base.cor = cores[Math.floor(Math.random() * cores.length)];
    base.tam = Math.round(t0 + (t1 - t0) * perto);
    base.vy = v0 + (v1 - v0) * (perto * 0.7 + Math.random() * 0.3);
    base.alfa = 0.72 + 0.26 * perto;
    base.img = figura(e.figura, base.cor, base.tam, Math.floor(Math.random() * (VARIANTES[e.figura] ?? 1)));
    base.larg = base.tam;
    base.alto = base.tam * (PROPORCAO[e.figura] ?? 1);
    if (e.gira) {
      base.rot = e.figura === 'letras' || e.figura === 'sorriso' ? entre(-0.4, 0.4) : Math.random() * Math.PI * 2;
      base.vrot = e.gira * entre(0.5, 1.2) * (Math.random() < 0.5 ? -1 : 1);
    }
    if (sobe) { base.amp = entre(4, 10); base.giro = entre(0.35, 0.75); }
    else if (e.voa) { base.vx = entre(16, 34) * (Math.random() < 0.5 ? -1 : 1); base.amp = entre(8, 18); base.giro = entre(1, 1.7); }
    else if (base.vira) base.amp = entre(12, 30);
    base.tinta = p.indice.get(base.cor) ?? 0;
  } else {
    // Faísca da fogueira: sobe tremendo e se apaga no caminho.
    const cores = e.cores ?? ['#ffb020'];
    const [v0, v1] = e.vel ?? [22, 44];
    base.tam = entre(5, 11);
    base.vy = entre(v0, v1);
    base.amp = 4 + Math.random() * 10;
    base.giro = 1.2 + Math.random() * 1.6;
    base.cor = cores[Math.floor(Math.random() * cores.length)];
    base.img = brasa(base.cor);
    base.total = base.vida = entre(3, 7);
  }
  if (e.tipo !== 'figura') base.larg = base.alto = base.tam;
  if (base.voa && entrando) {
    // Entra pelo lado, em qualquer altura da metade de cima.
    base.x = base.vx > 0 ? -30 : w + 30;
    base.y = Math.random() * h * 0.6;
  } else if (sobe) {
    base.vy = -base.vy;
    base.y = entrando ? h + 10 + Math.random() * 40 : Math.random() * h;
    if (e.tipo === 'faisca' && !entrando) base.vida = Math.random() * base.total;
  } else {
    base.y = entrando ? -10 - base.alto - Math.random() * 40 : Math.random() * h;
  }
  return base;
}

/* ───────────── fogos ───────────── */

interface Fagulha { x: number; y: number; vx: number; vy: number; vida: number; total: number; cor: string }

function estourar(lista: Fagulha[], w: number, h: number, cores: string[]) {
  const x = w * entre(0.14, 0.86);
  const y = h * entre(0.1, 0.34);
  const cor = cores[Math.floor(Math.random() * cores.length)];
  const outra = cores[Math.floor(Math.random() * cores.length)];
  const n = 26 + Math.floor(Math.random() * 14);
  const forca = entre(70, 120);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.2;
    const v = forca * (0.75 + Math.random() * 0.3);
    const total = entre(1.1, 1.6);
    lista.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: total, total, cor: i % 3 === 0 ? outra : cor });
  }
}

/* ───────────── as peças onde as coisas pousam ───────────── */

interface Peca { el: HTMLElement; monte: Monte; x: number; topo: number; w: number; alto: number; raio: number; elem: Elemento }

/** Uma peça onde as coisas pousam, com o canvas do montinho dentro dela. */
interface Elemento {
  el: HTMLElement; chave: string; raio: number;
  /** O canvas do montinho (criado aqui, dentro da peça) e a borda da peça. */
  cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null; bordaX: number; bordaY: number;
  /** Tamanho desenhado e se precisa desenhar de novo. */
  larg: number; alt: number; sujo: boolean;
  /** Escondida (busca aberta): não recebe nada. */
  fora: boolean;
}

/** Quanto a borda arredondada abaixa o alto da peça na coluna i. */
function curva(p: Peca, i: number): number {
  if (p.raio <= 0) return 0;
  const centro = i * CELULA + CELULA / 2;
  const d = Math.min(centro, p.w - centro);
  if (d >= p.raio) return 0;
  const r = p.raio;
  return r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d)));
}

export function Ambiente({ clima, pausado = false }: { clima: Clima; pausado?: boolean }) {
  const tela = useRef<HTMLCanvasElement>(null);
  // Pausado (um vídeo tocando na tela): nada cai, o montinho fica parado nas barras.
  const pausadoAgora = useRef(pausado);
  const aoPausar = useRef<((p: boolean) => void) | null>(null);
  useEffect(() => {
    pausadoAgora.current = pausado;
    aoPausar.current?.(pausado);
  }, [pausado]);

  useEffect(() => {
    const cv = tela.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const prep = preparar(TEMAS[clima]);
    const { tema, paleta, pedaco } = prep;
    const sombras = paleta.map((c) => tom(c, -0.28));
    const calmo = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, dprMonte = 1, ox = 0, oy = 0;
    /** Devolve se o tamanho mudou de verdade (o canvas só é refeito, e apagado, nesse caso). */
    const ajustar = () => {
      dprMonte = Math.min(2, window.devicePixelRatio || 1);
      // No celular a densidade é altíssima e o que cai é macio: 1,5 basta e é metade dos pontos.
      dpr = Math.min(NO_DEDO ? 1.5 : 2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      w = r.width || window.innerWidth;
      h = r.height || window.innerHeight;
      ox = r.left;
      oy = r.top;
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (cv.width === cw && cv.height === ch) return false;
      cv.width = cw;
      cv.height = ch;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return true;
    };
    ajustar();

    const quantos = () => {
      const n = Math.round((w * h) / tema.densidade);
      return Math.max(18, Math.min(ehTv() ? Math.min(40, tema.max) : tema.max, n));
    };
    let parts: Particula[] = calmo ? [] : Array.from({ length: quantos() }, () => nova(prep, w, h, false));
    const fagulhas: Fagulha[] = [];
    let proximoFogo = performance.now() + entre(1200, 2600);

    // As peças: a lista é procurada a cada meio segundo; a posição, um pouco mais vezes.
    let elementos: Elemento[] = [];
    let listadoEm = -1e9;
    let medidoEm = -1e9;
    const criados = new Set<HTMLCanvasElement>();
    const listar = () => {
      const antes = new Map(elementos.map((e) => [e.el, e]));
      elementos = [];
      document.querySelectorAll<HTMLElement>('[data-neve]').forEach((el) => {
        let e = antes.get(el);
        if (!e) {
          const st = getComputedStyle(el);
          let cvm = el.querySelector<HTMLCanvasElement>(':scope > canvas.monte-epoca');
          if (!cvm) {
            cvm = document.createElement('canvas');
            cvm.className = 'monte-epoca';
            cvm.setAttribute('aria-hidden', 'true');
            el.appendChild(cvm);
            criados.add(cvm);
          }
          e = {
            el, chave: `${clima}:${el.dataset.neve || 'peca'}`, raio: parseFloat(st.borderTopLeftRadius) || 0,
            cv: cvm, ctx: cvm.getContext('2d'), bordaX: parseFloat(st.borderLeftWidth) || 0, bordaY: parseFloat(st.borderTopWidth) || 0,
            larg: 0, alt: 0, sujo: true, fora: false,
          };
        }
        e.fora = !!el.closest('.buscando, .busca-fechando');
        elementos.push(e);
      });
    };
    const medir = (): Peca[] => {
      const lista: Peca[] = [];
      for (const e of elementos) {
        if (!e.el.isConnected || e.fora) continue;
        const r = e.el.getBoundingClientRect();
        if (r.width < 24 || r.height < 4) continue;
        // O menu em pé, na lateral (celular deitado), não tem um alto onde a neve assente.
        if (r.height > r.width * 2) continue;
        const raio = Math.min(e.raio, r.height / 2);
        const monte = monteDe(e.chave, r.width, paleta.length);
        const alt = Math.ceil(ACIMA + raio + 2);
        if (Math.abs(e.larg - r.width) > 0.5 || e.alt !== alt) {
          // A peça mudou de tamanho: o canvas do montinho acompanha.
          e.larg = r.width;
          e.alt = alt;
          e.cv.width = Math.round(r.width * dprMonte);
          e.cv.height = Math.round(alt * dprMonte);
          Object.assign(e.cv.style, { left: `${-e.bordaX}px`, top: `${-(ACIMA + e.bordaY)}px`, width: `${r.width}px`, height: `${alt}px` });
          e.sujo = true;
        }
        lista.push({ el: e.el, monte, x: r.left - ox, topo: r.top - oy, w: r.width, alto: r.height, raio, elem: e });
      }
      return lista;
    };
    let pecas: Peca[] = [];
    let quadro = 0;
    let relogio = 0;
    let ultimo = performance.now();

    const pousar = (p: Peca, x: number, tinta: number) => {
      p.elem.sujo = true;
      const m = p.monte.h;
      const cor = p.monte.cor;
      const i = Math.max(0, Math.min(m.length - 1, Math.floor((x - p.x) / CELULA)));
      const teto = (j: number) => MONTE_MAX * (curva(p, j) > p.raio * 0.5 ? 0.35 : 1);
      // Cai num ponto e espalha um pouco para os lados (o montinho fica arredondado);
      // a célula que acabou de nascer fica com a cor do que caiu.
      const somar = (j: number, q: number) => {
        if (j < 0 || j >= m.length) return;
        const antes = Math.round(m[j]);
        m[j] = Math.min(teto(j), m[j] + q);
        for (let k = antes; k < Math.min(MONTE_MAX, Math.round(m[j])); k++) cor[j * MONTE_MAX + k] = tinta;
      };
      somar(i, 0.55);
      somar(i - 1, 0.22);
      somar(i + 1, 0.22);
      // Nada fica em pé: se uma coluna passou muito da vizinha, escorrega.
      for (const j of [i - 1, i, i + 1]) {
        if (j <= 0 || j >= m.length - 1) continue;
        for (const k of [j - 1, j + 1]) if (m[j] - m[k] > 1.2) { const d = (m[j] - m[k]) / 3; m[j] -= d; m[k] += d; }
      }
    };

    // Cada montinho no canvas da sua peça, só quando mudou (caiu algo, a peça mudou de tamanho).
    const desenharMontes = () => {
      if (!tema.acumula) return;
      for (const p of pecas) {
        const e = p.elem;
        if (!e.sujo || !e.ctx) continue;
        e.sujo = false;
        const c = e.ctx;
        c.setTransform(dprMonte, 0, 0, dprMonte, 0, 0);
        c.clearRect(0, 0, e.larg, e.alt);
        if (tema.neveMacia) neveFofa(c, p);
        else pedacinhos(c, p);
      }
    };

    /** Papel picado, pétalas ou corações amontoados: cada um virado para um lado, de baixo para cima. */
    const pedacinhos = (c: CanvasRenderingContext2D, p: Peca) => {
      const m = p.monte.h;
      for (let k = 0; k < MONTE_MAX; k++) {
        for (let i = k % 2; i < m.length; i += pedaco === 'papel' ? 1 : 2) {
          if (Math.round(m[i]) <= k) continue;
          // Sorteio fixo por posição: o montinho não treme de um quadro para o outro.
          const s = Math.abs(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
          const tinta = p.monte.cor[i * MONTE_MAX + k];
          const cor = paleta[tinta] ?? paleta[0];
          const x = i * CELULA + CELULA / 2 + (s - 0.5) * 2;
          if (x < 1 || x > p.w - 1) continue;
          c.save();
          c.translate(x, ACIMA + curva(p, i) - k * CELULA * 0.86 - 0.6);
          c.rotate((s - 0.5) * (pedaco === 'papel' ? 2.2 : 1.5));
          c.fillStyle = s > 0.62 ? sombras[tinta] ?? cor : cor;
          if (pedaco === 'papel') c.fillRect(-2, -1.4, 4, 2.6);
          else {
            c.beginPath();
            if (pedaco === 'petala') c.ellipse(0, 0, 4.2, 1.9, 0, 0, Math.PI * 2);
            else c.arc(0, 0, 2.5, 0, Math.PI * 2);
            c.fill();
            c.fillStyle = 'rgba(255, 255, 255, 0.3)';
            c.beginPath();
            c.ellipse(-0.6, -0.8, pedaco === 'petala' ? 2.2 : 1, 0.6, 0, 0, Math.PI * 2);
            c.fill();
          }
          c.restore();
        }
      }
    };

    /** O montinho do Natal: uma camada de neve lisa e fofa, com brilho em cima e sombra azulada embaixo. */
    const neveFofa = (c: CanvasRenderingContext2D, p: Peca) => {
      const m = p.monte.h;
      const n = m.length;
      const base = (i: number) => ACIMA + curva(p, Math.max(0, Math.min(n - 1, i))) + 1;
      const topo = (i: number) => base(i) - Math.min(MONTE_MAX, m[Math.max(0, Math.min(n - 1, i))]) * CELULA;
      const px = (i: number) => Math.min(p.w, i * CELULA + CELULA / 2);
      c.beginPath();
      c.moveTo(0, base(0));
      c.lineTo(0, topo(0));
      for (let i = 0; i < n - 1; i++) {
        const xm = (px(i) + px(i + 1)) / 2;
        c.quadraticCurveTo(px(i), topo(i), xm, (topo(i) + topo(i + 1)) / 2);
      }
      c.lineTo(p.w, topo(n - 1));
      c.lineTo(p.w, base(n - 1));
      for (let i = n - 1; i >= 0; i--) c.lineTo(px(i), base(i));
      c.closePath();
      const g = c.createLinearGradient(0, ACIMA - MONTE_MAX * CELULA, 0, ACIMA + 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.7, '#eef4fc');
      g.addColorStop(1, '#bccbe0');
      c.save();
      c.shadowColor = 'rgba(0, 0, 0, 0.28)';
      c.shadowBlur = 3;
      c.shadowOffsetY = 1;
      c.fillStyle = g;
      c.fill();
      c.restore();
      // O brilho da neve em cima.
      c.beginPath();
      c.moveTo(px(0), topo(0) + 0.6);
      for (let i = 0; i < n - 1; i++) {
        const xm = (px(i) + px(i + 1)) / 2;
        c.quadraticCurveTo(px(i), topo(i) + 0.6, xm, (topo(i) + topo(i + 1)) / 2 + 0.6);
      }
      c.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      c.lineWidth = 1;
      c.stroke();
    };

    /** A figura no lugar dela: gira, achata (folha, pétala) ou bate as asas (borboleta, morcego). */
    const desenharFigura = (f: Particula, x: number, t: number) => {
      if (!f.img) return;
      let y = f.y, ex = 1, ey = 1, rot = f.rot, alfa = f.alfa;
      if (f.voa) {
        ex = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.009 + f.fase * 4));
        y += Math.sin(f.fase * 1.7) * f.amp;
        rot = Math.max(-0.5, Math.min(0.5, f.vx * 0.012));
      } else if (f.vira) {
        ey = 0.35 + 0.65 * Math.abs(Math.cos(f.fase * 1.3));
      } else if (f.figura === 'brilho') {
        const pisca = Math.abs(Math.sin(t * 0.0016 + f.fase * 3));
        ex = ey = 0.55 + 0.45 * pisca;
        alfa *= 0.35 + 0.65 * pisca;
      } else if (f.sobe) rot = Math.sin(f.fase) * 0.12;
      else if (f.figura === 'coracao') rot = Math.sin(f.fase) * 0.35;
      ctx.globalAlpha = alfa;
      ctx.save();
      ctx.translate(x + f.larg / 2, y + f.alto / 2);
      if (rot) ctx.rotate(rot);
      if (ex !== 1 || ey !== 1) ctx.scale(ex, ey);
      ctx.drawImage(f.img, -f.larg / 2, -f.alto / 2, f.larg, f.alto);
      ctx.restore();
    };

    const desenhar = (f: Particula, t: number) => {
      const x = f.x + (f.voa ? 0 : Math.sin(f.fase) * f.amp);
      if (f.tipo === 'figura') return desenharFigura(f, x, t);
      if (f.tipo === 'confete') {
        // O papelzinho gira e vira no ar: a altura encolhe e cresce.
        const vira = Math.cos(f.fase * 2.2);
        ctx.globalAlpha = f.alfa * (vira > 0 ? 1 : 0.72);
        ctx.fillStyle = f.cor;
        ctx.save();
        ctx.translate(x + f.tam / 2, f.y + f.tam / 2);
        ctx.rotate(f.rot);
        ctx.fillRect(-f.tam / 2, (-f.tam * 0.7 * Math.abs(vira)) / 2, f.tam, Math.max(0.8, f.tam * 0.7 * Math.abs(vira)));
        ctx.restore();
        return;
      }
      if (!f.img) return;
      if (f.tipo === 'faisca') {
        const vida = f.total ? f.vida / f.total : 1;
        ctx.globalAlpha = Math.max(0, Math.min(1, vida * 1.6)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 0.012 + f.fase * 3)));
        ctx.drawImage(f.img, x, f.y, f.tam, f.tam);
        return;
      }
      if (f.cristal) {
        ctx.globalAlpha = f.alfa * (0.75 + 0.25 * Math.abs(Math.sin(t * 0.0014 + f.fase)));
        ctx.save();
        ctx.translate(x + f.tam / 2, f.y + f.tam / 2);
        ctx.rotate(f.rot);
        ctx.drawImage(f.img, -f.tam / 2, -f.tam / 2, f.tam, f.tam);
        ctx.restore();
        return;
      }
      ctx.globalAlpha = f.alfa;
      ctx.drawImage(f.img, x, f.y, f.tam, f.tam);
    };

    const fogos = (t: number, dt: number) => {
      if (!tema.fogos) return;
      if (t > proximoFogo) {
        proximoFogo = t + entre(2200, 4500);
        if (fagulhas.length < 120) estourar(fagulhas, w, h, tema.fogos);
      }
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      for (let n = fagulhas.length - 1; n >= 0; n--) {
        const g = fagulhas[n];
        g.vida -= dt;
        if (g.vida <= 0) { fagulhas.splice(n, 1); continue; }
        g.vy += 70 * dt;
        g.vx *= 1 - 1.4 * dt;
        g.vy *= 1 - 1.1 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        // Cada fagulha é um risco de luz na direção em que vai, com a ponta clara.
        ctx.globalAlpha = Math.min(1, (g.vida / g.total) * 1.4);
        ctx.strokeStyle = g.cor;
        ctx.beginPath();
        ctx.moveTo(g.x - g.vx * 0.11, g.y - g.vy * 0.11);
        ctx.lineTo(g.x, g.y);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(g.x - 0.8, g.y - 0.8, 1.6, 1.6);
      }
    };

    const passo = (t: number) => {
      quadro = 0;
      // Um relógio, e não um pedido a cada quadro da tela: acordar só para pular a vez custa quase o mesmo.
      relogio = window.setTimeout(() => { relogio = 0; quadro = requestAnimationFrame(passo); }, DESCANSO_MS);
      const dt = Math.min(0.08, Math.max(0, t - ultimo) / 1000);
      ultimo = t;
      if (t - listadoEm > 500) { listadoEm = t; medidoEm = -1e9; listar(); }
      if (t - medidoEm > MEDIR_MS) { medidoEm = t; pecas = medir(); }
      ctx.clearRect(0, 0, w, h);
      fogos(t, dt);
      for (let n = 0; n < parts.length; n++) {
        const f = parts[n];
        const yAntes = f.y + f.alto;
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        f.fase += f.giro * dt;
        f.rot += f.vrot * dt;
        const x = f.x + (f.voa ? 0 : Math.sin(f.fase) * f.amp) + f.larg / 2;
        let fim: boolean;
        if (f.sobe) {
          if (f.tipo === 'faisca') f.vida -= dt;
          fim = f.y + f.alto < -10 || x < -40 || x > w + 40 || (f.tipo === 'faisca' && f.vida <= 0);
        } else {
          const yAgora = f.y + f.alto;
          fim = f.y > h + 8 || x < -40 || x > w + 40;
          if (!fim && !f.voa) {
            for (const p of pecas) {
              if (x < p.x || x >= p.x + p.w) continue;
              const i = Math.floor((x - p.x) / CELULA);
              const sup = p.topo + curva(p, i) - (tema.acumula ? Math.min(MONTE_MAX, p.monte.h[i]) * CELULA : 0);
              if (yAntes <= sup && yAgora >= sup) {
                if (tema.acumula) pousar(p, x, f.tinta);
                fim = true;
                break;
              }
              // Por baixo da peça (ela andou por cima do que caía): some sem aparecer em cima dela.
              if (yAgora > sup && f.y < p.topo + p.alto) { fim = true; break; }
            }
          }
        }
        if (fim) { parts[n] = nova(prep, w, h, true); continue; }
        desenhar(parts[n], t);
      }
      ctx.globalAlpha = 1;
      desenharMontes();
    };

    // Menos movimento (pedido do sistema): nada caindo, só o montinho parado no alto das barras.
    const estatico = () => {
      listar();
      pecas = medir();
      ctx.clearRect(0, 0, w, h);
      desenharMontes();
    };

    let parado = pausadoAgora.current;
    const comecar = () => {
      if (quadro || relogio || estaRolando()) return; // rolando: volta quando a rolagem acabar
      ultimo = performance.now();
      medidoEm = -1e9; // o que estava medido pode ter saído do lugar
      if (calmo || parado) { quadro = requestAnimationFrame(() => { quadro = 0; estatico(); }); return; }
      quadro = requestAnimationFrame(passo);
    };
    const parar = () => {
      cancelAnimationFrame(quadro);
      window.clearTimeout(relogio);
      quadro = relogio = 0;
    };
    const aoMudarVisibilidade = () => (document.hidden ? parar() : comecar());
    const aoRedimensionar = () => {
      medidoEm = -1e9;
      if (!ajustar()) return; // a barra do navegador sumiu ou voltou: nada a refazer
      for (const e of elementos) e.larg = 0; // o dpr pode ter mudado: refaz os montinhos
      const alvo = quantos();
      if (!calmo && parts.length !== alvo) {
        parts = parts.slice(0, alvo);
        while (parts.length < alvo) parts.push(nova(prep, w, h, false));
      }
      listadoEm = -1e9;
      if (calmo || parado) comecar();
    };
    const soltarRolagem = aoMudarRolagem((rolando) => { if (rolando) parar(); else if (!document.hidden) comecar(); });
    aoPausar.current = (p) => {
      if (p === parado) return;
      parado = p;
      parar();
      comecar();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(aoRedimensionar) : null;
    ro?.observe(cv);

    comecar();
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    window.addEventListener('resize', aoRedimensionar);
    return () => {
      soltarRolagem();
      parar();
      aoPausar.current = null;
      ro?.disconnect();
      criados.forEach((c) => c.remove());
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      window.removeEventListener('resize', aoRedimensionar);
    };
  }, [clima]);

  return <canvas ref={tela} className={`ambiente-epoca clima-${clima}`} aria-hidden="true" />;
}

/* ───────────── varal e enfeite ───────────── */

/**
 * Rolando a página, o enfeite segura o movimento onde está (a classe `segura`)
 * e segue quando ela para. As luzinhas são três animações por lâmpada, e um
 * gorro ou uma bandeirinha é desenhado de novo a cada quadro: juntos, tomavam o
 * tempo que a rolagem precisa.
 */
function useSeguraRolando<T extends Element>() {
  const peca = useRef<T>(null);
  useEffect(() => aoMudarRolagem((rolando) => peca.current?.classList.toggle('segura', rolando)), []);
  return peca;
}

/**
 * O varal pendurado embaixo da navegação: luzinhas que piscam, bandeirinhas
 * que balançam, ovos, penas, abóboras acesas..., conforme a data.
 */
export function Luzinhas({ clima, quantas = 18, className = '' }: { clima: Clima; quantas?: number; className?: string }) {
  const { tipo, cores, fio } = TEMAS[clima].varal;
  // As luzes pendem mais (o fio cai entre os ganchos); o resto fica esticado.
  const luzes = tipo === 'luzes';
  const queda = luzes ? 13 : 9;
  const arcos = Array.from({ length: quantas }, (_, i) => `M${i * 20} 1 Q${i * 20 + 10} ${queda} ${i * 20 + 20} 1`).join(' ');
  const fila = useSeguraRolando<HTMLSpanElement>();
  return (
    <span ref={fila} className={`luzinhas varal-${tipo} ${luzes ? '' : 'varal-pecas '}${className}`.trim()} aria-hidden="true" style={{ '--quantas': quantas, '--fio': fio } as CSSProperties}>
      <svg className="varal-fio" viewBox={`0 0 ${quantas * 20} ${queda + 1}`} preserveAspectRatio="none">
        <path d={arcos} />
        {/* O fio de luzinha é trançado: um segundo fio, mais fino, por cima. */}
        {luzes && <path className="fio-2" d={arcos} />}
      </svg>
      {Array.from({ length: quantas }, (_, i) => {
        const cor = cores[i % cores.length];
        return (
          <i key={i} style={{ '--n': i, '--cor': cor } as CSSProperties}>
            {tipo !== 'luzes' && <svg viewBox="0 0 20 24">{PECAS_VARAL[tipo](cor, i)}</svg>}
          </i>
        );
      })}
    </span>
  );
}

/** O enfeite da data em cima da marca: gorro, chapéu de festa, coroa, plumas, orelhas, coração... */
export function EnfeiteDaMarca({ clima, className = '' }: { clima: Clima; className?: string }) {
  const peca = useSeguraRolando<SVGSVGElement>();
  // Cada enfeite com os seus degradês: há dois na página (barra do topo e topo do celular).
  const id = useId().replace(/:/g, '');
  if (clima === 'natal') return <GorroNatal ref={peca} className={className} />;
  const e = ENFEITES[clima];
  return (
    <svg ref={peca} className={`enfeite-epoca enfeite-${clima}${e.classe ? ` ${e.classe}` : ''} ${className}`.trim()} viewBox={e.caixa}
      style={{ '--largura': `${e.largura}px` } as CSSProperties} aria-hidden="true">
      {e.desenho(id)}
    </svg>
  );
}

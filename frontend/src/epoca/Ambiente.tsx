/**
 * O clima da data comemorativa por cima do app, tudo em pixel (o tema de cada
 * data está em temas.ts): neve no Natal, confete no Carnaval, pétalas na
 * Páscoa, corações no Dia dos Namorados, faíscas e fogos na Festa Junina,
 * balões no Dia das Crianças, folhas no Halloween...
 *
 * O que cai e toca o alto das peças marcadas com data-neve (a barra do topo,
 * a barra do celular, o chão do rodapé) fica ali, formando um montinho com as
 * cores do que caiu. O que cai vai num canvas por cima de tudo, sem capturar
 * toque nem clique; o montinho vai num canvas pequeno DENTRO de cada peça, logo
 * acima da borda: anda junto com ela na rolagem do celular (a barra do Safari
 * encolhendo não o separa da barra) e some com ela (busca aberta).
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ehTv } from './aparelho';
import { TEMAS, type Clima, type Desenho, type EspecParticula, type Tema } from './temas';
import '../styles/epoca.css';

/** Lado do "pixel" do que se acumula, em px da tela. */
const CELULA = 3;
/** Altura máxima do montinho, em células. */
const MONTE_MAX = 3;
/** Quanto o canvas do montinho sobe acima da borda da peça, em px. */
const ACIMA = MONTE_MAX * CELULA + 3;

/* Flocos grandes (cristais) de pixel: um asterisco de 7×7 e um floco de 9×9. */
const CRISTAIS = [
  ['...X...', '.X.X.X.', '..XXX..', 'XXX.XXX', '..XXX..', '.X.X.X.', '...X...'],
  ['....X....', '.X..X..X.', '..X.X.X..', '...XXX...', 'XXXX.XXXX', '...XXX...', '..X.X.X..', '.X..X..X.', '....X....'],
].map((arte): Desenho => ({ arte, cores: { X: '#ffffff' } }));

/* ───────────── desenhos ───────────── */

/** Um desenho de pixel em SVG (enfeite da marca, cena do rodapé). */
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

/** Os desenhos que caem viram imagens prontas uma vez só (por tamanho de pixel). */
const sprites = new WeakMap<Desenho, Map<number, HTMLCanvasElement>>();
function sprite(d: Desenho, celula: number): HTMLCanvasElement {
  let porTam = sprites.get(d);
  if (!porTam) { porTam = new Map(); sprites.set(d, porTam); }
  const pronto = porTam.get(celula);
  if (pronto) return pronto;
  const cv = document.createElement('canvas');
  cv.width = d.arte[0].length * celula;
  cv.height = d.arte.length * celula;
  const ctx = cv.getContext('2d');
  if (ctx) {
    d.arte.forEach((linha, y) => {
      for (let x = 0; x < linha.length; x++) {
        const c = d.cores[linha[x]];
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(x * celula, y * celula, celula, celula);
      }
    });
  }
  porTam.set(celula, cv);
  return cv;
}

/** A cor principal de um desenho (a que vai para o montinho quando ele pousa). */
const corDe = (d: Desenho) => d.cores.X ?? Object.values(d.cores)[0] ?? '#ffffff';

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
  /** Lado (neve, confete, faísca) ou largura e altura do desenho. */
  tam: number; larg: number; alto: number;
  brilho: boolean; alfa: number; cor: string;
  /** Índice da cor na paleta do montinho. */
  tinta: number;
  img: HTMLCanvasElement | null;
  vira: boolean; sobe: boolean;
  /** Floco grande (cristal): brilha devagar enquanto cai. */
  cristal: boolean;
  /** Faísca: segundos de vida que restam e o total. */
  vida: number; total: number;
}

interface Preparo { tema: Tema; paleta: string[]; indice: Map<string, number>; pesoTotal: number }

function preparar(tema: Tema): Preparo {
  const paleta: string[] = [];
  const indice = new Map<string, number>();
  const guardar = (c: string) => { if (!indice.has(c)) { indice.set(c, paleta.length); paleta.push(c); } };
  for (const e of tema.particulas) {
    if (e.sobe) continue; // o que sobe nunca pousa
    if (e.tipo === 'neve') guardar('#ffffff');
    e.cores?.forEach(guardar);
    e.desenhos?.forEach((d) => guardar(corDe(d)));
  }
  if (!paleta.length) guardar('#ffffff');
  return { tema, paleta, indice, pesoTotal: tema.particulas.reduce((s, e) => s + e.peso, 0) };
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
    tam: 2, larg: 2, alto: 2, brilho: false, alfa: 1, cor: '#ffffff', tinta: 0, img: null, vira: !!e.vira, sobe, vida: 0, total: 0, cristal: false,
  };
  if (e.tipo === 'neve') {
    const sorte = Math.random();
    base.tinta = p.indice.get('#ffffff') ?? 0;
    if (sorte < 0.13) {
      // Cristal: o floco grande, de 14 ou 18 px, cai mais devagar e balança largo.
      base.cristal = true;
      base.img = sprite(CRISTAIS[Math.random() < 0.6 ? 0 : 1], 2);
      base.larg = base.img.width;
      base.alto = base.img.height;
      base.vy = 15 + Math.random() * 12;
      base.amp = 14 + Math.random() * 16;
      base.giro = 0.35 + Math.random() * 0.45;
      base.alfa = 0.7 + Math.random() * 0.25;
    } else {
      base.brilho = sorte < 0.33;
      base.tam = base.brilho ? (Math.random() < 0.5 ? 2 : 3) : Math.random() < 0.35 ? 3 : Math.random() < 0.6 ? 4 : 2;
      base.vy = 20 + Math.random() * 22 * (base.tam >= 3 ? 1 : 0.75);
      base.alfa = base.brilho ? 0.92 : 0.5 + Math.random() * 0.45;
    }
  } else if (e.tipo === 'confete') {
    const cores = e.cores ?? ['#ffffff'];
    base.tam = 3 + Math.round(Math.random() * 2);
    base.vy = 42 + Math.random() * 22;
    base.alfa = 0.95;
    base.cor = cores[Math.floor(Math.random() * cores.length)];
    base.tinta = p.indice.get(base.cor) ?? 0;
  } else if (e.tipo === 'desenho') {
    const ds = e.desenhos ?? [];
    const d = ds[Math.floor(Math.random() * ds.length)];
    const cel = e.celula ?? 2;
    base.img = d ? sprite(d, cel) : null;
    base.larg = base.img?.width ?? 4;
    base.alto = base.img?.height ?? 4;
    const [v0, v1] = e.vel ?? [18, 32];
    base.vy = entre(v0, v1);
    base.alfa = sobe ? 0.92 : 0.85 + Math.random() * 0.15;
    if (sobe) { base.amp = 3 + Math.random() * 5; base.giro = 0.35 + Math.random() * 0.4; }
    else if (base.vira) { base.amp = 12 + Math.random() * 18; }
    base.tinta = d ? p.indice.get(corDe(d)) ?? 0 : 0;
  } else {
    // Faísca da fogueira: sobe tremendo e se apaga no caminho.
    const cores = e.cores ?? ['#ffb020'];
    const [v0, v1] = e.vel ?? [22, 44];
    base.tam = Math.random() < 0.7 ? 2 : 3;
    base.vy = entre(v0, v1);
    base.amp = 4 + Math.random() * 10;
    base.giro = 1.2 + Math.random() * 1.6;
    base.cor = cores[Math.floor(Math.random() * cores.length)];
    base.total = base.vida = entre(3, 7);
  }
  if (e.tipo !== 'desenho' && !base.cristal) base.larg = base.alto = base.tam;
  if (sobe) {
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
    const { tema, paleta } = prep;
    const calmo = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, ox = 0, oy = 0;
    const ajustar = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      // O tamanho de verdade do canvas (no celular a barra do navegador muda a altura).
      const r = cv.getBoundingClientRect();
      w = r.width || window.innerWidth;
      h = r.height || window.innerHeight;
      ox = r.left;
      oy = r.top;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
    };
    ajustar();

    const quantos = () => {
      const n = Math.round((w * h) / tema.densidade);
      return Math.max(18, Math.min(ehTv() ? Math.min(40, tema.max) : tema.max, n));
    };
    let parts: Particula[] = calmo ? [] : Array.from({ length: quantos() }, () => nova(prep, w, h, false));
    const fagulhas: Fagulha[] = [];
    let proximoFogo = performance.now() + entre(1200, 2600);

    // As peças: a lista é procurada de vez em quando; a posição, a cada quadro.
    let elementos: Elemento[] = [];
    let listadoEm = -1e9;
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
        const raio = Math.min(e.raio, r.height / 2);
        const monte = monteDe(e.chave, r.width, paleta.length);
        const alt = Math.ceil(ACIMA + raio + 2);
        if (Math.abs(e.larg - r.width) > 0.5 || e.alt !== alt) {
          // A peça mudou de tamanho: o canvas do montinho acompanha.
          e.larg = r.width;
          e.alt = alt;
          e.cv.width = Math.round(r.width * dpr);
          e.cv.height = Math.round(alt * dpr);
          Object.assign(e.cv.style, { left: `${-e.bordaX}px`, top: `${-(ACIMA + e.bordaY)}px`, width: `${r.width}px`, height: `${alt}px` });
          e.sujo = true;
        }
        lista.push({ el: e.el, monte, x: r.left - ox, topo: r.top - oy, w: r.width, alto: r.height, raio, elem: e });
      }
      return lista;
    };
    let pecas: Peca[] = [];
    let quadro = 0;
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
      const neve = clima === 'natal';
      for (const p of pecas) {
        const e = p.elem;
        if (!e.sujo || !e.ctx) continue;
        e.sujo = false;
        const c = e.ctx;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.imageSmoothingEnabled = false;
        c.clearRect(0, 0, e.larg, e.alt);
        const m = p.monte.h;
        for (let i = 0; i < m.length; i++) {
          const celulas = Math.min(MONTE_MAX, Math.round(m[i]));
          if (!celulas) continue;
          const x = i * CELULA;
          const base = ACIMA + Math.round(curva(p, i)) + 1;
          const largura = Math.min(CELULA, Math.ceil(p.w - x));
          if (largura <= 0) continue;
          for (let k = 0; k < celulas; k++) {
            c.fillStyle = paleta[p.monte.cor[i * MONTE_MAX + k]] ?? paleta[0];
            c.fillRect(x, base - (k + 1) * CELULA, largura, k === celulas - 1 ? CELULA - 1 : CELULA);
          }
          if (neve) {
            c.fillStyle = 'rgba(196, 214, 236, 0.95)';
            c.fillRect(x, base - 2, largura, 2);
          }
        }
      }
    };

    const desenhar = (f: Particula, t: number) => {
      const x = Math.round(f.x + Math.sin(f.fase) * f.amp);
      const y = Math.round(f.y);
      if (f.tipo === 'confete') {
        // O papelzinho vira no ar: a altura encolhe e cresce.
        const alto = Math.max(1, Math.round(f.tam * Math.abs(Math.cos(f.fase * 2.2))));
        ctx.globalAlpha = f.alfa;
        ctx.fillStyle = f.cor;
        ctx.fillRect(x, y, f.tam, alto);
        return;
      }
      if (f.cristal && f.img) {
        ctx.globalAlpha = f.alfa * (0.7 + 0.3 * Math.abs(Math.sin(t * 0.0016 + f.fase)));
        ctx.drawImage(f.img, x, y);
        return;
      }
      if (f.tipo === 'desenho') {
        if (!f.img) return;
        ctx.globalAlpha = f.alfa;
        if (f.vira) {
          // Folha e pétala giram: o desenho achata e volta.
          const esc = Math.max(0.25, Math.abs(Math.cos(f.fase * 1.6)));
          const alto = Math.max(2, Math.round(f.alto * esc));
          ctx.drawImage(f.img, x, y + Math.round((f.alto - alto) / 2), f.larg, alto);
        } else {
          ctx.drawImage(f.img, x, y);
        }
        return;
      }
      if (f.tipo === 'faisca') {
        const vida = f.total ? f.vida / f.total : 1;
        ctx.globalAlpha = Math.max(0, Math.min(1, vida * 1.6)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 0.012 + f.fase * 3)));
        ctx.fillStyle = f.cor;
        ctx.fillRect(x, y, f.tam, f.tam);
        return;
      }
      ctx.fillStyle = '#ffffff';
      if (f.brilho) {
        ctx.globalAlpha = f.alfa * (0.55 + 0.45 * Math.abs(Math.sin(t * 0.002 + f.fase)));
        const s = f.tam;
        ctx.fillRect(x, y - s, s, s * 3);
        ctx.fillRect(x - s, y, s * 3, s);
      } else {
        ctx.globalAlpha = f.alfa;
        ctx.fillRect(x, y, f.tam, f.tam);
      }
    };

    const fogos = (t: number, dt: number) => {
      if (!tema.fogos) return;
      if (t > proximoFogo) {
        proximoFogo = t + entre(2200, 4500);
        if (fagulhas.length < 120) estourar(fagulhas, w, h, tema.fogos);
      }
      for (let n = fagulhas.length - 1; n >= 0; n--) {
        const g = fagulhas[n];
        g.vida -= dt;
        if (g.vida <= 0) { fagulhas.splice(n, 1); continue; }
        g.vy += 70 * dt;
        g.vx *= 1 - 1.4 * dt;
        g.vy *= 1 - 1.1 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        ctx.globalAlpha = Math.min(1, (g.vida / g.total) * 1.4);
        ctx.fillStyle = g.cor;
        ctx.fillRect(Math.round(g.x), Math.round(g.y), 2, 2);
      }
    };

    const passo = (t: number) => {
      quadro = requestAnimationFrame(passo);
      const dt = Math.min(0.05, (t - ultimo) / 1000);
      ultimo = t;
      if (t - listadoEm > 500) { listadoEm = t; listar(); }
      pecas = medir();
      ctx.clearRect(0, 0, w, h);
      fogos(t, dt);
      for (let n = 0; n < parts.length; n++) {
        const f = parts[n];
        const yAntes = f.y + f.alto;
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        f.fase += f.giro * dt;
        const x = f.x + Math.sin(f.fase) * f.amp + f.larg / 2;
        let fim: boolean;
        if (f.sobe) {
          if (f.tipo === 'faisca') f.vida -= dt;
          fim = f.y + f.alto < -10 || x < -40 || x > w + 40 || (f.tipo === 'faisca' && f.vida <= 0);
        } else {
          const yAgora = f.y + f.alto;
          fim = f.y > h + 8 || x < -40 || x > w + 40;
          if (!fim) {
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
      if (quadro) return;
      ultimo = performance.now();
      if (calmo || parado) { quadro = requestAnimationFrame(() => { quadro = 0; estatico(); }); return; }
      quadro = requestAnimationFrame(passo);
    };
    const parar = () => { cancelAnimationFrame(quadro); quadro = 0; };
    const aoMudarVisibilidade = () => (document.hidden ? parar() : comecar());
    const aoRedimensionar = () => {
      ajustar();
      for (const e of elementos) e.larg = 0; // o dpr pode ter mudado: refaz os montinhos
      const alvo = quantos();
      if (!calmo && parts.length !== alvo) {
        parts = parts.slice(0, alvo);
        while (parts.length < alvo) parts.push(nova(prep, w, h, false));
      }
      listadoEm = -1e9;
      if (calmo || parado) comecar();
    };
    const aoRolar = () => { if (calmo || parado) comecar(); };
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
    window.addEventListener('scroll', aoRolar, { passive: true });
    return () => {
      parar();
      aoPausar.current = null;
      ro?.disconnect();
      criados.forEach((c) => c.remove());
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
      window.removeEventListener('resize', aoRedimensionar);
      window.removeEventListener('scroll', aoRolar);
    };
  }, [clima]);

  return <canvas ref={tela} className={`ambiente-epoca clima-${clima}`} aria-hidden="true" />;
}

/* ───────────── varal e enfeite ───────────── */

/** Um coração de pixel (5×5) para o recorte das lâmpadas do varal de corações. */
const RECORTE_CORACAO = 'polygon(20% 0, 40% 0, 40% 20%, 60% 20%, 60% 0, 80% 0, 80% 20%, 100% 20%, 100% 60%, 80% 60%, 80% 80%, 60% 80%, 60% 100%, 40% 100%, 40% 80%, 20% 80%, 20% 60%, 0 60%, 0 20%, 20% 20%)';

/**
 * O varal pendurado embaixo da navegação: luzinhas que piscam, bandeirinhas
 * que balançam ou corações, conforme a data.
 */
export function Luzinhas({ clima, quantas = 18, className = '' }: { clima: Clima; quantas?: number; className?: string }) {
  const { tipo, cores, fio } = TEMAS[clima].varal;
  const arcos = Array.from({ length: quantas }, (_, i) => `M${i * 20} 1 Q${i * 20 + 10} 9 ${i * 20 + 20} 1`).join(' ');
  return (
    <span className={`luzinhas varal-${tipo} ${className}`.trim()} aria-hidden="true" style={{ '--quantas': quantas, '--fio': fio } as CSSProperties}>
      <svg viewBox={`0 0 ${quantas * 20} 10`} preserveAspectRatio="none"><path d={arcos} /></svg>
      {Array.from({ length: quantas }, (_, i) => (
        <i key={i} style={{ '--n': i, '--cor': cores[i % cores.length], ...(tipo === 'coracoes' ? { clipPath: RECORTE_CORACAO } : {}) } as CSSProperties} />
      ))}
    </span>
  );
}

/** O enfeite da data em cima da marca: gorro, chapéu de festa, cocar, orelhas, coração... */
export function EnfeiteDaMarca({ clima, className = '' }: { clima: Clima; className?: string }) {
  const e = TEMAS[clima].enfeite;
  return (
    <DesenhoPixel d={e} className={`enfeite-epoca enfeite-${clima}${e.classe ? ` ${e.classe}` : ''} ${className}`.trim()}
      style={{ '--largura': `${e.largura}px` } as CSSProperties} />
  );
}

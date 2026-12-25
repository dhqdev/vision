/**
 * O que cai (ou sobe) nas datas comemorativas, desenhado em curvas com luz e
 * sombra: pétalas, corações, folhas, balões, morcegos... Cada desenho fica
 * pronto uma vez só numa imagem, já na densidade da tela; o canvas só copia.
 *
 * Todos são feitos num quadro de 24 × 24 com o centro em (0, 0).
 */
export type Figura =
  | 'petala' | 'coracao' | 'folha' | 'folha-seca' | 'estrela' | 'brilho' | 'balao' | 'pena' | 'borboleta' | 'ipe'
  | 'flor' | 'morcego' | 'serpentina' | 'engrenagem' | 'sorriso' | 'letras' | 'bandeirinha' | 'caju';

/** Mistura a cor com branco (n > 0) ou preto (n < 0). */
export function tom(cor: string, n: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(cor);
  if (!m) return cor;
  const v = parseInt(m[1], 16);
  const alvo = n > 0 ? 255 : 0;
  const q = Math.abs(n);
  const c = [v >> 16, (v >> 8) & 255, v & 255].map((x) => Math.round(x + (alvo - x) * q));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

type C = CanvasRenderingContext2D;
const luz = (c: C, cor: string, de: [number, number], ate: [number, number]) => {
  const g = c.createLinearGradient(...de, ...ate);
  g.addColorStop(0, tom(cor, 0.42));
  g.addColorStop(0.5, cor);
  g.addColorStop(1, tom(cor, -0.3));
  return g;
};
/**
 * Um caminho de SVG no canvas (letras maiúsculas; o arco, só de círculo). O
 * Path2D faria isto, mas a TV da LG de 2014 não tem.
 */
function tracar(c: C, d: string) {
  let x = 0, y = 0, cx = 0, cy = 0;
  c.beginPath();
  d.replace(/([A-Z])([^A-Z]*)/g, (_, letra: string, resto: string) => {
    const v = (resto.match(/-?(\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (letra === 'Z') c.closePath();
    for (let i = 0; i < v.length;) {
      const de = [x, y];
      if (letra === 'A') {
        const [r, , , maior, horario] = v.slice(i, i + 5);
        x = v[i + 5]; y = v[i + 6]; i += 7;
        const dx = (x - de[0]) / 2, dy = (y - de[1]) / 2, corda = Math.sqrt(dx * dx + dy * dy);
        const k = Math.sqrt(Math.max(0, r * r - corda * corda)) / corda * (maior === horario ? -1 : 1);
        const mx = de[0] + dx - dy * k, my = de[1] + dy + dx * k;
        c.arc(mx, my, r, Math.atan2(de[1] - my, de[0] - mx), Math.atan2(y - my, x - mx), !horario);
      } else if (letra === 'C' || letra === 'S') {
        // O S segue a curva de antes: o primeiro ponto dele é o espelho do último dela.
        const [px, py] = letra === 'S' ? [2 * x - cx, 2 * y - cy] : [v[i++], v[i++]];
        cx = v[i++]; cy = v[i++]; x = v[i++]; y = v[i++];
        c.bezierCurveTo(px, py, cx, cy, x, y);
        continue;
      } else {
        if (letra !== 'V') x = v[i++];
        if (letra !== 'H') y = v[i++];
        if (letra === 'M') c.moveTo(x, y); else c.lineTo(x, y);
      }
      cx = x; cy = y;
    }
    return '';
  });
}
const encher = (c: C, d: string, estilo: string | CanvasGradient, regra: CanvasFillRule = 'nonzero') => { c.fillStyle = estilo; tracar(c, d); c.fill(regra); };
const riscar = (c: C, d: string, cor: string, larg: number) => { c.strokeStyle = cor; c.lineWidth = larg; c.lineCap = 'round'; c.lineJoin = 'round'; tracar(c, d); c.stroke(); };
const bola = (c: C, x: number, y: number, r: number, estilo: string | CanvasGradient) => { c.fillStyle = estilo; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); };

const LETRAS = ['A', 'B', 'C', '1', '2', '3', '+', '=', '?', 'x'];

/** Pontos de uma estrela de n pontas. */
function pontas(n: number, fora: number, dentro: number): string {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (i * Math.PI) / n - Math.PI / 2;
    const r = i % 2 ? dentro : fora;
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  }
  return d + 'Z';
}

const DESENHOS: Record<Figura, (c: C, cor: string, n: number) => void> = {
  petala(c, cor) {
    encher(c, 'M0-10C6-8 8 1 1 10C-7 5-8-5 0-10Z', luz(c, cor, [-5, -8], [5, 9]));
    riscar(c, 'M0-7C1.4-1 1.2 4 .8 8', tom(cor, -0.22), 0.7);
    riscar(c, 'M-3.4-4C-4.6 0-3.6 3.4-1.6 6', 'rgba(255,255,255,.55)', 1);
  },
  coracao(c, cor) {
    encher(c, 'M0 10C-15 0-10.5-11-4.6-9.6C-2.2-9-.6-7.4 0-5.6C.6-7.4 2.2-9 4.6-9.6C10.5-11 15 0 0 10Z', luz(c, cor, [-6, -9], [5, 9]));
    riscar(c, 'M-7.4-2.6C-7.8-5.2-6.4-7-4.6-7.2', 'rgba(255,255,255,.7)', 1.7);
  },
  folha(c, cor) {
    encher(c, 'M-10 9C-11-3-2-11 10-10C11 2 3 10-7 7Z', luz(c, cor, [-8, -8], [8, 9]));
    riscar(c, 'M-10 10C-4 4 2-2 8-8M-5 5.4L-5.6-.4M-1 1.8L-.6-5M-4 4.6L2.6 5M.4.6L6 0', tom(cor, -0.32), 0.8);
  },
  'folha-seca'(c, cor) {
    encher(c, 'M0-11L2.2-5.4L6.4-8L5.6-2.6L11-2L7.2 2L8.6 6L3 5L.6 7.4L-3 5L-8.6 6L-7.2 2L-11-2L-5.6-2.6L-6.4-8L-2.2-5.4Z', luz(c, cor, [-6, -10], [6, 8]));
    riscar(c, 'M0 11L0-7M0 4L6-.6M0 4L-6-.6M0-.6L3.6-4.4M0-.6L-3.6-4.4', tom(cor, -0.35), 0.8);
  },
  estrela(c, cor) {
    c.lineJoin = 'round';
    encher(c, pontas(5, 10.5, 4.7), luz(c, cor, [-5, -9], [5, 9]));
    riscar(c, pontas(5, 10.5, 4.7), cor, 1.4);
    encher(c, 'M0-10.5L0 0L-9.9-3.2L-2.8-3.8Z', 'rgba(255,255,255,.35)');
  },
  brilho(c, cor) {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 11);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, cor);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    encher(c, 'M0-12C.9-2.2 2.2-.9 12 0C2.2.9.9 2.2 0 12C-.9 2.2-2.2.9-12 0C-2.2-.9-.9-2.2 0-12Z', g);
    bola(c, 0, 0, 1.8, '#ffffff');
  },
  balao(c, cor) {
    // Mais alto que largo: o quadro do balão é 24 × 44 (ver PROPORCAO).
    riscar(c, 'M0 1C2.4 6-2.4 10 0 14.6C1.6 18-1 20 .4 21.6', 'rgba(226,232,240,.75)', 0.8);
    const g = c.createRadialGradient(-3.4, -14, 1, 0, -10, 13);
    g.addColorStop(0, tom(cor, 0.62));
    g.addColorStop(0.4, cor);
    g.addColorStop(1, tom(cor, -0.38));
    encher(c, 'M0 .6C-6.4-2.4-9.4-7.6-9.4-12C-9.4-18-5.2-21.6 0-21.6S9.4-18 9.4-12C9.4-7.6 6.4-2.4 0 .6Z', g);
    encher(c, 'M-1.9 2.4L0-.2L1.9 2.4Z', tom(cor, -0.25));
    riscar(c, 'M-6-12.6C-6-15.6-4.6-17.8-2.6-18.8', 'rgba(255,255,255,.75)', 1.6);
  },
  pena(c, cor) {
    encher(c, 'M-10 10C-9 1-3-9 9-11C10-6 8.4-2 5.4.6L6.4 1.6C3 5.4-2 7.4-6 7.6Z', luz(c, cor, [6, -10], [-6, 9]));
    encher(c, 'M9-11C10-6 8.4-2 5.4.6C6.6-3 7.6-6.6 9-11Z', 'rgba(255,255,255,.4)');
    riscar(c, 'M-11 11.4C-5 5 2-3 8-10', 'rgba(255,255,255,.75)', 0.8);
    riscar(c, 'M-4.4 4.4L-4.8.4M-.8.6L-1-3.8M2.6-3.2L2.6-7M-3.4 3.6L1.4 4.6M.6-.8L5-.6', tom(cor, -0.28), 0.6);
  },
  borboleta(c, cor) {
    for (const l of [-1, 1]) {
      c.save();
      c.scale(l, 1);
      encher(c, 'M.8-2C3-9 9.6-11 11-7.4C12-4 7.6.4.8.6Z', luz(c, cor, [2, -9], [9, 2]));
      encher(c, 'M.8.4C6 .6 9.4 3.4 8 7C6.4 10.4 2 7.4.8 2.4Z', luz(c, tom2(cor), [2, 0], [7, 9]));
      riscar(c, 'M.8-2C3-9 9.6-11 11-7.4C12-4 7.6.4.8.6C6 .6 9.4 3.4 8 7C6.4 10.4 2 7.4.8 2.4', tom(cor, -0.55), 0.8);
      bola(c, 7.8, -6.4, 1.3, 'rgba(255,255,255,.8)');
      bola(c, 5.4, 5.4, 1, 'rgba(255,255,255,.65)');
      riscar(c, 'M.3-4C.8-6.6 2-8.4 3.2-9', '#2b2233', 0.6);
      c.restore();
    }
    encher(c, 'M0-5C1-5 1.2-2 1 2C.8 5.4.4 7 0 7S-.8 5.4-1 2C-1.2-2-1-5 0-5Z', '#2b2233');
  },
  ipe(c, cor) {
    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * Math.PI * 2) / 5);
      encher(c, 'M0-1C-5.4-3.6-6-9.6-2.6-11C-1.4-11.4-.6-10.8 0-10C.6-10.8 1.4-11.4 2.6-11C6-9.6 5.4-3.6 0-1Z', luz(c, cor, [-3, -11], [3, 1]));
      riscar(c, 'M0-9L0-3', tom(cor, -0.18), 0.6);
      c.restore();
    }
    bola(c, 0, 0, 2.8, tom(cor, -0.34));
    bola(c, 0, 0, 1.4, tom(cor, 0.4));
  },
  flor(c, cor) {
    for (let i = 0; i < 6; i++) {
      c.save();
      c.rotate((i * Math.PI) / 3);
      encher(c, 'M0-1.6C-4.4-3.4-4.2-10.6 0-11C4.2-10.6 4.4-3.4 0-1.6Z', luz(c, cor, [-2, -11], [2, 0]));
      c.restore();
    }
    bola(c, 0, 0, 3.4, '#f0b429');
    bola(c, -0.7, -0.8, 1.8, '#ffe08a');
  },
  morcego(c, cor) {
    encher(c, 'M0-3L-1.6-6L-2.6-2.4C-5-6.4-9-6.4-12-4C-9.4-3-8.8-.6-9 2.4C-7.6.8-5.8 1-4.8 3C-4 1.6-2.4 1.8-1.8 3.4L0 6.4L1.8 3.4C2.4 1.8 4 1.6 4.8 3C5.8 1 7.6.8 9 2.4C8.8-.6 9.4-3 12-4C9-6.4 5-6.4 2.6-2.4L1.6-6Z', luz(c, cor, [0, -6], [0, 6]));
    bola(c, -1, -1.4, 0.6, '#fde047');
    bola(c, 1, -1.4, 0.6, '#fde047');
  },
  serpentina(c, cor) {
    const d = 'M-9-9C-1-11 1-5-4-4.6S-7 2 1 0S6 6.4 1 7.4S6 12 10 8.6';
    riscar(c, d, tom(cor, -0.32), 3.4);
    c.translate(-0.5, -0.7);
    riscar(c, d, cor, 2.4);
    riscar(c, d, 'rgba(255,255,255,.28)', 0.7);
  },
  engrenagem(c, cor) {
    let d = '';
    for (let i = 0; i < 9; i++) {
      const a = (i * Math.PI * 2) / 9;
      const p = (r: number, k: number) => `${(Math.cos(a + k) * r).toFixed(2)} ${(Math.sin(a + k) * r).toFixed(2)}`;
      d += `${i ? 'L' : 'M'}${p(8, -0.24)}L${p(11, -0.15)}L${p(11, 0.15)}L${p(8, 0.24)}`;
    }
    encher(c, d + 'ZM3.8 0A3.8 3.8 0 1 0-3.8 0A3.8 3.8 0 1 0 3.8 0Z', luz(c, cor, [-8, -9], [8, 9]), 'evenodd');
    c.beginPath(); c.arc(0, 0, 5.8, 0, Math.PI * 2); c.strokeStyle = tom(cor, 0.4); c.lineWidth = 0.8; c.stroke();
  },
  sorriso(c, cor) {
    const g = c.createRadialGradient(-3, -4, 1, 0, 0, 11);
    g.addColorStop(0, tom(cor, 0.6));
    g.addColorStop(0.55, cor);
    g.addColorStop(1, tom(cor, -0.25));
    bola(c, 0, 0, 10.4, g);
    encher(c, 'M-3.6-4.6C-2.4-4.6-2.2-.4-3.6-.4S-4.8-4.6-3.6-4.6ZM3.6-4.6C4.8-4.6 5-.4 3.6-.4S2.4-4.6 3.6-4.6Z', '#4a2c0a');
    encher(c, 'M-6 1.8C-3.4 3 3.4 3 6 1.8C5.6 6 3 8 0 8S-5.6 6-6 1.8Z', '#4a2c0a');
    encher(c, 'M-2.8 7C-1.6 5.4 1.6 5.4 2.8 7C1.4 8 -1.4 8-2.8 7Z', '#ef5b6e');
  },
  letras(c, cor, n) {
    // Giz: a letra riscada, um pouco falhada.
    c.font = '700 21px "Comic Sans MS", "Chalkboard SE", "Segoe Print", system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = cor;
    c.fillText(LETRAS[n % LETRAS.length], 0, 1);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 46; i++) bola(c, ((i * 7.3 + n * 3) % 22) - 11, ((i * 11.7) % 22) - 11, 0.45, 'rgba(0,0,0,.7)');
    c.globalCompositeOperation = 'source-over';
  },
  bandeirinha(c, cor) {
    encher(c, 'M-7.4-10H7.4V10L0 4L-7.4 10Z', luz(c, cor, [-7, -9], [7, 9]));
    encher(c, 'M-7.4-10H7.4V-7H-7.4Z', 'rgba(255,255,255,.35)');
  },
  caju(c, cor) {
    encher(c, 'M-6-5C-4-9 4-9 6-5C9 0 6 6 1 6.4C-5 6.8-9 0-6-5Z', luz(c, cor, [-5, -8], [5, 7]));
    encher(c, 'M-2.6 6C-2.4 10.6 3.4 11.4 5 8C3.6 8.4 1.8 7.8 1.4 6.2Z', '#7c5a35');
    riscar(c, 'M-4.6-2.6C-4.4-4.6-3.4-5.8-2-6.4', 'rgba(255,255,255,.65)', 1.4);
  },
};
/** A cor da asa de baixo da borboleta: um pouco mais quente e clara. */
function tom2(cor: string): string { const t = /rgb\((\d+), (\d+), (\d+)\)/.exec(tom(cor, 0.28)); return t ? '#' + [1, 2, 3].map((i) => Number(t[i]).toString(16).padStart(2, '0')).join('') : cor; }

/** Altura em relação à largura (só o balão, com o cordão, é mais alto). */
export const PROPORCAO: Partial<Record<Figura, number>> = { balao: 44 / 24 };
export const VARIANTES: Partial<Record<Figura, number>> = { letras: LETRAS.length };

const prontas = new Map<string, HTMLCanvasElement>();
export function figura(f: Figura, cor: string, tam: number, n = 0): HTMLCanvasElement {
  const lado = Math.max(4, Math.round(tam));
  const chave = `${f}|${cor}|${lado}|${n}`;
  const pronta = prontas.get(chave);
  if (pronta) return pronta;
  const prop = PROPORCAO[f] ?? 1;
  const esc = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(lado * esc);
  cv.height = Math.ceil(lado * prop * esc);
  const c = cv.getContext('2d');
  if (c) {
    c.translate(cv.width / 2, cv.height / 2);
    c.scale(cv.width / 24, cv.width / 24);
    DESENHOS[f](c, cor, n);
  }
  prontas.set(chave, cv);
  return cv;
}

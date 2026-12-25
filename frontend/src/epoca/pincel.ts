/**
 * Os desenhos prontos do clima da data: o floco, o cristal, a brasa e o montinho
 * do que já caiu. Servem ao site (Ambiente.tsx) e à TV (tv/ClimaTv.tsx).
 */
import { tom, type Figura } from './figuras';
import type { Tema } from './temas';

/* ───────────── o que cai ───────────── */

/**
 * A neve do Natal: floco redondo e macio (borda esfumada), em
 * três profundidades, e de vez em quando um cristal de seis pontas girando.
 * As imagens ficam prontas uma vez só, já na densidade da tela.
 */
const flocos = new Map<number, HTMLCanvasElement>();
export function flocoMacio(diam: number): HTMLCanvasElement {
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
export function cristalDesenhado(): HTMLCanvasElement {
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
export function brasa(cor: string): HTMLCanvasElement {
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

/** Largura de cada coluna do que se acumula, em px da tela. */
export const CELULA = 3;
/** Altura máxima do montinho, em colunas empilhadas. */
export const MONTE_MAX = 3;
/** Quanto o canvas do montinho sobe acima da borda da peça, em px. */
export const ACIMA = MONTE_MAX * CELULA + 3;

export interface Monte { h: Float32Array; cor: Uint8Array }

/** Os montinhos ficam guardados enquanto o app está aberto (trocar de tela não derrete nada). */
const montes = new Map<string, Monte>();

export function monteDe(chave: string, largura: number, paleta: number): Monte {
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

/** Como é cada pedacinho do montinho: papel picado, pétala/folha, ou redondo. */
type Pedaco = 'papel' | 'petala' | 'redondo';
const PEDACO: Partial<Record<Figura, Pedaco>> = {
  petala: 'petala', folha: 'petala', 'folha-seca': 'petala', ipe: 'petala', flor: 'petala', pena: 'petala', coracao: 'redondo', sorriso: 'redondo', estrela: 'redondo',
};

export interface Preparo {
  tema: Tema;
  /** As cores do que pousa, e as mesmas na sombra. */
  paleta: string[]; sombras: string[];
  indice: Map<string, number>; pesoTotal: number; pedaco: Pedaco;
}

export function preparar(tema: Tema): Preparo {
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
  return { tema, paleta, sombras: paleta.map((c) => tom(c, -0.28)), indice, pesoTotal: tema.particulas.reduce((s, e) => s + e.peso, 0), pedaco };
}

/** O alto de uma peça: o montinho dela, a largura e o arredondado da borda. */
export interface Alto { monte: Monte; w: number; raio: number }

/** Quanto a borda arredondada abaixa o alto da peça na coluna i. */
export function curva(p: Alto, i: number): number {
  if (p.raio <= 0) return 0;
  const centro = i * CELULA + CELULA / 2;
  const d = Math.min(centro, p.w - centro);
  if (d >= p.raio) return 0;
  const r = p.raio;
  return r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d)));
}

/** O montinho inteiro, com a borda da peça em y = ACIMA. */
export function desenharMonte(c: CanvasRenderingContext2D, p: Alto, prep: Preparo) {
  if (prep.tema.neveMacia) neveFofa(c, p);
  else pedacinhos(c, p, prep);
}

/** Uma bolinha achatada (o ellipse do canvas falta nas LG de 2014). */
function oval(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  c.save();
  c.translate(x, y);
  c.scale(1, ry / rx);
  c.beginPath();
  c.arc(0, 0, rx, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** Papel picado, pétalas ou corações amontoados: cada um virado para um lado, de baixo para cima. */
function pedacinhos(c: CanvasRenderingContext2D, p: Alto, { paleta, sombras, pedaco }: Preparo) {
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
        if (pedaco === 'petala') oval(c, 0, 0, 4.2, 1.9);
        else oval(c, 0, 0, 2.5, 2.5);
        c.fillStyle = 'rgba(255, 255, 255, 0.3)';
        oval(c, -0.6, -0.8, pedaco === 'petala' ? 2.2 : 1, 0.6);
      }
      c.restore();
    }
  }
}

/** O montinho do Natal: uma camada de neve lisa e fofa, com brilho em cima e sombra azulada embaixo. */
function neveFofa(c: CanvasRenderingContext2D, p: Alto) {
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
}

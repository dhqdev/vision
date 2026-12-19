/**
 * Roteiro da intro do Vision: o Mochi (de chapéu escrito VISION) entra pulando
 * pela direita, quica no "n" e no "o", sobe no "i", percebe que falta o pingo,
 * amassa a perna dele, dá um mortal e, quando a perna devolve o impulso, vira
 * o pingo do "i". Ele fala só pelos olhos (e acena com a mãozinha no fim).
 *
 * Tudo aqui é uma função do tempo, sem DOM: a intro amostra estas poses e
 * entrega ao navegador como animações de transform (rodam fora da thread
 * principal), e o script da folha de quadros usa as mesmas poses.
 *
 * Antes dos pulos vem a chegada da época (chegada.ts): o Mochi chega de
 * estrela cadente, presente, balão... e o roteiro começa quando ela acaba.
 *
 * Coordenadas do "palco": 1000 de largura, linha de base em y = 330.
 */
import { CHEGADA_DA_EPOCA, PRELUDIO, chegadaEm, lugarDaChegada, type Lugar, type PosePeca, type TipoChegada } from './chegada';
import type { Epoca } from './epocas';

/* ───────────── medidas do desenho ───────────── */

export const BASE = 330;
export const ALTURA = 170;
export const TRACO = 32;
export const TOPO = BASE - ALTURA;
/** Escala do Mochi no palco (unidades do palco por unidade do desenho dele). */
export const ESCALA_MOCHI = 1.15;
/** Meia-altura do corpo do Mochi (do centro ao pé). Ele vira o pingo do "i". */
export const R = 32 * ESCALA_MOCHI;
/** Meia-largura do corpo (para o pulso de luz em volta). */
export const MEIA_LARGURA = 42 * ESCALA_MOCHI;
/** Quanto o chapéu sobe acima do corpo (para caber na tela no salto). */
export const ALTURA_CHAPEU = 50 * ESCALA_MOCHI;
/** Centro do pingo do "i" quando a marca está pronta. */
export const PINGO_Y = TOPO - 20 - R;

/**
 * Posição de cada letra (x do centro; no "n", da perna esquerda; no "v", das
 * pontas e do vértice; no "s", o centro e a meia largura do traço). VISION: o
 * "I" da esquerda já nasce com o pingo; o da direita é o do Mochi.
 */
export const LETRAS = {
  v: { esq: 94, meio: 159, dir: 224 },
  i0: 294,
  s: { cx: 404, meia: 46 },
  i: 514,
  o2: 644,
  n: { perna: 774, raio: 58 },
} as const;
/** Raio do anel dos "o", pelo meio do traço. */
export const RAIO_O = (ALTURA - TRACO) / 2;
/** Do meio da tampa de baixo ao meio da tampa de cima da perna do "i". */
export const PERNA_I = ALTURA - TRACO;
/** Onde o Mochi pousa em cima do "n" (o alto do arco). */
const X_N = LETRAS.n.perna + LETRAS.n.raio;
/** Do "v" ao fim do "n": o que precisa caber na tela. */
export const LARGURA_NOME = LETRAS.n.perna + 2 * LETRAS.n.raio + TRACO / 2 - (LETRAS.v.esq - TRACO / 2);
/** Ponto mais alto do mortal (centro do Mochi). */
export const Y_MAIS_ALTO = TOPO - R - 250 - ALTURA_CHAPEU;

/**
 * Ritmo: o roteiro foi escrito em "tempo de roteiro" (4,7 s) e toca mais rápido,
 * apertando mais as pausas (olhar para baixo, o "!", o aceno) que a ação (o salto,
 * a pancada). Cada par é [tempo de roteiro, tempo real]; entre eles, reta.
 * O som (scripts/intro/som/compor.py) usa a mesma tabela.
 */
export const RITMO: [number, number][] = [[0, 0], [1.44, 1.08], [2.5, 1.76], [3.64, 2.72], [4.7, 3.42]];

/** Tempo de roteiro para um instante real (segundos). */
export function tempoDoRoteiro(real: number): number {
  for (let k = 1; k < RITMO.length; k++) {
    const [r0, t0] = [RITMO[k - 1][0], RITMO[k - 1][1]];
    const [r1, t1] = [RITMO[k][0], RITMO[k][1]];
    if (real <= t1 || k === RITMO.length - 1) return r0 + ((real - t0) * (r1 - r0)) / (t1 - t0);
  }
  return real;
}
/** Instante real de um tempo de roteiro. */
export function tempoReal(roteiro: number): number {
  for (let k = 1; k < RITMO.length; k++) {
    const [r0, t0] = RITMO[k - 1];
    const [r1, t1] = RITMO[k];
    if (roteiro <= r1 || k === RITMO.length - 1) return t0 + ((roteiro - r0) * (t1 - t0)) / (r1 - r0);
  }
  return roteiro;
}

/** A animação acaba aqui (tempo real, com a chegada); depois a tela some em fade. */
export const DURACAO = PRELUDIO + RITMO[RITMO.length - 1][1];
/** Quando o Mochi trava no lugar do pingo (tempo real): a faixa da época aparece aqui. */
export const MOMENTO_DO_PINGO = PRELUDIO + tempoReal(3.43);

/* ───────────── curvas ───────────── */

type Curva = (u: number) => number;
const lin: Curva = (u) => u;
const sai: Curva = (u) => 1 - (1 - u) * (1 - u);
const entra: Curva = (u) => u * u;
const suave: Curva = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const suave3: Curva = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
const sai3: Curva = (u) => 1 - (1 - u) ** 3;

/** [tempo, valor, curva até este ponto]. Antes do 1º e depois do último, fica parado. */
type Chave = [number, number, Curva?];

function trilha(chaves: Chave[]): (t: number) => number {
  return (t) => {
    if (t <= chaves[0][0]) return chaves[0][1];
    for (let k = 1; k < chaves.length; k++) {
      const [t1, v1, c = suave] = chaves[k];
      if (t <= t1) {
        const [t0, v0] = chaves[k - 1];
        const u = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * c(u);
      }
    }
    return chaves[chaves.length - 1][1];
  };
}

/* ───────────── as letras reagem ───────────── */

/** Pouso em tPouso e impulso em tSai: a letra afunda, volta, é empurrada e balança. */
function reacao(tPouso: number, tSai: number, forca = 1): Chave[] {
  const f = (v: number) => 1 - (1 - v) * forca;
  return [
    [tPouso, 1],
    [tPouso + 0.05, f(0.86), sai],
    [tPouso + 0.1, f(1.01)],
    [tSai, f(0.92)],
    [tSai + 0.08, f(1.05), sai],
    [tSai + 0.16, f(0.98)],
    [tSai + 0.24, 1],
  ];
}

/** Pulinho das vizinhas quando o Mochi bate com força na perna do "i". */
function tremor(t0: number, altura: number): { dy: Chave[]; sy: Chave[] } {
  return {
    dy: [[t0, 0], [t0 + 0.08, -altura, sai], [t0 + 0.17, 0, entra]],
    sy: [[t0, 1], [t0 + 0.04, 1.04], [t0 + 0.08, 1], [t0 + 0.17, 1], [t0 + 0.21, 0.93, sai], [t0 + 0.29, 1.02], [t0 + 0.35, 1]],
  };
}

const n = { sy: trilha(reacao(0.46, 0.6)), dy: trilha(tremor(3.08, 6).dy) };
const o2 = {
  sy: (() => { const a = trilha(reacao(0.94, 1.08)); const b = trilha(tremor(3.06, 13).sy); return (t: number) => (t < 2 ? a(t) : b(t)); })(),
  dy: trilha(tremor(3.06, 13).dy),
};
const letraS = { sy: trilha(tremor(3.07, 11).sy), dy: trilha(tremor(3.07, 11).dy) };
const i0 = { sy: trilha(tremor(3.085, 8).sy), dy: trilha(tremor(3.085, 8).dy) };
const v = { sy: trilha(tremor(3.1, 6).sy), dy: trilha(tremor(3.1, 6).dy) };

/** Quanto a perna do "i" está esticada (1 = inteira). */
const pernaI = trilha([
  [1.44, 1], [1.49, 0.8, sai], [1.58, 1.05], [1.66, 0.98], [1.74, 1],
  [1.86, 1], [1.95, 0.9], [2.02, 1.06, sai], [2.1, 0.99], [2.16, 1],
  [2.2, 1], [2.25, 0.78, sai], [2.33, 1.03], [2.38, 1],
  [2.5, 0.7, suave], [2.56, 1.12, sai], [2.64, 0.95], [2.72, 1.02], [2.8, 1],
  [3.04, 1], [3.1, 0.4, sai], [3.12, 0.4], [3.19, 1.14, sai], [3.27, 0.95], [3.35, 1.03], [3.43, 1],
]);
/** A perna engorda um pouco quando amassa. */
const larguraI = (t: number) => 1 + (1 - pernaI(t)) * 0.35;
/** Depois de soltar o Mochi, a perna balança de leve. */
const inclinaI = trilha([[3.17, 0], [3.25, -4], [3.34, 3], [3.43, -1.5], [3.52, 0]]);

/** Alto de cada superfície onde o Mochi pousa, no tempo t. */
function topoDe(sup: 'n' | 'o2' | 'i', t: number): number {
  if (sup === 'i') return BASE - TRACO / 2 - PERNA_I * pernaI(t) - TRACO / 2;
  const l = sup === 'n' ? n : o2;
  return BASE - ALTURA * l.sy(t) + l.dy(t);
}

/* ───────────── o Mochi (o "íon" no código: a peça que vira o pingo) ───────────── */

type Fase =
  | { tipo: 'ar'; t0: number; t1: number; de: [number, 'n' | 'o2' | 'i' | number]; para: [number, 'n' | 'o2' | 'i']; h: number }
  | { tipo: 'apoio'; t0: number; t1: number; x: number; sup: 'n' | 'o2' | 'i' }
  | { tipo: 'livre'; t0: number; t1: number };

/** Os pulos, de onde a onde. O primeiro sai de onde a chegada da época deixou o Mochi. */
function fases(inicio: Lugar): Fase[] {
  return [
    { tipo: 'ar', t0: 0, t1: 0.46, de: [inicio.x, inicio.y], para: [X_N, 'n'], h: inicio.h },
    { tipo: 'apoio', t0: 0.46, t1: 0.6, x: X_N, sup: 'n' },
    { tipo: 'ar', t0: 0.6, t1: 0.94, de: [X_N, 'n'], para: [LETRAS.o2, 'o2'], h: 95 },
    { tipo: 'apoio', t0: 0.94, t1: 1.08, x: LETRAS.o2, sup: 'o2' },
    { tipo: 'ar', t0: 1.08, t1: 1.44, de: [LETRAS.o2, 'o2'], para: [LETRAS.i, 'i'], h: 105 },
    { tipo: 'apoio', t0: 1.44, t1: 1.96, x: LETRAS.i, sup: 'i' },
    { tipo: 'ar', t0: 1.96, t1: 2.2, de: [LETRAS.i, 'i'], para: [LETRAS.i, 'i'], h: 55 },
    { tipo: 'apoio', t0: 2.2, t1: 2.5, x: LETRAS.i, sup: 'i' },
    { tipo: 'ar', t0: 2.5, t1: 3.04, de: [LETRAS.i, 'i'], para: [LETRAS.i, 'i'], h: 250 },
    { tipo: 'apoio', t0: 3.04, t1: 3.17, x: LETRAS.i, sup: 'i' },
    { tipo: 'livre', t0: 3.17, t1: 99 },
  ];
}

/** Amassa (menor que 1) e estica (maior que 1) no eixo vertical, quando apoiado ou solto no fim. */
const amassa = trilha([
  [0.46, 0.62, lin], [0.53, 1.06], [0.57, 0.84], [0.6, 1.12],
  [0.94, 0.64, lin], [1.01, 1.05], [1.05, 0.84], [1.08, 1.12],
  [1.44, 0.6, lin], [1.52, 1.08], [1.6, 0.95], [1.68, 1], [1.86, 1], [1.93, 0.78], [1.96, 1.1],
  [2.2, 0.66, lin], [2.27, 1.05], [2.33, 0.97], [2.47, 0.58], [2.5, 1.18],
  [3.04, 0.5, lin], [3.12, 0.52], [3.17, 1.22],
  [3.3, 1], [3.42, 1.07], [3.45, 0.8, lin], [3.52, 1.07], [3.58, 0.97], [3.64, 1],
  [3.9, 1], [3.94, 0.88], [3.99, 1.1, sai], [4.06, 0.95], [4.13, 1],
]);

/** Altura do Mochi na parte final: a perna o lança, ele sobe, desce e "trava" no lugar do pingo. */
const yLivre = trilha([
  [3.17, TOPO - R], [3.31, TOPO - R - 98, sai], [3.43, PINGO_Y, entra],
  [3.5, PINGO_Y + 8, sai], [3.57, PINGO_Y - 3], [3.64, PINGO_Y],
  [3.94, PINGO_Y + 3], [4.0, PINGO_Y - 12, sai], [4.07, PINGO_Y, entra], [4.12, PINGO_Y + 2], [4.17, PINGO_Y],
]);

/** Giro do corpo: inclina para a frente nos pulos, cabeça de lado curiosa e o mortal. */
const giro = trilha([
  [0, -14], [0.4, -6], [0.46, 0],
  [0.6, 0], [0.72, -13], [0.9, -5], [0.94, 0],
  [1.08, 0], [1.2, -13], [1.4, -5], [1.44, 0],
  [1.76, 0], [1.84, 9], [1.94, 0],
  [2.58, 0], [2.97, -360, suave3],
]);

/* ───────────── o rosto (o Mochi fala só pelos olhos) ───────────── */

/** Para onde ele olha, em unidades do desenho do Mochi (até ±6,5 de lado e ±4,5 em pé). */
const olharX = trilha([[0, -6], [1.44, -6], [1.54, -1], [1.7, 0], [1.8, 1.5], [1.9, 0], [3.5, 0], [3.54, -6], [3.6, -6], [3.64, 6], [3.7, 6], [3.76, 0]]);
const olharY = trilha([[0, 0.5], [1.44, 0.5], [1.54, 4.5], [1.66, 4.5], [1.72, 0], [1.8, -4.5], [1.92, -3], [2.3, -2], [2.4, 0], [3.5, 0], [3.54, -1], [3.7, -1], [3.76, 0]]);

/** Qual olho aparece (0 a 1): ponto (o normal), felizes (^ ^), bravos (decidido), rindo (> <), tontos (espiral). */
const passo = (pontos: [number, number][]) => trilha(pontos.map(([t, v]) => [t, v, lin] as Chave));
const olhosFelizes = passo([
  [0, 1], [0.45, 1], [0.47, 0], [0.61, 0], [0.63, 1], [0.93, 1], [0.95, 0], [1.09, 0], [1.11, 1], [1.43, 1], [1.45, 0],
  [1.95, 0], [1.97, 1], [2.19, 1], [2.21, 0], [3.84, 0], [3.87, 1],
]);
const olhosBravos = passo([[2.32, 0], [2.35, 1], [2.49, 1], [2.51, 0]]);
const olhosRindo = passo([[2.51, 0], [2.53, 1], [3.02, 1], [3.04, 0]]);
const olhosTontos = passo([[3.2, 0], [3.23, 1], [3.5, 1], [3.53, 0]]);
const olhosPonto = (t: number) => Math.max(0, 1 - olhosFelizes(t) - olhosBravos(t) - olhosRindo(t) - olhosTontos(t));
/** Tamanho de cada olho: curioso (um maior), surpreso (os dois), arregalado na pancada. */
const olhoE = trilha([[1.5, 1], [1.55, 0.85, sai], [1.7, 0.85], [1.74, 1], [1.79, 1], [1.83, 1.3, sai], [1.94, 1.3], [1.98, 1], [3.03, 1], [3.07, 1.4, sai], [3.19, 1.4], [3.22, 1]]);
const olhoD = trilha([[1.5, 1], [1.55, 1.3, sai], [1.7, 1.3], [1.74, 1], [1.79, 1], [1.83, 1.3, sai], [1.94, 1.3], [1.98, 1], [3.03, 1], [3.07, 1.4, sai], [3.19, 1.4], [3.22, 1]]);
/** 1 = aberto, perto de 0 = fechado. */
const piscar = trilha([
  [0.46, 1], [0.49, 0.3], [0.55, 1], [0.94, 1], [0.97, 0.3], [1.03, 1],
  [1.72, 1], [1.745, 0.08], [1.78, 1],
  [3.72, 1], [3.75, 0.08], [3.79, 1],
]);
/** O "!" que pula em cima da cabeça quando ele percebe que falta o pingo. */
const exclama = trilha([[1.8, 0], [1.85, 1.15, sai], [1.9, 1], [2.08, 1], [2.14, 0]]);
/** Aceno da mãozinha no fim (0 = escondida atrás do corpo, 1 = no alto). */
const acenoSobe = trilha([[3.9, 0], [4.02, 1, sai], [4.55, 1], [4.7, 0.95]]);
const acenoBalanca = trilha([[4.02, -22], [4.12, 20], [4.22, -20], [4.32, 20], [4.42, -16], [4.52, 8], [4.62, -4]]);
/** Mãozinhas para fora (0 = escondidas): no susto do "!", abertas no salto e tontas depois da pancada. */
const maosAbertas = trilha([
  [1.8, 0], [1.86, 1, sai], [2.06, 1], [2.14, 0],
  [2.56, 0], [2.66, 0.9, sai], [2.94, 0.9], [3.02, 0],
  [3.22, 0], [3.28, 0.7, sai], [3.46, 0.7], [3.52, 0],
]);
const brilho = trilha([[0, 0.35], [3.42, 0.35], [3.46, 0.9, sai], [3.8, 0.45], [3.95, 0.45], [4.02, 0.8], [4.3, 0.5]]);
const pulso = trilha([[3.43, 0], [3.98, 1, lin]]);

/** Faíscas: estrelinhas que saem das batidas (pousos, a pancada e quando ele vira o pingo). */
export const ESTOUROS = [
  { t: 0.46, x: LETRAS.n.perna + LETRAS.n.raio, y: TOPO, raio: 52, n: 6, dur: 0.34, grupo: 0 },
  { t: 0.94, x: LETRAS.o2, y: TOPO, raio: 52, n: 6, dur: 0.34, grupo: 0 },
  { t: 1.44, x: LETRAS.i, y: TOPO, raio: 48, n: 6, dur: 0.34, grupo: 0 },
  { t: 3.06, x: LETRAS.i, y: TOPO + 40, raio: 120, n: 8, dur: 0.5, grupo: 1 },
  { t: 3.44, x: LETRAS.i, y: PINGO_Y, raio: 110, n: 8, dur: 0.6, grupo: 2 },
] as const;
/** Quantas estrelinhas cada grupo usa (as peças são reaproveitadas entre estouros do mesmo grupo). */
export const FAISCAS_POR_GRUPO = [6, 8, 8];

function faiscas(t: number): Pose['faiscas'] {
  const saida: Pose['faiscas'] = FAISCAS_POR_GRUPO.map((n) => Array.from({ length: n }, () => ({ x: 0, y: 0, escala: 0, giro: 0, forca: 0 })));
  for (const e of ESTOUROS) {
    const u = (t - e.t) / e.dur;
    if (u < 0 || u > 1) continue;
    for (let k = 0; k < e.n; k++) {
      // Saem para cima e para os lados (o chão fica de fora), cada uma num ângulo.
      const ang = Math.PI * (1.05 + (0.9 * k) / (e.n - 1)) + (k % 2 ? 0.08 : -0.08);
      const d = e.raio * (k % 2 ? 0.75 : 1) * sai3(u);
      saida[e.grupo][k] = {
        x: e.x + Math.cos(ang) * d,
        y: e.y + Math.sin(ang) * d,
        escala: (k % 2 ? 0.75 : 1) * (u < 0.25 ? sai(u / 0.25) : 1 - 0.6 * ((u - 0.25) / 0.75)),
        giro: 140 * u * (k % 2 ? -1 : 1),
        forca: u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4,
      };
    }
  }
  return saida;
}

/* ───────────── a pose ───────────── */

export type Pose = {
  /** `longo`: escala ao longo do `eixo` (graus); `cruzado`: na direção de través. */
  ion: { x: number; y: number; giro: number; eixo: number; longo: number; cruzado: number; escala: number; forca: number };
  rosto: {
    x: number; y: number; olhoE: number; olhoD: number; piscar: number;
    ponto: number; felizes: number; bravos: number; rindo: number; tontos: number;
    exclama: number; brilho: number; aceno: number; acenoGiro: number; maos: number;
  };
  faiscas: { x: number; y: number; escala: number; giro: number; forca: number }[][];
  luz: { x: number; escala: number; forca: number };
  pulso: { escala: number; forca: number };
  letras: Record<'v' | 'i0' | 's' | 'o2' | 'n', { dy: number; sx: number; sy: number }>;
  i: { perna: number; largura: number; inclina: number };
  /** As peças da chegada da época (presente, balão...). */
  chegada: Record<string, PosePeca>;
};

function letra(sy: number, dy: number) {
  return { dy, sy, sx: 1 + (1 - sy) * 0.5 };
}

/** Centro do Mochi (sem amassar) no tempo t, para as fases de pulo e de apoio. */
function centro(fs: Fase[], t: number): { x: number; y: number; fase: Fase } {
  const f = fs.find((p) => t < p.t1) ?? fs[fs.length - 1];
  if (f.tipo === 'ar') {
    const u = Math.min(1, Math.max(0, (t - f.t0) / (f.t1 - f.t0)));
    const y0 = typeof f.de[1] === 'number' ? f.de[1] : topoDe(f.de[1], f.t0) - R;
    const y1 = topoDe(f.para[1], f.t1) - R;
    return { x: f.de[0] + (f.para[0] - f.de[0]) * u, y: y0 + (y1 - y0) * u - 4 * f.h * u * (1 - u), fase: f };
  }
  if (f.tipo === 'apoio') return { x: f.x, y: topoDe(f.sup, t) - R, fase: f };
  return { x: LETRAS.i, y: yLivre(t), fase: f };
}

/** Pose completa no instante real `real` (segundos, contando a chegada). `xEntrada`: borda direita da tela no palco. */
export function poseEm(real: number, xEntrada = 1100, epoca: Epoca = 'padrao'): Pose {
  const tipo: TipoChegada = CHEGADA_DA_EPOCA[epoca];
  const ch = chegadaEm(tipo, real, xEntrada);
  const inicio = lugarDaChegada(tipo, xEntrada);
  if (real >= PRELUDIO) return { ...poseNoRoteiro(tempoDoRoteiro(real - PRELUDIO), inicio), chegada: ch.pecas };
  // Na chegada: as letras paradas (como no começo do roteiro) e o Mochi onde a chegada manda.
  const p = poseNoRoteiro(0, inicio);
  const m = ch.mochi;
  const vira = Math.min(1, Math.max(0, (real - (PRELUDIO - 0.16)) / 0.16));
  const alto = Math.max(0, BASE - (m.y + R));
  return {
    ...p,
    ion: { x: m.x, y: m.y, giro: m.giro + p.ion.giro * vira, eixo: 90, longo: 1, cruzado: 1, escala: m.escala, forca: m.forca },
    rosto: { ...p.rosto, brilho: 0.35 * m.forca },
    luz: { x: m.x, escala: 1 + alto / 260, forca: Math.max(0.12, 1 - alto / 380) * m.forca },
    chegada: ch.pecas,
  };
}

function poseNoRoteiro(t: number, inicio: Lugar): Omit<Pose, 'chegada'> {
  const fs = fases(inicio);
  const c = centro(fs, t);
  let ion: Pose['ion'];
  if (c.fase.tipo === 'ar') {
    // No ar: estica na direção do movimento, mais quanto mais rápido.
    const dt = 1 / 240;
    const a = centro(fs, Math.max(c.fase.t0, t - dt));
    const b = centro(fs, Math.min(c.fase.t1 - 1e-6, t + dt));
    const vx = (b.x - a.x) / (2 * dt);
    const vy = (b.y - a.y) / (2 * dt);
    const vel = Math.hypot(vx, vy);
    const estica = 1 + 0.24 * Math.min(1, vel / 1700);
    ion = { x: c.x, y: c.y, giro: giro(t), eixo: (Math.atan2(vy, vx) * 180) / Math.PI, longo: estica, cruzado: 1 / Math.sqrt(estica), escala: 1, forca: 1 };
  } else {
    const sy = amassa(t);
    const sx = sy < 1 ? 1 + (1 - sy) * 0.75 : 1 - (sy - 1) * 0.55;
    // Apoiado, amassa preso pela base; solto no fim, pelo centro.
    const y = c.fase.tipo === 'apoio' ? c.y + R * (1 - sy) : c.y;
    ion = { x: c.x, y, giro: giro(t), eixo: 90, longo: sy, cruzado: sx, escala: 1, forca: 1 };
  }
  const alturaDoChao = Math.max(0, BASE - (c.y + R));
  const pulsoU = pulso(t);
  return {
    ion,
    rosto: {
      x: olharX(t), y: olharY(t), olhoE: olhoE(t), olhoD: olhoD(t), piscar: piscar(t),
      ponto: olhosPonto(t), felizes: olhosFelizes(t), bravos: olhosBravos(t), rindo: olhosRindo(t), tontos: olhosTontos(t),
      exclama: exclama(t), brilho: brilho(t), aceno: acenoSobe(t), acenoGiro: acenoBalanca(t), maos: maosAbertas(t),
    },
    faiscas: faiscas(t),
    luz: { x: c.x, escala: 1 + alturaDoChao / 260, forca: Math.max(0.12, 1 - alturaDoChao / 380) },
    pulso: { escala: 0.7 + 2.1 * sai3(pulsoU), forca: pulsoU > 0 && pulsoU < 1 ? 0.85 * (1 - pulsoU) : 0 },
    letras: {
      v: letra(v.sy(t), v.dy(t)),
      i0: letra(i0.sy(t), i0.dy(t)),
      s: letra(letraS.sy(t), letraS.dy(t)),
      o2: letra(o2.sy(t), o2.dy(t)),
      n: letra(n.sy(t), n.dy(t)),
    },
    i: { perna: pernaI(t), largura: larguraI(t), inclina: inclinaI(t) },
  };
}


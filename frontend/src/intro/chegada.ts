/**
 * A chegada do Mochi, antes dos pulos nas letras: cada época tem a sua.
 * No padrão ele chega como uma estrela cadente; no Natal desce de paraquedas
 * dentro de um presente; no Ano Novo sai de um fogo de artifício; no Carnaval
 * é disparado por um canhão de confete; na Páscoa sai de um ovo; no Dia das
 * Mães nasce de uma flor; no dos Namorados desce num balão de coração; na
 * Junina, num balão de São João; no dos Pais, montado num avião de papel; no
 * das Crianças, dentro de uma bolha de sabão; no Halloween, numa nuvem de
 * fumaça com morcegos.
 *
 * Tudo é função do tempo real (segundos desde o começo da intro), sem DOM,
 * como o roteiro. A chegada dura PRELUDIO segundos; depois o roteiro começa
 * com o Mochi pulando de `inicio` até o "n". As peças da chegada (o presente,
 * o balão...) ainda saem de cena por um tempo depois disso.
 *
 * Coordenadas do palco (1000 de largura, linha de base em y = 330).
 */
import type { Epoca } from './epocas';

/** Quanto dura a chegada (tempo real, segundos), antes do primeiro pulo. */
export const PRELUDIO = 0.82;
const BASE = 330;
/** Meia-altura do Mochi no palco (igual a R de roteiro.ts; repetido aqui para não criar ciclo). */
const RM = 32 * 1.15;

export type TipoChegada =
  | 'cometa' | 'presente' | 'foguete' | 'canhao' | 'ovo' | 'flor'
  | 'balao-coracao' | 'balao-junino' | 'aviao' | 'bolha' | 'fumaca';

export const CHEGADA_DA_EPOCA: Record<Epoca, TipoChegada> = {
  padrao: 'cometa', natal: 'presente', 'ano-novo': 'foguete', carnaval: 'canhao', pascoa: 'ovo', maes: 'flor',
  namorados: 'balao-coracao', junina: 'balao-junino', pais: 'aviao', criancas: 'bolha', halloween: 'fumaca',
};

/** As peças de cada chegada (cada uma vira uma camada animada). `flash` é a luz do "pop". */
export const PECAS: Record<TipoChegada, string[]> = {
  cometa: ['cauda', 'cabeca', 'flash'],
  presente: ['paraquedas', 'caixa', 'tampa', 'flash'],
  foguete: ['rastro', 'foguete', 'estouro', 'flash'],
  canhao: ['canhao', 'estouro', 'flash'],
  ovo: ['ovo-baixo', 'ovo-cima', 'flash'],
  flor: ['caule', 'flor', 'flash'],
  'balao-coracao': ['balao'],
  'balao-junino': ['balao'],
  aviao: ['aviao'],
  bolha: ['bolha', 'estouro'],
  fumaca: ['fumaca', 'morcego-0', 'morcego-1', 'morcego-2', 'flash'],
};

export type PosePeca = { x: number; y: number; giro: number; sx: number; sy: number; forca: number };
export type PoseChegada = {
  /** O Mochi durante a chegada (depois dela, quem manda é o roteiro). */
  mochi: { x: number; y: number; escala: number; forca: number; giro: number };
  pecas: Record<string, PosePeca>;
};

/* ───────────── curvas ───────────── */

const lim = (u: number) => Math.min(1, Math.max(0, u));
const faixa = (t: number, a: number, b: number) => lim((t - a) / (b - a));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const sai = (u: number) => 1 - (1 - u) ** 2;
const sai3 = (u: number) => 1 - (1 - u) ** 3;
const entra = (u: number) => u * u;
const suave = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
/** De 0 a 1 com um quique elástico (passa um pouco e volta). */
const mola = (u: number) => (u <= 0 ? 0 : 1 - Math.exp(-6 * u) * Math.cos(9 * u));

const nada: PosePeca = { x: 0, y: 0, giro: 0, sx: 0.001, sy: 0.001, forca: 0 };
const peca = (x: number, y: number, o: Partial<PosePeca> = {}): PosePeca => ({ x, y, giro: 0, sx: 1, sy: 1, forca: 1, ...o });

/** Luz do "pop" no ponto (x, y), no instante t0. */
function flash(t: number, t0: number, x: number, y: number, tam = 1): PosePeca {
  const u = faixa(t, t0, t0 + 0.42);
  if (t < t0 || u >= 1) return nada;
  const e = tam * (0.35 + 1.25 * sai3(u));
  return peca(x, y, { sx: e, sy: e, forca: u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85, giro: 40 * u });
}

/* ───────────── onde a chegada termina ───────────── */

export type Lugar = {
  /** Onde o Mochi está quando o primeiro pulo começa (centro do corpo). */
  x: number; y: number;
  /** Altura do arco do primeiro pulo, de lá até o "n". */
  h: number;
};

/**
 * `xEntrada`: a borda direita da tela no palco, mais uma folga (onde o Mochi nascia no
 * pulo antigo). Num celular em pé quase não sobra lado: as peças que ficariam no chão
 * à direita do "n" flutuam no alto.
 */
function medidas(xEntrada: number) {
  const borda = xEntrada - 42 * 1.15 - 40;
  const x = Math.min(960, borda - 88);
  const temChao = borda - 70 >= 968;
  return { borda, x, temChao };
}

export function lugarDaChegada(tipo: TipoChegada, xEntrada: number): Lugar {
  const { x, temChao } = medidas(xEntrada);
  switch (tipo) {
    case 'presente': return temChao ? { x, y: BASE - 93 - RM + 6, h: 110 } : { x, y: -40, h: 60 };
    case 'canhao': return temChao ? { x: x - 20, y: BASE - 150, h: 120 } : { x: x - 20, y: -60, h: 60 };
    case 'ovo': return temChao ? { x, y: BASE - 105 - RM + 22, h: 110 } : { x, y: -40, h: 60 };
    case 'flor': return temChao ? { x, y: BASE - 150, h: 90 } : { x, y: -40, h: 60 };
    case 'balao-coracao': case 'balao-junino': return { x, y: 50, h: 60 };
    case 'aviao': return { x, y: 30, h: 70 };
    case 'bolha': return { x, y: 70, h: 70 };
    case 'fumaca': return { x, y: 10, h: 60 };
    case 'foguete': return { x, y: -40, h: 50 };
    default: return { x, y: -30, h: 55 };
  }
}

/* ───────────── a chegada no tempo ───────────── */

/** Pose da chegada no instante real `t` (segundos desde o começo da intro). */
export function chegadaEm(tipo: TipoChegada, t: number, xEntrada: number): PoseChegada {
  const L = lugarDaChegada(tipo, xEntrada);
  const { borda, temChao } = medidas(xEntrada);
  const P = PRELUDIO;
  const pecas: Record<string, PosePeca> = {};
  for (const n of PECAS[tipo]) pecas[n] = nada;
  let mochi = { x: L.x, y: L.y, escala: 1, forca: 1, giro: 0 };
  /** Mochi saindo de dentro de algo: cresce com mola a partir de t0. */
  const pop = (t0: number, de = 0.12) => {
    const u = faixa(t, t0, t0 + 0.34);
    return { escala: t < t0 ? 0.001 : mix(de, 1, mola(u)), forca: t < t0 ? 0 : lim(u * 4) };
  };

  switch (tipo) {
    case 'cometa': {
      // Risca o céu de cima à direita até o ponto, freia, a luz se condensa e vira o Mochi.
      const u = sai3(faixa(t, 0, 0.5));
      const x0 = borda + 260, y0 = -330;
      const x = mix(x0, L.x, u), y = mix(y0, L.y, u);
      const dir = (Math.atan2(L.y - y0, L.x - x0) * 180) / Math.PI;
      const vai = 1 - faixa(t, 0.48, 0.62);
      pecas.cabeca = t > 0.62 ? nada : peca(x, y, { sx: 1 + 0.4 * faixa(t, 0.4, 0.55), sy: 1 + 0.4 * faixa(t, 0.4, 0.55), forca: vai, giro: t * 220 });
      // A cauda encolhe quando a estrela freia.
      const comprida = mix(1, 0.15, faixa(t, 0.3, 0.55));
      pecas.cauda = t > 0.62 ? nada : peca(x, y, { giro: dir, sx: comprida, sy: 1, forca: vai * lim(t / 0.06) });
      pecas.flash = flash(t, 0.5, L.x, L.y, 1.1);
      const p = pop(0.52, 0.2);
      mochi = { x: L.x, y: L.y, escala: p.escala, forca: p.forca, giro: 0 };
      break;
    }
    case 'presente': {
      // O presente desce de paraquedas, pousa, a tampa salta e o Mochi pula de dentro.
      const yCaixa = temChao ? BASE - 46 : L.y + RM + 40;
      const u = faixa(t, 0, 0.42);
      const balanco = Math.sin(t * 9) * 8 * (1 - u);
      const yDesce = mix(-300, yCaixa, sai(u));
      const pousou = faixa(t, 0.42, 0.52);
      const amassa = t < 0.42 ? 1 : 1 - 0.14 * Math.sin(Math.PI * pousou);
      pecas.caixa = peca(L.x, yDesce, { giro: balanco * 0.6, sx: 2 - amassa, sy: amassa, forca: 1 - faixa(t, P + 0.45, P + 0.7) });
      const solta = faixa(t, 0.42, 0.62);
      pecas.paraquedas = t > 0.75 ? nada : peca(L.x + 40 * sai(solta), yDesce - 100 - 120 * sai(solta), { giro: balanco + 30 * solta, sx: 1 - 0.3 * solta, sy: 1 - 0.3 * solta, forca: 1 - solta });
      const voa = faixa(t, 0.56, 1.0);
      pecas.tampa = t > 1.0 ? nada : t < 0.56
        ? peca(L.x, yDesce - 46, { giro: balanco * 0.6 })
        : peca(L.x + 140 * voa, yCaixa - 46 - 150 * sai(voa) + 180 * entra(voa), { giro: 200 * voa, forca: 1 - faixa(t, 0.85, 1.0) });
      pecas.flash = flash(t, 0.56, L.x, yCaixa - 50, 1);
      const p = pop(0.58);
      mochi = { x: L.x, y: mix(yCaixa - 10, L.y, sai(faixa(t, 0.58, 0.78))), escala: p.escala, forca: p.forca, giro: 0 };
      break;
    }
    case 'foguete': {
      // Um rojão sobe riscando, estoura em ouro e o Mochi aparece no meio do estouro.
      const u = faixa(t, 0, 0.46);
      const x = mix(L.x + 40, L.x, u), y = mix(BASE + 90, L.y, sai(u));
      pecas.foguete = t > 0.47 ? nada : peca(x, y, { giro: -5 + 4 * Math.sin(t * 40) });
      pecas.rastro = t > 0.7 ? nada : peca(x, y + 6, { sy: 0.3 + 0.9 * lim(u * 3), forca: t < 0.46 ? 1 : 1 - faixa(t, 0.46, 0.7) });
      const e = faixa(t, 0.46, 1.25);
      pecas.estouro = t < 0.46 || e >= 1 ? nada : peca(L.x, L.y, { sx: 0.3 + 1.3 * sai3(e), sy: 0.3 + 1.3 * sai3(e), forca: e < 0.5 ? 1 : 1 - (e - 0.5) / 0.5, giro: 20 * e });
      pecas.flash = flash(t, 0.46, L.x, L.y, 1.3);
      const p = pop(0.48, 0.2);
      mochi = { x: L.x, y: L.y, escala: p.escala, forca: p.forca, giro: 0 };
      break;
    }
    case 'canhao': {
      // O canhão de confete entra, mira, dá o tranco e o Mochi sai voando numa chuva de confete.
      const xc = L.x + 62, yc = temChao ? BASE : L.y + 130;
      const entraC = mola(faixa(t, 0.05, 0.42));
      const tranco = t > 0.6 ? Math.exp(-(t - 0.6) * 12) * Math.sin((t - 0.6) * 40) * 0.12 : 0;
      const sai1 = faixa(t, P + 0.4, P + 0.7);
      pecas.canhao = peca(xc + 26 * lim((t - 0.6) * 8) * (1 - faixa(t, 0.7, 0.95)), yc, { sx: entraC * (1 + tranco), sy: entraC * (1 - tranco), giro: -26, forca: 1 - sai1 });
      const e = faixa(t, 0.6, 1.4);
      pecas.estouro = t < 0.6 || e >= 1 ? nada : peca(L.x - 6, L.y - 10, { sx: 0.3 + 1.2 * sai3(e), sy: 0.3 + 1.2 * sai3(e), giro: -35, forca: e < 0.55 ? 1 : 1 - (e - 0.55) / 0.45 });
      pecas.flash = flash(t, 0.6, L.x, L.y, 0.9);
      const p = pop(0.6, 0.4);
      const s = sai(faixa(t, 0.6, P));
      // Sai pela boca do canhão (a 140 do pé, inclinado 26°).
      mochi = { x: mix(xc - 62, L.x, s), y: mix(yc - 126, L.y, s), escala: p.escala, forca: p.forca, giro: -20 * (1 - s) };
      break;
    }
    case 'ovo': {
      // O ovo cai, balança, racha, a casca de cima salta e o Mochi aparece.
      const yOvo = temChao ? BASE - 72 : L.y + 70;
      const u = faixa(t, 0, 0.34);
      const y = mix(-280, yOvo, entra(u));
      const pousou = faixa(t, 0.34, 0.44);
      const amassa = t < 0.34 ? 1 : 1 - 0.16 * Math.sin(Math.PI * pousou);
      const treme = t > 0.44 && t < 0.62 ? Math.sin((t - 0.44) * 70) * 9 * (1 - faixa(t, 0.44, 0.62) * 0.5) : 0;
      const some = 1 - faixa(t, P + 0.4, P + 0.7);
      pecas['ovo-baixo'] = peca(L.x, y + 22, { sx: 2 - amassa, sy: amassa, giro: treme, forca: some });
      const voa = faixa(t, 0.62, 1.05);
      pecas['ovo-cima'] = t > 1.05 ? nada : t < 0.62
        ? peca(L.x, y - 31 * amassa, { giro: treme, sx: 2 - amassa })
        : peca(L.x - 100 * voa, yOvo - 31 - 160 * sai(voa) + 190 * entra(voa), { giro: -220 * voa, forca: 1 - faixa(t, 0.9, 1.05) });
      pecas.flash = flash(t, 0.62, L.x, yOvo - 25, 1);
      const p = pop(0.63);
      mochi = { x: L.x, y: mix(yOvo, L.y, sai(faixa(t, 0.63, 0.8))), escala: p.escala, forca: p.forca, giro: 0 };
      break;
    }
    case 'flor': {
      // Um caule cresce do chão, o botão abre em pétalas e o Mochi sai do miolo.
      const yChao = temChao ? BASE : L.y + 120;
      const cresce = sai3(faixa(t, 0.02, 0.4));
      pecas.caule = peca(L.x + 4, yChao, { sx: 1, sy: Math.max(0.001, cresce), forca: 1 - faixa(t, P + 0.45, P + 0.75) });
      const abre = mola(faixa(t, 0.36, 0.7));
      const yFlor = mix(yChao, L.y + 10, cresce);
      pecas.flor = peca(L.x, yFlor, { sx: Math.max(0.001, 0.25 + 0.75 * abre), sy: Math.max(0.001, 0.25 + 0.75 * abre), giro: 30 * (1 - abre) + 6 * faixa(t, P, P + 0.8), forca: lim(t / 0.15) * (1 - faixa(t, P + 0.45, P + 0.75)) });
      pecas.flash = flash(t, 0.56, L.x, L.y, 0.8);
      const p = pop(0.56);
      mochi = { x: L.x, y: mix(L.y + 14, L.y, sai(faixa(t, 0.56, 0.75))), escala: p.escala, forca: p.forca, giro: 0 };
      break;
    }
    case 'balao-coracao':
    case 'balao-junino': {
      // Desce pendurado no balão, balançando de leve; ao chegar, solta e o balão vai embora subindo.
      const u = faixa(t, 0, P);
      const y = mix(-300, L.y, sai(u));
      const x = L.x + 24 * (1 - u) * Math.sin(t * 5.5);
      const balanco = 7 * Math.sin(t * 5.5 + 0.8) * (1 - u * 0.6);
      mochi = { x, y, escala: 1, forca: 1, giro: balanco * 0.6 };
      const solta = faixa(t, P, P + 1.1);
      pecas.balao = solta >= 1 ? nada : peca(x + 70 * entra(solta), y - 50 - 360 * entra(solta), { giro: balanco + 18 * solta, forca: 1 - faixa(t, P + 0.7, P + 1.1) });
      break;
    }
    case 'aviao': {
      // Montado num avião de papel: entra da direita num mergulho suave, o Mochi pula, o avião segue e sobe.
      const u = faixa(t, 0, P);
      const x0 = borda + 220;
      const x = mix(x0, L.x, sai(u));
      const y = L.y + 10 - 90 * (1 - sai(u)) + 30 * Math.sin(Math.PI * u);
      const ang = -8 + 14 * Math.sin(Math.PI * u);
      mochi = { x, y, escala: 1, forca: 1, giro: ang * 0.5 };
      const segue = faixa(t, P, P + 1.0);
      pecas.aviao = segue >= 1 ? nada : peca(x - 160 * segue, y + RM + 6 - 40 * segue - 160 * entra(segue), { giro: ang - 25 * segue, forca: 1 - faixa(t, P + 0.6, P + 1.0) });
      break;
    }
    case 'bolha': {
      // Dentro de uma bolha de sabão que flutua até o lugar e estoura.
      const u = faixa(t, 0, 0.7);
      const x = mix(borda + 150, L.x, sai(u));
      const y = L.y + 40 * (1 - sai(u)) + 10 * Math.sin(t * 7);
      const estoura = 0.7;
      const ond = 1 + 0.05 * Math.sin(t * 13);
      pecas.bolha = t > estoura ? nada : peca(x, y, { sx: ond, sy: 2 - ond, forca: 1 });
      const e = faixa(t, estoura, estoura + 0.55);
      pecas.estouro = t < estoura || e >= 1 ? nada : peca(L.x, L.y, { sx: 0.6 + 0.9 * sai3(e), sy: 0.6 + 0.9 * sai3(e), forca: 1 - e });
      mochi = { x, y: t > estoura ? L.y : y, escala: 0.82 + 0.18 * mola(faixa(t, estoura, estoura + 0.3)), forca: 1, giro: 8 * Math.sin(t * 4) * (1 - faixa(t, estoura, P)) };
      break;
    }
    case 'fumaca': {
      // Uma nuvem roxa de fumaça se forma, morcegos saem voando e o Mochi aparece dentro dela.
      const forma = sai3(faixa(t, 0, 0.42));
      const some = faixa(t, 0.55, P + 0.5);
      pecas.fumaca = some >= 1 ? nada : peca(L.x, L.y + 6, { sx: 0.2 + 0.95 * forma + 0.3 * some, sy: 0.2 + 0.95 * forma + 0.3 * some, giro: 25 * t, forca: Math.min(1, forma * 1.5) * (1 - some) });
      [[-1, -0.9], [1, -1.2], [-0.4, -1.5]].forEach(([dx, dy], k) => {
        const v = faixa(t, 0.3 + k * 0.06, 0.3 + k * 0.06 + 0.75);
        pecas[`morcego-${k}`] = v <= 0 || v >= 1 ? nada : peca(L.x + dx * 320 * sai(v), L.y + dy * 220 * sai(v), { sx: (0.5 + 0.6 * v) * (dx < 0 ? -1 : 1), sy: 0.5 + 0.6 * v, forca: v < 0.15 ? v / 0.15 : 1 - faixa(v, 0.7, 1) });
      });
      pecas.flash = flash(t, 0.4, L.x, L.y, 0.9);
      const ap = faixa(t, 0.38, 0.72);
      mochi = { x: L.x, y: L.y + 4 * Math.sin(t * 9) * (1 - ap), escala: 0.7 + 0.3 * mola(ap), forca: suave(ap), giro: 10 * Math.sin(t * 7) * (1 - ap) };
      break;
    }
  }
  return { mochi, pecas };
}


/**
 * Intro do Vision, ao entrar no perfil: o Mochi (de chapéu escrito VISION) entra
 * pulando, quica nas letras, amassa a perna do "i", dá um mortal e vira o pingo
 * dele. Em volta, os enfeites da época (Natal, Junina, Halloween...) e o som dela.
 *
 * As poses vêm de roteiro.ts e viram animações de transform/opacity (Web
 * Animations), que o navegador roda fora da thread principal: fica liso mesmo
 * com o app carregando por baixo. Toque, clique ou qualquer tecla pula.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  ALTURA, ALTURA_CHAPEU, BASE, DURACAO, ESCALA_MOCHI, FAISCAS_POR_GRUPO, LARGURA_NOME, LETRAS, MEIA_LARGURA, PERNA_I,
  MOMENTO_DO_PINGO, PINGO_Y, R, RAIO_O, TOPO, TRACO, Y_MAIS_ALTO, poseEm, type Pose,
} from './roteiro';
import { Mochi } from './Mochi';
import { ChegadaDoMochi } from './ChegadaArte';
import { CHEGADA_DA_EPOCA, PECAS, type TipoChegada } from './chegada';
import { Enfeites, type Aparelho, type Area } from './enfeites/Enfeites';
import { TEMAS } from './enfeites/temas';
import { NasLetras, type FormaDaLetra } from './enfeites/NasLetras';
import { Faixa } from './enfeites/mais';
import { anoDoReveillon, epocaAtual, type Epoca } from './epocas';
import { tocarSomDaIntro } from './som';
import { ehTv } from './aparelho';
import { ehCelularAgora } from './aparelho';
import './intro.css';

const SAIDA_MS = 420;
const APAGAR_MS = 320;
const QUADROS_POR_SEGUNDO = 60;
/** Onde a palavra começa e acaba no palco (o palco tem 1000 de largura, com a palavra no meio). */
const X_NOME = 500 - LARGURA_NOME / 2;

function aparelhoDe(largura: number, altura: number): Aparelho {
  if (ehTv()) return 'tv';
  if (ehCelularAgora()) return 'celular';
  const toque = window.matchMedia?.('(pointer: coarse)').matches;
  return toque && Math.min(largura, altura) >= 600 ? 'tablet' : 'computador';
}

/** Escala e posição do palco para caber na tela, e a área que a cena ocupa (os enfeites ficam fora dela). */
function medirPalco(largura: number, altura: number, aparelho: Aparelho) {
  const emPe = altura > largura * 1.05;
  // A palavra ocupa mais da tela no celular em pé; no computador e na TV sobra lado para os enfeites.
  const fracao = emPe ? 0.88 : aparelho === 'celular' ? 0.62 : aparelho === 'tablet' ? 0.6 : 0.54;
  const alturaDoSalto = BASE - (Y_MAIS_ALTO - R);
  const k = Math.min((fracao * largura) / LARGURA_NOME, ((emPe ? 0.6 : 0.7) * altura) / alturaDoSalto);
  const x = largura / 2 - 500 * k;
  // Linha de base um pouco abaixo do meio; o salto mais alto não pode passar do topo.
  const y = Math.max(altura * (emPe ? 0.58 : 0.62) - BASE * k, altura * 0.03 - (Y_MAIS_ALTO - R) * k);
  /** Borda direita da tela, nas medidas do palco: o Mochi nasce logo depois dela. */
  const xEntrada = (largura - x) / k + MEIA_LARGURA + 40;
  const cena: Area = {
    esq: x + X_NOME * k,
    dir: x + (1000 - X_NOME) * k,
    topo: y + (PINGO_Y - R - ALTURA_CHAPEU) * k,
    base: y + (BASE + 36) * k,
  };
  return { k, x, y, xEntrada, cena, largura, altura, aparelho };
}

type Alvo = { sel: string; quadro: (p: Pose) => Keyframe };
const n2 = (v: number) => Math.round(v * 100) / 100;
const E = ESCALA_MOCHI;
const rad = Math.PI / 180;

/** Mãozinhas: a esquerda acena no fim (sobe num arco e balança); as duas saem para os lados no susto. */
function mao(p: Pose, lado: 'e' | 'd'): Keyframe {
  const s = lado === 'e' ? -1 : 1;
  let dx = s * 10 * p.rosto.maos;
  let dy = -14 * p.rosto.maos;
  let giro = s * 25 * p.rosto.maos;
  if (lado === 'e' && p.rosto.aceno > 0) {
    // Ombro em (28, 80) no desenho; braço de 28; o aceno balança o ângulo.
    const ang = (35 + p.rosto.acenoGiro) * rad;
    const alvoX = 28 - 28 * Math.sin(ang) - 22;
    const alvoY = 80 - 28 * Math.cos(ang) - 90;
    dx = alvoX * p.rosto.aceno;
    dy = alvoY * p.rosto.aceno;
    giro = -(20 + p.rosto.acenoGiro) * p.rosto.aceno;
  }
  return { transform: `translate(${n2(dx * E)}px, ${n2(dy * E)}px) rotate(${n2(giro)}deg)` };
}

const ALVOS: Alvo[] = [
  { sel: 'ion', quadro: (p) => ({ transform: `translate(${n2(p.ion.x)}px, ${n2(p.ion.y)}px) scale(${n2(Math.max(0.001, p.ion.escala))})`, opacity: n2(p.ion.forca) }) },
  { sel: 'forma', quadro: (p) => ({ transform: `rotate(${n2(p.ion.eixo)}deg) scale(${n2(p.ion.longo)}, ${n2(p.ion.cruzado)}) rotate(${n2(-p.ion.eixo)}deg)` }) },
  { sel: 'giro', quadro: (p) => ({ transform: `rotate(${n2(p.ion.giro)}deg)` }) },
  { sel: 'olhar', quadro: (p) => ({ transform: `translate(${n2(p.rosto.x * E)}px, ${n2(p.rosto.y * E)}px)` }) },
  { sel: 'olho-e', quadro: (p) => ({ transform: `scale(${n2(p.rosto.olhoE)}, ${n2(p.rosto.olhoE * p.rosto.piscar)})`, opacity: n2(p.rosto.ponto) }) },
  { sel: 'olho-d', quadro: (p) => ({ transform: `scale(${n2(p.rosto.olhoD)}, ${n2(p.rosto.olhoD * p.rosto.piscar)})`, opacity: n2(p.rosto.ponto) }) },
  { sel: 'olhos-felizes', quadro: (p) => ({ opacity: n2(p.rosto.felizes) }) },
  { sel: 'olhos-bravos', quadro: (p) => ({ opacity: n2(p.rosto.bravos) }) },
  { sel: 'olhos-rindo', quadro: (p) => ({ opacity: n2(p.rosto.rindo) }) },
  { sel: 'olhos-tontos', quadro: (p) => ({ opacity: n2(p.rosto.tontos) }) },
  { sel: 'exclama', quadro: (p) => ({ transform: `translateY(${n2((1 - Math.min(1, p.rosto.exclama)) * 14)}px) scale(${n2(Math.max(0.001, p.rosto.exclama))})`, opacity: n2(Math.min(1, p.rosto.exclama * 3)) }) },
  { sel: 'mao-e', quadro: (p) => mao(p, 'e') },
  { sel: 'mao-d', quadro: (p) => mao(p, 'd') },
  { sel: 'brilho', quadro: (p) => ({ opacity: n2(p.rosto.brilho) }) },
  { sel: 'luz', quadro: (p) => ({ transform: `translate(${n2(p.luz.x)}px, ${BASE}px) scale(${n2(p.luz.escala)})`, opacity: n2(p.luz.forca) }) },
  { sel: 'pulso', quadro: (p) => ({ transform: `scale(${n2(p.pulso.escala)})`, opacity: n2(p.pulso.forca) }) },
  ...(['v', 'i0', 's', 'o2', 'n'] as const).map((l) => ({
    sel: l,
    quadro: (p: Pose) => ({ transform: `translateY(${n2(p.letras[l].dy)}px) scale(${n2(p.letras[l].sx)}, ${n2(p.letras[l].sy)})` }),
  })),
  { sel: 'i', quadro: (p) => ({ transform: `rotate(${n2(p.i.inclina)}deg) scaleX(${n2(p.i.largura)})` }) },
  { sel: 'i-perna', quadro: (p) => ({ transform: `scaleY(${n2(p.i.perna)})` }) },
  { sel: 'i-tampa', quadro: (p) => ({ transform: `translateY(${n2(PERNA_I * (1 - p.i.perna))}px)` }) },
  ...FAISCAS_POR_GRUPO.flatMap((n, g) => Array.from({ length: n }, (_, k) => ({
    sel: `faisca-${g}-${k}`,
    quadro: (p: Pose) => {
      const f = p.faiscas[g][k];
      return { transform: `translate(${n2(f.x)}px, ${n2(f.y)}px) rotate(${n2(f.giro)}deg) scale(${n2(Math.max(0.001, f.escala))})`, opacity: n2(f.forca) };
    },
  }))),
];

/** As peças da chegada da época (presente, balão...): posição, giro, escala e força. */
function alvosDaChegada(tipo: TipoChegada): Alvo[] {
  return PECAS[tipo].map((nome) => ({
    sel: `ch-${nome}`,
    quadro: (p: Pose) => {
      const c = p.chegada[nome];
      return { transform: `translate(${n2(c.x)}px, ${n2(c.y)}px) rotate(${n2(c.giro)}deg) scale(${n2(c.sx) || 0.001}, ${n2(c.sy) || 0.001})`, opacity: n2(c.forca) };
    },
  }));
}

/**
 * O brilho de cada época: a forma das faíscas que saem das batidas (estrela,
 * floco, coração, confete, pétala...), as cores delas e a cor da luz do pingo.
 */
type Brilho = { forma: string; cores: string[]; luz: string; raios: string };
const ESTRELA = 'M10 0C11 7 13 9 20 10 13 11 11 13 10 20 9 13 7 11 0 10 7 9 9 7 10 0Z';
const FLOCO = 'M9 0h2v6.3l3.6-2.1 1 1.7L12 8l3.6 2-1 1.8L11 9.7V20H9V9.7l-3.6 2.1-1-1.8L8 8 4.4 5.9l1-1.7L9 6.3Z';
const CORACAO = 'M10 18C3 13 0 9.5 0 6A5 5 0 0 1 10 3.6 5 5 0 0 1 20 6c0 3.5-3 7-10 12Z';
const CONFETE = 'M3 6h14v8H3Z';
const PETALA = 'M10 0C15 5 15 14 10 20 5 14 5 5 10 0Z';
const BRILHOS: Record<Epoca, Brilho> = {
  padrao: { forma: ESTRELA, cores: ['#fff6d0', '#e4dcff'], luz: 'rgba(196, 181, 253, 0.55)', raios: 'rgba(221, 214, 254, 0.16)' },
  natal: { forma: FLOCO, cores: ['#ffffff', '#cfe8ff', '#ffd6dc'], luz: 'rgba(255, 214, 120, 0.5)', raios: 'rgba(255, 236, 190, 0.16)' },
  'ano-novo': { forma: ESTRELA, cores: ['#fff1b8', '#f4c542', '#ffffff'], luz: 'rgba(244, 197, 66, 0.55)', raios: 'rgba(255, 228, 150, 0.2)' },
  carnaval: { forma: CONFETE, cores: ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#22c55e'], luz: 'rgba(236, 72, 153, 0.5)', raios: 'rgba(250, 204, 21, 0.14)' },
  pascoa: { forma: PETALA, cores: ['#fbcfe8', '#fde68a', '#bae6fd', '#ddd6fe'], luz: 'rgba(233, 213, 255, 0.55)', raios: 'rgba(253, 230, 138, 0.14)' },
  maes: { forma: PETALA, cores: ['#f9a8d4', '#fda4af', '#fde68a', '#f0abfc'], luz: 'rgba(249, 168, 212, 0.55)', raios: 'rgba(253, 164, 175, 0.15)' },
  namorados: { forma: CORACAO, cores: ['#ff4d6d', '#ff8fab', '#ffd1dc'], luz: 'rgba(255, 77, 109, 0.5)', raios: 'rgba(255, 143, 171, 0.15)' },
  junina: { forma: ESTRELA, cores: ['#fde68a', '#fb923c', '#facc15'], luz: 'rgba(251, 146, 60, 0.5)', raios: 'rgba(253, 230, 138, 0.15)' },
  pais: { forma: ESTRELA, cores: ['#fde68a', '#bfdbfe', '#ffffff'], luz: 'rgba(96, 165, 250, 0.5)', raios: 'rgba(191, 219, 254, 0.15)' },
  criancas: { forma: CONFETE, cores: ['#ef4444', '#facc15', '#38bdf8', '#22c55e', '#a855f7', '#f97316'], luz: 'rgba(56, 189, 248, 0.5)', raios: 'rgba(250, 204, 21, 0.14)' },
  halloween: { forma: ESTRELA, cores: ['#fb923c', '#a3e635', '#c4b5fd'], luz: 'rgba(249, 115, 22, 0.5)', raios: 'rgba(163, 230, 53, 0.12)' },
};

/** Cria as animações de todas as peças (cena e reflexo). */
function animar(raiz: HTMLElement, xEntrada: number, epoca: Epoca): Animation[] {
  const total = Math.round(DURACAO * QUADROS_POR_SEGUNDO);
  const poses: Pose[] = [];
  for (let q = 0; q <= total; q++) poses.push(poseEm((q / total) * DURACAO, xEntrada, epoca));
  const anims: Animation[] = [];
  for (const alvo of [...ALVOS, ...alvosDaChegada(CHEGADA_DA_EPOCA[epoca])]) {
    const quadros = poses.map(alvo.quadro);
    raiz.querySelectorAll<HTMLElement>(`[data-p="${alvo.sel}"]`).forEach((el) => {
      anims.push(el.animate(quadros, { duration: DURACAO * 1000, fill: 'forwards', easing: 'linear' }));
    });
  }
  return anims;
}

/* ───────────── as letras, com volume ───────────── */

/** Profundidade das letras (a "lateral" escura aparece embaixo e à direita). */
const FUNDO: [number, number][] = [[1.1, 2.7], [2.2, 5.4], [3.2, 8]];

/** Tinta das letras: degradê violeta (como o anel da marca), lateral escura, reflexo e grão. */
function Tintas({ id, x0, largura, acima = 0 }: { id: string; x0: number; largura: number; acima?: number }) {
  return (
    <>
      <linearGradient id={`${id}-face`} x1="0" y1={TOPO - TRACO / 2} x2="0" y2={BASE + TRACO / 2} gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#f5efff" />
        <stop offset="0.28" stopColor="#c9b8ff" />
        <stop offset="0.62" stopColor="#9061f9" />
        <stop offset="1" stopColor="#6425d6" />
      </linearGradient>
      <linearGradient id={`${id}-lado`} x1="0" y1={TOPO} x2="0" y2={BASE + 10} gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#5b21b6" />
        <stop offset="1" stopColor="#2a0f63" />
      </linearGradient>
      <linearGradient id={`${id}-reflexo`} x1="0" y1={TOPO - TRACO / 2} x2="0" y2={TOPO + 70} gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      {/* Grão fininho, como um brinquedo de vinil fosco. */}
      <filter id={`${id}-grao`} filterUnits="userSpaceOnUse" x={x0} y={TOPO - TRACO - acima} width={largura} height={ALTURA + 2 * TRACO + acima}>
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" />
        <feColorMatrix type="matrix" values="0 0 0 0.9 0  0 0 0 0.9 0  0 0 0 0.9 0  0 0 0 0 1" />
        <feComposite in2="SourceAlpha" operator="in" />
      </filter>
    </>
  );
}

/** Uma letra em SVG, na caixa dela, com a origem do transform no pé (linha de base). */
function Letra({ nome, x0, x1, pe, prefixo, d, simples, forma, epoca, semente, acima = 0 }: {
  nome: string; x0: number; x1: number; pe: number; prefixo: string; d: string; simples?: boolean; forma: FormaDaLetra; epoca: Epoca; semente: number;
  /** Espaço a mais acima do traço (o pingo do "i" parado). */
  acima?: number;
}) {
  const id = `${prefixo}-${nome}`;
  const enfeite = TEMAS[epoca].letras;
  const topo = TOPO - 22 - acima;
  const alto = BASE - topo + 30;
  const largura = x1 - x0;
  return (
    <div className="intro-letra" data-p={nome}
      style={{ left: x0, top: topo, width: largura, height: alto, transformOrigin: `${pe - x0}px ${BASE - topo}px` }}>
      <svg width={largura} height={alto} viewBox={`${x0} ${topo} ${largura} ${alto}`} fill="none" aria-hidden="true">
        <defs><Tintas id={id} x0={x0} largura={largura} acima={acima} /></defs>
        <g strokeWidth={TRACO} strokeLinecap="round" strokeLinejoin="round">
          {FUNDO.map(([dx, dy]) => <path key={dy} d={d} stroke={`url(#${id}-lado)`} transform={`translate(${dx} ${dy})`} />)}
          <path d={d} stroke={`url(#${id}-face)`} />
          {!simples && <path d={d} stroke="#808080" filter={`url(#${id}-grao)`} className="intro-letra-grao" />}
          {/* Brilho de cima (luz vindo do alto, à esquerda) e a borda de baixo mais escura. */}
          <path d={d} stroke={`url(#${id}-reflexo)`} strokeWidth={9} transform="translate(-3 -6)" />
          <path d={d} stroke="#2a0f63" strokeOpacity={0.18} strokeWidth={6} transform="translate(2 10)" />
        </g>
        {enfeite && <NasLetras tipo={enfeite.tipo} cores={enfeite.cores} forma={forma} semente={semente} id={`${id}-enf`} />}
      </svg>
    </div>
  );
}

/** Centro do pingo do "i" parado (o da esquerda): um traço acima da perna. */
const PINGO_I0 = TOPO - 20 - TRACO / 2;

/**
 * O "s" como caminho: a curva de cima (de cima à direita, por cima e pela
 * esquerda até o meio) e a de baixo (do meio, pela direita, até embaixo à esquerda).
 */
function caminhoS(cx: number, w: number, alto: number, baixo: number): string {
  const a = (baixo - alto) / 4;
  const p = (cy: number, ang: number) => `${(cx + w * Math.cos(ang * rad)).toFixed(2)} ${(cy - a * Math.sin(ang * rad)).toFixed(2)}`;
  const meio = alto + 2 * a;
  return `M${p(alto + a, 25)} A${w} ${a} 0 1 0 ${cx} ${meio} A${w} ${a} 0 1 1 ${p(alto + 3 * a, -155)}`;
}

/** Círculo como caminho (o "o"), para a mesma tinta das outras letras. */
const anel = (cx: number, cy: number, r: number) => `M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** O "i" em três peças (pé, perna, tampa) para amassar sem achatar as pontas redondas. */
function PecasDoI({ classe, estilo }: { classe: string; estilo?: CSSProperties }) {
  const esq = LETRAS.i - TRACO / 2;
  return (
    <div className={classe} style={estilo}>
      <div className="intro-i-pe" style={{ left: esq, top: BASE - TRACO }} />
      <div className="intro-i-perna" data-p="i-perna" style={{ left: esq, top: TOPO + TRACO / 2, height: PERNA_I }} />
      <div className="intro-i-tampa" data-p="i-tampa" style={{ left: esq, top: TOPO }} />
    </div>
  );
}

/** A cena inteira: letras, o Mochi e a luz dele. Desenhada duas vezes (a segunda é o reflexo no chão). */
function Cena({ prefixo, epoca, simples }: { prefixo: string; epoca: Epoca; simples?: boolean }) {
  const meio = (BASE + TOPO) / 2;
  const { v, n, i0, s } = LETRAS;
  const alto = TOPO + TRACO / 2;
  const baixo = BASE - TRACO / 2;
  return (
    <>
      {!simples && (
        <div className="intro-clarao" aria-hidden="true"
          style={{ left: LETRAS.i - 420, top: PINGO_Y - 300, '--luz': BRILHOS[epoca].luz, '--raios': BRILHOS[epoca].raios, '--quando': `${MOMENTO_DO_PINGO}s` } as CSSProperties}>
          <div className="intro-raios" />
        </div>
      )}
      <div className="intro-luz" data-p="luz" />
      <Letra nome="v" prefixo={prefixo} simples={simples} epoca={epoca} semente={2} x0={v.esq - 30} x1={v.dir + 30} pe={v.meio}
        d={`M${v.esq} ${alto} L${v.meio} ${baixo} L${v.dir} ${alto}`} forma={{ tipo: 'v', esq: v.esq, meio: v.meio, dir: v.dir, alto, baixo }} />
      <Letra nome="i0" prefixo={prefixo} simples={simples} epoca={epoca} semente={4} x0={i0 - 30} x1={i0 + 30} pe={i0} acima={44}
        d={`M${i0} ${alto} V${baixo} M${i0} ${PINGO_I0} h0.01`} forma={{ tipo: 'i', x: i0, alto, baixo, pingo: PINGO_I0 }} />
      <Letra nome="s" prefixo={prefixo} simples={simples} epoca={epoca} semente={5} x0={s.cx - s.meia - 30} x1={s.cx + s.meia + 30} pe={s.cx}
        d={caminhoS(s.cx, s.meia, alto, baixo)} forma={{ tipo: 's', cx: s.cx, meia: s.meia, alto, baixo }} />
      <Letra nome="o2" prefixo={prefixo} simples={simples} epoca={epoca} semente={8} x0={LETRAS.o2 - 100} x1={LETRAS.o2 + 100} pe={LETRAS.o2}
        d={anel(LETRAS.o2, meio, RAIO_O)} forma={{ tipo: 'anel', cx: LETRAS.o2, cy: meio, r: RAIO_O }} />
      <Letra nome="n" prefixo={prefixo} simples={simples} epoca={epoca} semente={11} x0={n.perna - 30} x1={n.perna + 2 * n.raio + 30} pe={n.perna + n.raio}
        d={`M${n.perna} ${alto} V${baixo} M${n.perna} ${baixo} V${alto + n.raio} A${n.raio} ${n.raio} 0 0 1 ${n.perna + 2 * n.raio} ${alto + n.raio} V${baixo}`}
        forma={{ tipo: 'n', perna: n.perna, raio: n.raio, alto, baixo }} />
      <div className="intro-i" data-p="i" style={{ transformOrigin: `${LETRAS.i}px ${BASE}px` }}>
        {FUNDO.map(([dx, dy]) => <PecasDoI key={dy} classe="intro-i-lado" estilo={{ transform: `translate(${dx}px, ${dy}px)` }} />)}
        <PecasDoI classe={`intro-i-face ${simples ? 'simples' : ''}`} />
      </div>
      <div className="intro-pulso" data-p="pulso"
        style={{ left: LETRAS.i - MEIA_LARGURA, top: PINGO_Y - R, width: 2 * MEIA_LARGURA, height: 2 * R, borderColor: BRILHOS[epoca].cores[0] }} />
      <ChegadaDoMochi tipo={CHEGADA_DA_EPOCA[epoca]} frente={false} />
      <div className="intro-ion" data-p="ion">
        <div className="intro-ion-brilho" data-p="brilho" />
        <div className="intro-ion-forma" data-p="forma">
          <div className="intro-ion-giro" data-p="giro"><Mochi epoca={epoca} escala={E} /></div>
        </div>
      </div>
      <ChegadaDoMochi tipo={CHEGADA_DA_EPOCA[epoca]} frente />
      {!simples && FAISCAS_POR_GRUPO.map((qtd, g) => Array.from({ length: qtd }, (_, k) => (
        <div key={`${g}-${k}`} className={`intro-faisca intro-faisca-${g}`} data-p={`faisca-${g}-${k}`}
          style={{ '--cor': BRILHOS[epoca].cores[(k + g) % BRILHOS[epoca].cores.length] } as CSSProperties}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d={BRILHOS[epoca].forma} /></svg>
        </div>
      )))}
    </>
  );
}

type Props = {
  /** `pulou`: a pessoa tocou para pular (senão, a intro chegou ao fim). */
  aoAcabar: (pulou: boolean) => void;
  /** Época dos enfeites, do chapéu e do som (padrão: a de hoje). */
  epoca?: Epoca;
  /** No fim, fica na marca pronta (sem sumir): quem chamou troca de página por baixo. */
  segurarNoFim?: boolean;
  /** Só para a folha de quadros: congela no tempo dado e entrega o controle do relógio. */
  quadro?: (ir: (t: number) => void) => void;
};

export function IntroVision({ aoAcabar, epoca: epocaPedida, segurarNoFim, quadro }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  /** Saindo: no fim da animação, ou porque a pessoa pulou. */
  const [saindo, setSaindo] = useState<false | 'fim' | 'pulou'>(false);
  const [epoca] = useState<Epoca>(() => epocaPedida ?? epocaAtual());
  const [palco] = useState(() => {
    const w = window.innerWidth, h = window.innerHeight;
    return medirPalco(w, h, aparelhoDe(w, h));
  });
  // Na TV, sem o reflexo no chão: metade das peças para o aparelho animar.
  const comReflexo = palco.aparelho !== 'tv';
  const acabar = useRef(aoAcabar);
  useEffect(() => { acabar.current = aoAcabar; }, [aoAcabar]);
  const pararSom = useRef<(imediato?: boolean) => void>(() => {});

  useLayoutEffect(() => {
    const el = raiz.current;
    // TV antiga (pacote legacy): o el.animate de lá não tem `.finished` e a animação travaria a
    // tela de entrada. Pula direto para o app.
    if (!el || typeof el.animate !== 'function') { acabar.current(false); return; }
    const anims = animar(el, palco.xEntrada, epoca);
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let fim = 0;
    const noFim = () => setSaindo((s) => s || 'fim');
    if (quadro) {
      anims.forEach((a) => a.pause());
      quadro((t) => anims.forEach((a) => { a.currentTime = t * 1000; }));
    } else if (reduzir) {
      // Sem movimento: a marca pronta um instante, e sai.
      anims.forEach((a) => { a.pause(); a.currentTime = DURACAO * 1000; });
      fim = window.setTimeout(noFim, 1100);
    } else {
      pararSom.current = tocarSomDaIntro(epoca);
      anims[0]?.finished.then(noFim, () => {});
    }
    return () => { window.clearTimeout(fim); anims.forEach((a) => a.cancel()); pararSom.current(true); };
  }, [palco, quadro, epoca]);

  // Pular com qualquer tecla (na TV, o OK ou o voltar): a tecla fica só com a intro, não chega no app.
  useEffect(() => {
    if (quadro) return;
    const pular = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSaindo((s) => s || 'pulou');
    };
    window.addEventListener('keydown', pular, true);
    return () => window.removeEventListener('keydown', pular, true);
  }, [quadro]);

  useEffect(() => {
    if (!saindo) return;
    pararSom.current();
    // Trocando de perfil: a cena apaga para o fundo da página (que recarrega logo depois), sem mostrar a tela de antes.
    const t = window.setTimeout(() => acabar.current(saindo === 'pulou'), segurarNoFim ? APAGAR_MS : SAIDA_MS);
    return () => window.clearTimeout(t);
  }, [saindo, segurarNoFim]);


  const tema = TEMAS[epoca];
  const faixa = tema.faixa && (() => {
    const { largura: w, altura: h, cena } = palco;
    const longo = tema.faixa!.texto.length > 16;
    const larg = Math.min(w * 0.92, Math.max(300, (cena.dir - cena.esq) * (longo ? 0.86 : 0.7)));
    const alto = (larg * 130) / 600;
    const embaixo = h - cena.base;
    const top = embaixo >= alto * 1.1 ? cena.base + (embaixo - alto) * 0.42 : h - alto - 6;
    return { left: w / 2 - larg / 2, top, width: larg, height: alto, animationDelay: `${MOMENTO_DO_PINGO}s` };
  })();
  const estiloRaiz = { background: tema.fundo, '--chao': tema.chao ?? 'rgba(139, 92, 246, 0.22)' } as CSSProperties;
  const estiloPalco = { transform: `translate(${palco.x}px, ${palco.y}px) scale(${palco.k})` };
  return createPortal(
    <div ref={raiz} className={`intro-vision intro-${palco.aparelho} ${saindo ? (segurarNoFim ? 'apagando' : 'saindo') : ''} ${quadro ? 'parada' : ''}`}
      style={estiloRaiz} onClick={() => setSaindo((s) => s || 'pulou')} role="presentation" aria-label="Vision" data-epoca={epoca}>
      <Enfeites epoca={epoca} largura={palco.largura} altura={palco.altura} aparelho={palco.aparelho} cena={palco.cena} />
      <div className="intro-palco" style={estiloPalco}>
        <div className="intro-chao" />
        {comReflexo && (
          <div className="intro-reflexo" aria-hidden="true">
            <div className="intro-reflexo-cena"><Cena prefixo="rf" epoca={epoca} simples /></div>
          </div>
        )}
        <Cena prefixo="ct" epoca={epoca} simples={palco.aparelho === 'tv'} />
        {palco.aparelho !== 'tv' && (
          <div className="intro-varredura" aria-hidden="true"
            style={{ left: X_NOME - 40, top: TOPO - 40, width: 1000 - 2 * X_NOME + 80, height: ALTURA + 80, '--quando': `${MOMENTO_DO_PINGO + 0.25}s` } as CSSProperties} />
        )}
      </div>
      {tema.faixa && faixa && (
        <div className="intro-faixa" style={faixa}>
          <Faixa texto={tema.faixa.texto.replace('{ano}', String(anoDoReveillon()))} cores={tema.faixa.cores} atraso={MOMENTO_DO_PINGO} />
        </div>
      )}
    </div>,
    document.body,
  );
}

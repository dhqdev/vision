/**
 * O que cada época põe na tela: fundo, varal no alto, pendentes nos lados,
 * desenhos nos cantos, partículas, extras (fogos, lua, teias) e o acessório
 * do mascote.
 */
import type { ReactNode } from 'react';
import type { Epoca } from '../epocas';
import type { TipoNasLetras } from './NasLetras';
import {
  Abobora, ArvoreDeNatal, Blocos, Buque, CataVento, CestaDeOvos, Coelho, Fogueira, Milho, Pandeiro, Plumas,
  PresenteGravata, Presentes, Trofeu,
} from './arte';

export type TipoVaral = 'lampadas' | 'bandeirinhas' | 'flamulas' | 'coracoes' | 'estrelas' | 'flores';
export type TipoPendente = 'bolas' | 'estrelas' | 'globo' | 'mascaras' | 'lanternas' | 'morcegos' | 'aranhas' | 'ovos' | 'coracoes' | 'serpentinas' | 'flores';
export type TipoChao = 'neve' | 'cidade' | 'confete' | 'nevoa' | 'jardim';
export type TipoPassante = 'treno' | 'bruxa' | 'fantasmas' | 'borboletas' | 'pipa' | 'aviao' | 'balao-junino' | 'cartas' | 'estrela-cadente' | 'canhao-confete' | 'foguetes';
export type TipoParticula = 'neve' | 'confete' | 'petalas' | 'coracoes' | 'brasas' | 'bolhas' | 'brilhos' | 'vagalumes' | 'poeira' | 'ouro';

export type Tema = {
  /** Fundo da tela inteira (por baixo de tudo). */
  fundo: string;
  /** Cor do brilho no chão, embaixo das letras. */
  chao?: string;
  varal?: { tipo: TipoVaral; cores: string[]; fileiras?: 1 | 2 };
  pendentes?: { tipo: TipoPendente; cores: string[]; mistura?: TipoPendente };
  /** Balões subindo dos lados. */
  baloes?: { cores: string[]; coracao?: boolean };
  cantos?: [ReactNode, ReactNode];
  /** Grama na frente dos cantos (Páscoa). */
  grama?: boolean;
  particulas?: { tipo: TipoParticula; cores?: string[] };
  fogos?: boolean;
  lua?: boolean;
  teias?: boolean;
  morcegosVoando?: boolean;
  orbitas?: boolean;
  /** Estrelinhas paradas piscando em volta da palavra (cores). */
  estrelas?: string[];
  /** Luzes grandes e desfocadas flutuando ao fundo (cores). */
  bokeh?: string[];
  /** Faixa com a mensagem, quando o Mochi vira o pingo ({ano} vira o ano novo). Cores: claro, meio, escuro. */
  faixa?: { texto: string; cores: [string, string, string] };
  /** Enfeite em cima das letras (neve, gosma, flores...). */
  letras?: { tipo: TipoNasLetras; cores?: string[] };
  /** O chão, embaixo de tudo. */
  chaoDe?: TipoChao;
  /** O que passa pela tela durante a intro. */
  passantes?: TipoPassante[];
  /** Flocos de neve desenhados no meio da neve. */
  flocos?: boolean;
};

const CEU = 'linear-gradient(170deg, #15103b, #08061c 70%)';

export const TEMAS: Record<Epoca, Tema> = {
  padrao: {
    fundo: `radial-gradient(60% 50% at 50% 58%, rgba(124, 58, 237, 0.26), transparent 72%),
      radial-gradient(60% 50% at 12% 92%, rgba(76, 29, 149, 0.32), transparent 70%),
      radial-gradient(55% 45% at 90% 8%, rgba(167, 139, 250, 0.14), transparent 70%), ${CEU}`,
    particulas: { tipo: 'poeira' },
    orbitas: true,
    estrelas: ['#ede9fe', '#c4b5fd', '#fff6d0'],
    passantes: ['estrela-cadente'],
    bokeh: ['rgba(167, 139, 250, 0.55)', 'rgba(124, 58, 237, 0.5)', 'rgba(221, 214, 254, 0.35)'],
  },
  natal: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(124, 58, 237, 0.24), transparent 72%),
      radial-gradient(45% 40% at 8% 100%, rgba(239, 35, 60, 0.22), transparent 70%),
      radial-gradient(45% 40% at 92% 100%, rgba(16, 185, 129, 0.16), transparent 70%),
      radial-gradient(60% 40% at 50% 0%, rgba(244, 197, 66, 0.10), transparent 70%), linear-gradient(170deg, #121a40, #070818 70%)`,
    varal: { tipo: 'lampadas', cores: ['vermelho', 'dourado', 'verde', 'azul', 'violeta'] },
    pendentes: { tipo: 'bolas', cores: ['vermelho', 'dourado', 'violeta', 'verde', 'azul'], mistura: 'estrelas' },
    cantos: [<ArvoreDeNatal key="a" />, <Presentes key="p" />],
    particulas: { tipo: 'neve' },
    flocos: true,
    faixa: { texto: 'Feliz Natal!', cores: ['#ff8fa3', '#e11d48', '#7f1d1d'] },
    letras: { tipo: 'neve' },
    chaoDe: 'neve',
    passantes: ['treno'],
  },
  'ano-novo': {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(124, 58, 237, 0.22), transparent 72%),
      radial-gradient(50% 40% at 50% 0%, rgba(244, 197, 66, 0.14), transparent 70%), linear-gradient(170deg, #0f0f2e, #050512 70%)`,
    chao: 'rgba(244, 197, 66, 0.16)',
    varal: { tipo: 'estrelas', cores: ['dourado', 'prata'] },
    pendentes: { tipo: 'estrelas', cores: ['dourado', 'prata'], mistura: 'globo' },
    particulas: { tipo: 'ouro' },
    fogos: true,
    faixa: { texto: 'Feliz {ano}!', cores: ['#fff1b8', '#e8b422', '#8a5a00'] },
    letras: { tipo: 'ouro' },
    chaoDe: 'cidade',
    passantes: ['foguetes'],
  },
  carnaval: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(168, 85, 247, 0.28), transparent 72%),
      radial-gradient(45% 45% at 5% 95%, rgba(236, 72, 153, 0.28), transparent 70%),
      radial-gradient(45% 45% at 95% 95%, rgba(250, 204, 21, 0.16), transparent 70%), linear-gradient(170deg, #2a0a3d, #0c0418 70%)`,
    varal: { tipo: 'flamulas', cores: ['rosa', 'amarelo', 'turquesa', 'violeta', 'laranja', 'verde'], fileiras: 2 },
    pendentes: { tipo: 'mascaras', cores: ['rosa', 'dourado', 'turquesa', 'violeta'], mistura: 'serpentinas' },
    cantos: [<Pandeiro key="p" />, <Plumas key="l" />],
    particulas: { tipo: 'confete', cores: ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#22c55e'] },
    faixa: { texto: 'Bom Carnaval!', cores: ['#f9a8d4', '#db2777', '#701a75'] },
    letras: { tipo: 'confete' },
    chaoDe: 'confete',
    passantes: ['canhao-confete'],
  },
  pascoa: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(167, 139, 250, 0.28), transparent 72%),
      radial-gradient(45% 40% at 10% 100%, rgba(134, 239, 172, 0.18), transparent 70%),
      radial-gradient(45% 40% at 90% 100%, rgba(253, 164, 175, 0.16), transparent 70%), linear-gradient(170deg, #1d1747, #0b0920 70%)`,
    varal: { tipo: 'flamulas', cores: ['pessego', 'menta', 'ceu', 'lilas', 'amarelo'] },
    pendentes: { tipo: 'ovos', cores: ['rosa', 'ceu', 'menta', 'amarelo', 'lilas'] },
    cantos: [<CestaDeOvos key="c" />, <Coelho key="o" />],
    grama: true,
    particulas: { tipo: 'petalas', cores: ['#fbcfe8', '#fde68a', '#bae6fd', '#ddd6fe'] },
    faixa: { texto: 'Feliz Páscoa!', cores: ['#e9d5ff', '#a78bfa', '#5b21b6'] },
    letras: { tipo: 'flores', cores: ['#fbcfe8', '#fde68a', '#bae6fd', '#ddd6fe'] },
    passantes: ['borboletas'],
  },
  maes: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(236, 72, 153, 0.2), transparent 72%),
      radial-gradient(45% 40% at 8% 100%, rgba(244, 114, 182, 0.2), transparent 70%), linear-gradient(170deg, #2a0f3a, #0d0618 70%)`,
    varal: { tipo: 'flores', cores: ['rosa', 'pessego', 'lilas', 'vermelho'] },
    pendentes: { tipo: 'coracoes', cores: ['rosa', 'vermelho', 'pessego'], mistura: 'flores' },
    cantos: [<Buque key="a" />, <Buque key="b" paleta={['lilas', 'pessego', 'rosa', 'vermelho']} />],
    particulas: { tipo: 'petalas', cores: ['#f9a8d4', '#fda4af', '#fbcfe8', '#f0abfc'] },
    faixa: { texto: 'Feliz Dia das Mães!', cores: ['#fbcfe8', '#ec4899', '#9d174d'] },
    letras: { tipo: 'flores', cores: ['#f472b6', '#fb7185', '#f9a8d4', '#e879f9'] },
    chaoDe: 'jardim',
    passantes: ['borboletas'],
  },
  namorados: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(239, 35, 60, 0.18), transparent 72%),
      radial-gradient(50% 45% at 50% 100%, rgba(236, 72, 153, 0.22), transparent 70%), linear-gradient(170deg, #2b0a2e, #0e0412 70%)`,
    varal: { tipo: 'coracoes', cores: ['vermelho', 'rosa', 'pessego'] },
    baloes: { cores: ['vermelho', 'rosa', 'pessego', 'vermelho'], coracao: true },
    particulas: { tipo: 'coracoes', cores: ['#ef233c', '#ec4899', '#fda4af'] },
    faixa: { texto: 'Feliz Dia dos Namorados!', cores: ['#fda4af', '#e11d48', '#881337'] },
    letras: { tipo: 'coracoes' },
    passantes: ['cartas'],
  },
  junina: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(124, 58, 237, 0.2), transparent 72%),
      radial-gradient(40% 40% at 10% 100%, rgba(249, 115, 22, 0.32), transparent 70%),
      radial-gradient(40% 40% at 90% 100%, rgba(250, 204, 21, 0.16), transparent 70%), linear-gradient(170deg, #161036, #07051a 70%)`,
    chao: 'rgba(249, 115, 22, 0.16)',
    varal: { tipo: 'bandeirinhas', cores: ['vermelho', 'amarelo', 'azul', 'verde', 'laranja', 'rosa'], fileiras: 2 },
    pendentes: { tipo: 'lanternas', cores: ['vermelho', 'amarelo', 'laranja', 'verde'] },
    cantos: [<Fogueira key="f" />, <Milho key="m" />],
    particulas: { tipo: 'brasas' },
    faixa: { texto: 'Arraiá do Vision!', cores: ['#fde68a', '#ea580c', '#7c2d12'] },
    letras: { tipo: 'remendos' },
    passantes: ['balao-junino'],
  },
  pais: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(59, 91, 219, 0.24), transparent 72%),
      radial-gradient(45% 40% at 50% 0%, rgba(244, 197, 66, 0.10), transparent 70%), linear-gradient(170deg, #0d1840, #050a1c 70%)`,
    varal: { tipo: 'flamulas', cores: ['marinho', 'dourado', 'azul'] },
    pendentes: { tipo: 'estrelas', cores: ['dourado', 'azul', 'prata'] },
    cantos: [<PresenteGravata key="g" />, <Trofeu key="t" />],
    particulas: { tipo: 'brilhos', cores: ['#fde68a', '#bfdbfe'] },
    faixa: { texto: 'Feliz Dia dos Pais!', cores: ['#bfdbfe', '#3b5bdb', '#1e2a78'] },
    letras: { tipo: 'estrelas' },
    passantes: ['aviao'],
  },
  criancas: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(124, 58, 237, 0.26), transparent 72%),
      radial-gradient(45% 40% at 5% 100%, rgba(56, 189, 248, 0.2), transparent 70%),
      radial-gradient(45% 40% at 95% 100%, rgba(250, 204, 21, 0.18), transparent 70%), linear-gradient(170deg, #1a1450, #0a0824 70%)`,
    varal: { tipo: 'flamulas', cores: ['vermelho', 'amarelo', 'azul', 'verde', 'laranja', 'violeta'] },
    baloes: { cores: ['vermelho', 'amarelo', 'azul', 'verde', 'laranja', 'rosa'] },
    cantos: [<Blocos key="b" />, <CataVento key="c" />],
    particulas: { tipo: 'bolhas' },
    faixa: { texto: 'Feliz Dia das Crianças!', cores: ['#a5f3fc', '#0ea5e9', '#1e3a8a'] },
    letras: { tipo: 'confete' },
    chaoDe: 'confete',
    passantes: ['pipa', 'aviao', 'canhao-confete'],
  },
  halloween: {
    fundo: `radial-gradient(55% 45% at 50% 60%, rgba(124, 58, 237, 0.26), transparent 72%),
      radial-gradient(45% 40% at 10% 100%, rgba(249, 115, 22, 0.26), transparent 70%),
      radial-gradient(45% 40% at 90% 100%, rgba(249, 115, 22, 0.18), transparent 70%), linear-gradient(170deg, #1b0b33, #07030f 70%)`,
    chao: 'rgba(249, 115, 22, 0.14)',
    varal: { tipo: 'flamulas', cores: ['laranja', 'violeta', 'laranja', 'verde'] },
    pendentes: { tipo: 'morcegos', cores: ['violeta'], mistura: 'aranhas' },
    cantos: [<Abobora key="a" />, <Abobora key="b" olhar={1} />],
    particulas: { tipo: 'vagalumes' },
    lua: true,
    teias: true,
    morcegosVoando: true,
    faixa: { texto: 'Feliz Halloween!', cores: ['#fed7aa', '#f97316', '#7c2d12'] },
    letras: { tipo: 'gosma' },
    chaoDe: 'nevoa',
    passantes: ['bruxa', 'fantasmas'],
  },
};

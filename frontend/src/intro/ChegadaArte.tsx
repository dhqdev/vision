/**
 * Os desenhos da chegada do Mochi (chegada.ts): cada peça é uma camada no
 * palco, posicionada pelo seu ponto de apoio (`ox`, `oy` dentro da caixa) e
 * animada só por transform/opacity.
 */
import type { CSSProperties, ReactNode } from 'react';
import { PECAS, type TipoChegada } from './chegada';

type Desenho = { w: number; h: number; ox?: number; oy?: number; arte: ReactNode };

function Svg({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden="true" focusable="false" style={{ overflow: 'visible', display: 'block' }}>{children}</svg>;
}

/** Luz do "pop": halo macio e uma estrela de quatro pontas. */
function Flash({ cor }: { cor: string }): Desenho {
  return {
    w: 220, h: 220,
    arte: (
      <Svg w={220} h={220}>
        <defs>
          <radialGradient id={`ch-flash-${cor}`}>
            <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
            <stop offset="0.25" stopColor={cor} stopOpacity="0.55" />
            <stop offset="1" stopColor={cor} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={110} cy={110} r={110} fill={`url(#ch-flash-${cor})`} />
        <path d="M110 20 C114 96 124 106 200 110 C124 114 114 124 110 200 C106 124 96 114 20 110 C96 106 106 96 110 20Z" fill="#fff" opacity="0.9" />
        <circle cx={110} cy={110} r={64} fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth={2} />
      </Svg>
    ),
  };
}

const DESENHOS: Record<string, (cor: string) => Desenho> = {
  /* ── estrela cadente ── */
  cauda: () => ({
    w: 520, h: 60, ox: 500, oy: 30,
    arte: (
      <Svg w={520} h={60}>
        <defs>
          <linearGradient id="ch-cauda" x1="0" x2="1">
            <stop offset="0" stopColor="#a78bfa" stopOpacity="0" />
            <stop offset="0.6" stopColor="#c4b5fd" stopOpacity="0.45" />
            <stop offset="1" stopColor="#fff" stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id="ch-cauda2" x1="0" x2="1">
            <stop offset="0.3" stopColor="#fff6d0" stopOpacity="0" />
            <stop offset="1" stopColor="#fff6d0" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path d="M0 30 C200 22 400 14 500 14 A16 16 0 0 1 500 46 C400 46 200 38 0 30Z" fill="url(#ch-cauda)" />
        <path d="M120 30 C300 26 430 24 500 25 A5 5 0 0 1 500 35 C430 36 300 34 120 30Z" fill="url(#ch-cauda2)" />
        {[[380, 12], [300, 44], [230, 20], [420, 50]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={2.2} fill="#fff" opacity={0.8} />)}
      </Svg>
    ),
  }),
  cabeca: () => ({
    w: 120, h: 120,
    arte: (
      <Svg w={120} h={120}>
        <defs><radialGradient id="ch-cabeca"><stop offset="0" stopColor="#fff" /><stop offset="0.3" stopColor="#fff6d0" stopOpacity="0.9" /><stop offset="1" stopColor="#a78bfa" stopOpacity="0" /></radialGradient></defs>
        <circle cx={60} cy={60} r={60} fill="url(#ch-cabeca)" />
        <path d="M60 14 C63 52 68 57 106 60 C68 63 63 68 60 106 C57 68 52 63 14 60 C52 57 57 52 60 14Z" fill="#fff" />
      </Svg>
    ),
  }),

  /* ── presente de paraquedas ── */
  paraquedas: () => ({
    w: 150, h: 110, oy: 55,
    arte: (
      <Svg w={150} h={110}>
        <defs><linearGradient id="ch-pq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff6b7a" /><stop offset="1" stopColor="#b3142a" /></linearGradient></defs>
        <path d="M8 50 C8 12 142 12 142 50 C126 42 110 42 97 50 C86 42 64 42 53 50 C40 42 24 42 8 50Z" fill="url(#ch-pq)" />
        <path d="M53 50 C56 26 66 15 75 13 C84 15 94 26 97 50 C86 42 64 42 53 50Z" fill="#fff" opacity="0.92" />
        <path d="M30 22 C44 14 60 12 72 12" stroke="#fff" strokeOpacity="0.5" strokeWidth={3} strokeLinecap="round" fill="none" />
        <g stroke="#f1e7ff" strokeOpacity="0.8" strokeWidth={1.3}><path d="M10 50 L66 108" /><path d="M53 50 L70 108" /><path d="M97 50 L80 108" /><path d="M140 50 L84 108" /></g>
      </Svg>
    ),
  }),
  caixa: () => ({
    w: 96, h: 64,
    arte: (
      <Svg w={96} h={64}>
        <defs>
          <linearGradient id="ch-caixa" x1="0" x2="1"><stop offset="0" stopColor="#ef233c" /><stop offset="0.65" stopColor="#c81d3a" /><stop offset="1" stopColor="#8d0b22" /></linearGradient>
          <linearGradient id="ch-fita" x1="0" x2="1"><stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#f4c542" /><stop offset="1" stopColor="#a26b00" /></linearGradient>
        </defs>
        <rect x={4} y={2} width={88} height={62} rx={5} fill="url(#ch-caixa)" />
        <rect x={40} y={2} width={16} height={62} fill="url(#ch-fita)" />
        <rect x={4} y={2} width={88} height={7} fill="#000" opacity="0.18" />
        <path d="M10 14 V56" stroke="#fff" strokeOpacity="0.25" strokeWidth={3} strokeLinecap="round" />
      </Svg>
    ),
  }),
  tampa: () => ({
    w: 112, h: 50, oy: 36,
    arte: (
      <Svg w={112} h={50}>
        <defs><linearGradient id="ch-tampa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5a6e" /><stop offset="1" stopColor="#a5112c" /></linearGradient></defs>
        {/* Laço. */}
        <path d="M56 24 C40 4 22 8 30 20 C34 26 46 26 56 24Z" fill="url(#ch-fita)" />
        <path d="M56 24 C72 4 90 8 82 20 C78 26 66 26 56 24Z" fill="url(#ch-fita)" />
        <circle cx={56} cy={24} r={5} fill="#e8b422" />
        <rect x={0} y={26} width={112} height={20} rx={5} fill="url(#ch-tampa)" />
        <rect x={47} y={26} width={18} height={20} fill="url(#ch-fita)" />
        <path d="M6 30 H106" stroke="#fff" strokeOpacity="0.35" strokeWidth={2} strokeLinecap="round" />
      </Svg>
    ),
  }),

  /* ── fogo de artifício ── */
  foguete: () => ({
    w: 26, h: 60,
    arte: (
      <Svg w={26} h={60}>
        <path d="M13 0 L21 16 V44 H5 V16Z" fill="#ffd34d" />
        <path d="M13 0 L21 16 H5Z" fill="#ef4444" />
        <path d="M5 34 L0 48 H5Z M21 34 L26 48 H21Z" fill="#a855f7" />
        <path d="M9 18 V40" stroke="#fff" strokeOpacity="0.55" strokeWidth={2} strokeLinecap="round" />
        <path d="M8 44 Q13 62 18 44Z" fill="#fff6d0" />
      </Svg>
    ),
  }),
  rastro: () => ({
    w: 30, h: 220, oy: 0,
    arte: (
      <Svg w={30} h={220}>
        <defs><linearGradient id="ch-rastro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6d0" /><stop offset="0.3" stopColor="#f4c542" stopOpacity="0.7" /><stop offset="1" stopColor="#f97316" stopOpacity="0" /></linearGradient></defs>
        <path d="M15 0 C22 60 20 140 15 220 C10 140 8 60 15 0Z" fill="url(#ch-rastro)" />
        {[30, 70, 110, 150, 190].map((y, k) => <circle key={y} cx={15 + (k % 2 ? 7 : -7)} cy={y} r={2} fill="#fff3b0" opacity={1 - y / 230} />)}
      </Svg>
    ),
  }),
  estouro: (cor) => ({
    w: 340, h: 340,
    arte: (
      <Svg w={340} h={340}>
        {Array.from({ length: 16 }, (_, k) => {
          const a = (k / 16) * Math.PI * 2;
          const c = cor === 'confete'
            ? ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#22c55e'][k % 6]
            : cor === 'bolha' ? '#e0f2fe' : k % 2 ? '#fff3b0' : '#f4c542';
          const x = 170 + Math.cos(a) * 150, y = 170 + Math.sin(a) * 150;
          const x1 = 170 + Math.cos(a) * 95, y1 = 170 + Math.sin(a) * 95;
          if (cor === 'confete') return <rect key={k} x={x - 6} y={y - 3} width={12} height={6} rx={1.5} fill={c} transform={`rotate(${k * 37} ${x} ${y})`} />;
          if (cor === 'bolha') return <circle key={k} cx={x} cy={y} r={k % 2 ? 5 : 8} fill="none" stroke={c} strokeWidth={2} opacity={0.85} />;
          return (
            <g key={k}>
              <path d={`M${x1} ${y1} L${x} ${y}`} stroke={c} strokeWidth={3} strokeLinecap="round" opacity={0.85} />
              <circle cx={x} cy={y} r={4.5} fill={c} />
            </g>
          );
        })}
        {cor !== 'bolha' && Array.from({ length: 10 }, (_, k) => {
          const a = ((k + 0.5) / 10) * Math.PI * 2;
          return <circle key={`m${k}`} cx={170 + Math.cos(a) * 80} cy={170 + Math.sin(a) * 80} r={3} fill={cor === 'confete' ? '#fff' : '#fff6d0'} />;
        })}
      </Svg>
    ),
  }),

  /* ── canhão de confete ── */
  canhao: () => ({
    w: 90, h: 120, oy: 100,
    arte: (
      <Svg w={90} h={120}>
        <defs>
          <linearGradient id="ch-canhao" x1="0" x2="1"><stop offset="0" stopColor="#f472b6" /><stop offset="0.5" stopColor="#db2777" /><stop offset="1" stopColor="#831843" /></linearGradient>
          <pattern id="ch-canhao-listra" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="12" height="12" fill="url(#ch-canhao)" /><rect width="4" height="12" fill="#facc15" opacity="0.85" /></pattern>
        </defs>
        <path d="M28 104 L18 8 H72 L62 104Z" fill="url(#ch-canhao-listra)" />
        <ellipse cx={45} cy={8} rx={27} ry={7} fill="#3b0764" />
        <ellipse cx={45} cy={8} rx={22} ry={4.6} fill="#1e0533" />
        <rect x={22} y={100} width={46} height={16} rx={5} fill="#facc15" />
        <path d="M26 14 L33 98" stroke="#fff" strokeOpacity="0.35" strokeWidth={4} strokeLinecap="round" />
      </Svg>
    ),
  }),

  /* ── ovo de Páscoa ── */
  'ovo-baixo': () => ({
    w: 92, h: 70, oy: 32,
    arte: (
      <Svg w={92} h={70}>
        <defs>
          <radialGradient id="ch-ovo" cx="0.35" cy="0.2" r="0.95"><stop offset="0" stopColor="#fdf4ff" /><stop offset="0.45" stopColor="#e9d5ff" /><stop offset="1" stopColor="#a78bfa" /></radialGradient>
          <clipPath id="ch-ovo-baixo"><path d="M2 26 L14 16 L26 28 L38 14 L50 28 L62 14 L74 28 L86 16 L92 22 V70 H0Z" /></clipPath>
        </defs>
        <g clipPath="url(#ch-ovo-baixo)">
          <ellipse cx={46} cy={22} rx={44} ry={46} fill="url(#ch-ovo)" />
          <path d="M2 40 Q24 30 46 40 T90 40" stroke="#f9a8d4" strokeWidth={6} fill="none" />
          <path d="M4 52 Q24 44 46 52 T88 52" stroke="#86efac" strokeWidth={4} fill="none" />
          {[16, 34, 58, 76].map((x) => <circle key={x} cx={x} cy={46} r={2.6} fill="#fde68a" />)}
        </g>
      </Svg>
    ),
  }),
  'ovo-cima': () => ({
    w: 92, h: 70, oy: 56,
    arte: (
      <Svg w={92} h={70}>
        <defs><clipPath id="ch-ovo-cima"><path d="M2 50 L14 40 L26 52 L38 38 L50 52 L62 38 L74 52 L86 40 L92 46 V0 H0Z" /></clipPath></defs>
        <g clipPath="url(#ch-ovo-cima)">
          <ellipse cx={46} cy={46} rx={44} ry={46} fill="url(#ch-ovo)" />
          <ellipse cx={46} cy={58} rx={40} ry={44} fill="none" />
          <path d="M6 30 Q26 20 46 30 T86 30" stroke="#93c5fd" strokeWidth={5} fill="none" />
          {[22, 46, 70].map((x) => <circle key={x} cx={x} cy={16} r={3} fill="#f9a8d4" />)}
          <ellipse cx={28} cy={14} rx={7} ry={11} fill="#fff" opacity="0.6" transform="rotate(25 28 14)" />
        </g>
      </Svg>
    ),
  }),

  /* ── flor do Dia das Mães ── */
  caule: () => ({
    w: 70, h: 170, oy: 170,
    arte: (
      <Svg w={70} h={170}>
        <path d="M36 170 C30 120 42 70 34 0" stroke="#16a34a" strokeWidth={6} strokeLinecap="round" fill="none" />
        <path d="M35 110 C18 102 6 104 2 92 C18 86 30 94 35 110Z" fill="#22c55e" />
        <path d="M36 70 C52 62 64 64 68 52 C52 46 40 54 36 70Z" fill="#4ade80" />
      </Svg>
    ),
  }),
  flor: () => ({
    w: 170, h: 170,
    arte: (
      <Svg w={170} h={170}>
        <defs>
          <radialGradient id="ch-petala" cx="0.5" cy="0.9" r="1"><stop offset="0" stopColor="#be185d" /><stop offset="0.45" stopColor="#f472b6" /><stop offset="1" stopColor="#fce7f3" /></radialGradient>
          <radialGradient id="ch-petala2" cx="0.5" cy="0.9" r="1"><stop offset="0" stopColor="#9d174d" /><stop offset="0.5" stopColor="#ec4899" /><stop offset="1" stopColor="#fbcfe8" /></radialGradient>
        </defs>
        {Array.from({ length: 8 }, (_, k) => <ellipse key={k} cx={85} cy={36} rx={22} ry={42} fill="url(#ch-petala2)" transform={`rotate(${k * 45 + 22} 85 85)`} />)}
        {Array.from({ length: 8 }, (_, k) => <ellipse key={`b${k}`} cx={85} cy={46} rx={18} ry={34} fill="url(#ch-petala)" transform={`rotate(${k * 45} 85 85)`} />)}
        <circle cx={85} cy={85} r={22} fill="#fbbf24" />
        {Array.from({ length: 12 }, (_, k) => <circle key={`s${k}`} cx={85 + Math.cos(k) * 12} cy={85 + Math.sin(k) * 12} r={2} fill="#b45309" />)}
      </Svg>
    ),
  }),

  /* ── balões ── */
  balao: (cor) => cor === 'junino'
    ? {
      w: 110, h: 170, oy: 170,
      arte: (
        <Svg w={110} h={170}>
          <defs>
            <clipPath id="ch-bj"><path d="M55 4 C88 4 104 30 104 60 C104 90 84 112 74 124 H36 C26 112 6 90 6 60 C6 30 22 4 55 4Z" /></clipPath>
            <radialGradient id="ch-bj-luz" cx="0.5" cy="0.85" r="0.7"><stop offset="0" stopColor="#fff3b0" stopOpacity="0.85" /><stop offset="1" stopColor="#fff3b0" stopOpacity="0" /></radialGradient>
            <radialGradient id="ch-bj-chama"><stop offset="0" stopColor="#fff7c2" /><stop offset="0.5" stopColor="#fb923c" stopOpacity="0.8" /><stop offset="1" stopColor="#fb923c" stopOpacity="0" /></radialGradient>
          </defs>
          <g clipPath="url(#ch-bj)">
            {['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#ec4899'].map((c, k) => <rect key={c} x={0} y={4 + k * 20.5} width={110} height={21} fill={c} />)}
            <rect x={0} y={0} width={110} height={130} fill="url(#ch-bj-luz)" />
            <path d="M30 4 C22 40 22 90 36 124 M80 4 C88 40 88 90 74 124 M55 4 V124" stroke="#fff" strokeOpacity="0.3" strokeWidth={1.5} fill="none" />
            <ellipse cx={34} cy={34} rx={9} ry={18} fill="#fff" opacity="0.3" />
          </g>
          <path d="M36 124 H74 L70 132 H40Z" fill="#a16207" />
          <circle cx={55} cy={140} r={16} fill="url(#ch-bj-chama)" />
          <path d="M42 132 L50 170 M68 132 L60 170" stroke="#e7d4a8" strokeWidth={1.4} />
        </Svg>
      ),
    }
    : {
      w: 110, h: 170, oy: 170,
      arte: (
        <Svg w={110} h={170}>
          <defs><radialGradient id="ch-coracao" cx="0.32" cy="0.28" r="0.85"><stop offset="0" stopColor="#ffd1dc" /><stop offset="0.4" stopColor="#ff3b5c" /><stop offset="1" stopColor="#9f1239" /></radialGradient></defs>
          <path d="M55 112 C22 90 4 70 4 46 A25 25 0 0 1 55 32 A25 25 0 0 1 106 46 C106 70 88 90 55 112Z" fill="url(#ch-coracao)" />
          <ellipse cx={30} cy={34} rx={8} ry={14} fill="#fff" opacity="0.55" transform="rotate(35 30 34)" />
          <path d="M50 112 l5 -4 5 4 -5 5Z" fill="#9f1239" />
          <path d="M55 117 C48 132 62 144 54 170" stroke="#fecdd3" strokeOpacity="0.9" strokeWidth={1.6} fill="none" />
        </Svg>
      ),
    },

  /* ── avião de papel ── */
  aviao: () => ({
    w: 190, h: 70, ox: 100, oy: 18,
    arte: (
      <Svg w={190} h={70}>
        <path d="M2 26 L188 4 L80 66 Z" fill="#f8fafc" />
        <path d="M2 26 L188 4 L70 36 Z" fill="#e2e8f0" />
        <path d="M70 36 L80 66 L98 44 Z" fill="#cbd5e1" />
        <path d="M2 26 L188 4" stroke="#94a3b8" strokeWidth={1} />
        <path d="M120 30 L130 26 L140 30" stroke="#3b5bdb" strokeWidth={3} fill="none" strokeLinecap="round" />
      </Svg>
    ),
  }),

  /* ── bolha de sabão ── */
  bolha: () => ({
    w: 170, h: 170,
    arte: (
      <Svg w={170} h={170}>
        <defs>
          <radialGradient id="ch-bolha" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0.7" stopColor="#bae6fd" stopOpacity="0.04" />
            <stop offset="0.9" stopColor="#a5f3fc" stopOpacity="0.28" />
            <stop offset="1" stopColor="#f0abfc" stopOpacity="0.6" />
          </radialGradient>
          <linearGradient id="ch-bolha-iris" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0abfc" /><stop offset="0.5" stopColor="#67e8f9" /><stop offset="1" stopColor="#fde68a" /></linearGradient>
        </defs>
        <circle cx={85} cy={85} r={82} fill="url(#ch-bolha)" />
        <circle cx={85} cy={85} r={81} fill="none" stroke="url(#ch-bolha-iris)" strokeWidth={2.4} opacity={0.75} />
        <path d="M34 52 A60 60 0 0 1 72 22" stroke="#fff" strokeWidth={7} strokeLinecap="round" fill="none" opacity={0.75} />
        <circle cx={128} cy={126} r={6} fill="#fff" opacity={0.5} />
      </Svg>
    ),
  }),

  /* ── fumaça e morcegos do Halloween ── */
  fumaca: () => ({
    w: 260, h: 220,
    arte: (
      <Svg w={260} h={220}>
        <defs>
          <radialGradient id="ch-fumaca"><stop offset="0" stopColor="#c4b5fd" stopOpacity="0.85" /><stop offset="0.6" stopColor="#7c3aed" stopOpacity="0.45" /><stop offset="1" stopColor="#4c1d95" stopOpacity="0" /></radialGradient>
          <radialGradient id="ch-fumaca2"><stop offset="0" stopColor="#86efac" stopOpacity="0.5" /><stop offset="1" stopColor="#16a34a" stopOpacity="0" /></radialGradient>
        </defs>
        {[[130, 110, 90], [70, 120, 60], [190, 118, 62], [100, 70, 56], [165, 72, 54], [130, 150, 58]].map(([x, y, r], k) => <circle key={k} cx={x} cy={y} r={r} fill="url(#ch-fumaca)" />)}
        <circle cx={130} cy={110} r={50} fill="url(#ch-fumaca2)" />
      </Svg>
    ),
  }),
  morcego: () => ({
    w: 70, h: 36,
    arte: (
      <Svg w={70} h={36}>
        <path d="M35 14 C30 4 18 0 2 6 C10 10 12 16 10 22 C16 18 22 20 26 26 C28 22 31 20 35 22 C39 20 42 22 44 26 C48 20 54 18 60 22 C58 16 60 10 68 6 C52 0 40 4 35 14Z" fill="#1e0b36" />
        <circle cx={32} cy={14} r={1.4} fill="#fb923c" /><circle cx={38} cy={14} r={1.4} fill="#fb923c" />
      </Svg>
    ),
  }),
};

/** Cor da luz do "pop" de cada chegada. */
const COR_DO_FLASH: Record<TipoChegada, string> = {
  cometa: '#c4b5fd', presente: '#fde68a', foguete: '#f4c542', canhao: '#f9a8d4', ovo: '#e9d5ff', flor: '#f9a8d4',
  'balao-coracao': '#fda4af', 'balao-junino': '#fdba74', aviao: '#bfdbfe', bolha: '#a5f3fc', fumaca: '#a78bfa',
};

/** Aumento de cada peça (os desenhos foram feitos menores que o Mochi). */
const TAMANHO: Record<string, number> = { caixa: 1.45, tampa: 1.45, paraquedas: 1.45, 'ovo-baixo': 1.55, 'ovo-cima': 1.55, canhao: 1.4, aviao: 1.3 };

/** Peças da chegada, na ordem de baixo para cima (o que vem depois fica na frente). */
export function ChegadaDoMochi({ tipo, frente }: { tipo: TipoChegada; frente: boolean }) {
  // Atrás do Mochi: o que ele "usa" (paraquedas, balão, caule, flash). Na frente: o que o esconde (caixa, ovo, bolha, fumaça).
  const NA_FRENTE = new Set(['caixa', 'tampa', 'ovo-baixo', 'bolha', 'fumaca', 'estouro', 'canhao', 'cabeca', 'cauda', 'foguete', 'rastro']);
  const nomes = PECAS[tipo].filter((n) => NA_FRENTE.has(n) === frente);
  return (
    <>
      {nomes.map((nome) => {
        const base = nome.startsWith('morcego') ? 'morcego' : nome;
        const cor = nome === 'flash' ? COR_DO_FLASH[tipo]
          : nome === 'estouro' ? (tipo === 'canhao' ? 'confete' : tipo === 'bolha' ? 'bolha' : 'ouro')
            : nome === 'balao' ? (tipo === 'balao-junino' ? 'junino' : 'coracao') : '';
        const d = base === 'flash' ? Flash({ cor }) : DESENHOS[base](cor);
        const ox = d.ox ?? d.w / 2, oy = d.oy ?? d.h / 2;
        const k = TAMANHO[base] ?? 1;
        const estilo: CSSProperties = { left: -ox, top: -oy, width: d.w, height: d.h, transformOrigin: `${ox}px ${oy}px`, transform: k !== 1 ? `scale(${k})` : undefined };
        return (
          <div key={nome} className="intro-chegada" data-p={`ch-${nome}`} style={{ transformOrigin: '0 0' }}>
            <div className="intro-chegada-peca" style={estilo}>{d.arte}</div>
          </div>
        );
      })}
    </>
  );
}

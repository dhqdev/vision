/**
 * Os enfeites das datas comemorativas desenhados em SVG: o que vai em cima da
 * marca (coroa, plumas, chapéu de palha, capacete...) e cada peça do varal da
 * navegação (lâmpadas, bandeirinhas, ovos, penas, abóboras...).
 */
import { useId, type CSSProperties, type ReactNode, type Ref } from 'react';
import { tom } from './figuras';
import type { Clima, TipoVaral } from './temas';

/** Degradê de cima (claro) para baixo (escuro), na direção da luz de todos os desenhos. */
const Grad = ({ id, c, x2 = 1, y2 = 1 }: { id: string; c: string[]; x2?: number; y2?: number }) => (
  <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>{c.map((k, i) => <stop key={i} offset={i / (c.length - 1)} stopColor={k} />)}</linearGradient>
);
const OURO = ['#fff3c0', '#f4c04a', '#a8701a'];

/** Uma pluma de pé, com a haste clara (tiara de Carnaval, penas de arara). */
const Pluma = ({ id, giro, alt = 25, base = '26 31' }: { id: string; giro: number; alt?: number; base?: string }) => (
  <g transform={`rotate(${giro} ${base})`}>
    <path d={`M26 31C19 ${31 - alt * 0.35} 19.4 ${31 - alt * 0.8} 26 ${31 - alt}C32.6 ${31 - alt * 0.8} 33 ${31 - alt * 0.35} 26 31Z`} fill={`url(#${id})`} />
    <path d={`M26 30V${31 - alt + 3}`} stroke="#fff" strokeOpacity="0.65" strokeWidth="0.9" strokeLinecap="round" />
    <path d={`M26 ${31 - alt * 0.72}l-3.4-2.6M26 ${31 - alt * 0.52}l-4-3M26 ${31 - alt * 0.72}l3.4-2.6M26 ${31 - alt * 0.52}l4-3`} stroke="#000" strokeOpacity="0.18" strokeWidth="0.7" />
    <circle cx="26" cy={31 - alt + 4.4} r="1.9" fill="#fff" opacity="0.55" />
  </g>
);

/** A largura e a altura do enfeite na tela, pela proporção do desenho (em px mesmo: a TV antiga não calcula a altura sozinha). */
export function noTamanho(caixa: string, largura: number): CSSProperties {
  const [, , l, a] = caixa.split(' ').map(Number);
  return { width: largura, height: Math.round((largura * a / l) * 10) / 10 };
}

interface Enfeite {
  /** viewBox e largura na tela (px). */
  caixa: string; largura: number;
  /** Onde fica: torto no canto (padrão), em-pe, largo, flor (canto direito), pulsa, bandeira. */
  classe?: string;
  desenho: (id: string) => ReactNode;
}

export const ENFEITES: Record<Exclude<Clima, 'natal'>, Enfeite> = {
  'ano-novo': {
    caixa: '0 0 38 42', largura: 23,
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}a`} c={['#c79bff', '#8b3fe0', '#4b1693']} /><Grad id={`${i}o`} c={OURO} /><clipPath id={`${i}c`}><path d="M19 7L33 36Q19 41.5 5 36Z" /></clipPath></defs>
        <path d="M19 7L33 36Q19 41.5 5 36Z" fill={`url(#${i}a)`} />
        <g clipPath={`url(#${i}c)`} fill={`url(#${i}o)`}><path d="M4 20L28 8V13L4 26Z" /><path d="M4 31L36 16V22L4 38Z" /><path d="M14 42L36 30V36L22 44Z" /></g>
        <path d="M17.6 12L8.4 33" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M5 36Q19 41.5 33 36" fill="none" stroke={`url(#${i}o)`} strokeWidth="2.6" strokeLinecap="round" />
        <g className="enf-estrela"><path d="M19 0L20.6 4.6L25.4 5.2L21.8 8.2L23 13L19 10.4L15 13L16.2 8.2L12.6 5.2L17.4 4.6Z" fill="#ffe08a" stroke="#fff6d8" strokeWidth="0.7" /></g>
      </>
    ),
  },
  reis: {
    caixa: '0 0 46 34', largura: 27, classe: 'em-pe',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}o`} c={OURO} y2={1} x2={0.4} /></defs>
        <path d="M7 29L4 10.5L14.4 18.4L23 4L31.6 18.4L42 10.5L39 29Q23 33.6 7 29Z" fill={`url(#${i}o)`} stroke="#8a5a12" strokeWidth="0.7" strokeLinejoin="round" />
        <path d="M8.6 24.6Q23 29 37.4 24.6" fill="none" stroke="#fff3c0" strokeWidth="1.2" />
        <path d="M7.6 28.8Q23 33.2 38.4 28.8" fill="none" stroke="#8a5a12" strokeOpacity="0.5" strokeWidth="1.4" />
        {[[4, 9.6], [23, 3.4], [42, 9.6]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.7" fill="#fff0b3" stroke="#b27a1c" strokeWidth="0.6" />)}
        <path d="M23 15.4L26.4 19.8L23 24.2L19.6 19.8Z" fill="#e11d48" /><path d="M23 15.4L24.6 19.8L23 24.2L19.6 19.8Z" fill="#fff" opacity="0.35" />
        <circle cx="13" cy="22.4" r="2.1" fill="#2563eb" /><circle cx="33" cy="22.4" r="2.1" fill="#16a34a" />
        <circle cx="12.4" cy="21.8" r="0.7" fill="#fff" /><circle cx="32.4" cy="21.8" r="0.7" fill="#fff" />
        <g className="enf-pisca"><path d="M35 5L35.8 7.4L38.2 8.2L35.8 9L35 11.4L34.2 9L31.8 8.2L34.2 7.4Z" fill="#fff" /></g>
      </>
    ),
  },
  carnaval: {
    caixa: '0 0 52 38', largura: 34, classe: 'em-pe enf-plumas',
    desenho: (i) => (
      <>
        <defs>
          <Grad id={`${i}1`} c={['#7dffb0', '#16a34a', '#064e2b']} x2={0} /><Grad id={`${i}2`} c={['#fff3a8', '#facc15', '#b8860b']} x2={0} />
          <Grad id={`${i}3`} c={['#ff9ed2', '#ec2d8c', '#8a0f4f']} x2={0} /><Grad id={`${i}4`} c={['#9cc6ff', '#3b82f6', '#12337f']} x2={0} />
          <Grad id={`${i}5`} c={['#dcb3ff', '#a044f0', '#4d1287']} x2={0} /><Grad id={`${i}o`} c={OURO} x2={0} />
        </defs>
        <Pluma id={`${i}1`} giro={-66} alt={22} /><Pluma id={`${i}1`} giro={66} alt={22} />
        <Pluma id={`${i}4`} giro={-44} alt={25} /><Pluma id={`${i}4`} giro={44} alt={25} />
        <Pluma id={`${i}2`} giro={-22} alt={28} /><Pluma id={`${i}5`} giro={22} alt={28} />
        <Pluma id={`${i}3`} giro={0} alt={30} />
        <path d="M11 30Q26 22.4 41 30L39.6 35.4Q26 29 12.4 35.4Z" fill={`url(#${i}o)`} stroke="#8a5a12" strokeWidth="0.6" />
        <circle cx="26" cy="29.4" r="2.6" fill="#22d3ee" stroke="#fff" strokeWidth="0.7" />
        {[[17.4, 31], [34.6, 31]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.6" fill="#f43f5e" stroke="#fff" strokeWidth="0.5" />)}
      </>
    ),
  },
  mulher: {
    caixa: '0 0 36 36', largura: 23, classe: 'flor',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}v`} c={['#e4c8ff', '#a855f7', '#6b21b8']} /></defs>
        <path d="M22 22C27 27 31 28 35 27C33 22 28 20 22 22Z" fill="#2f9e5b" />
        {[0, 72, 144, 216, 288].map((g) => <path key={g} transform={`rotate(${g} 17 16)`} d="M17 16C10 13 9.6 4 17 2.6C24.4 4 24 13 17 16Z" fill={`url(#${i}v)`} stroke="#fff" strokeOpacity="0.35" strokeWidth="0.5" />)}
        {[0, 72, 144, 216, 288].map((g) => <path key={g} transform={`rotate(${g} 17 16)`} d="M17 13V8" stroke="#4c1d95" strokeOpacity="0.55" strokeWidth="0.9" strokeLinecap="round" />)}
        <circle cx="17" cy="16" r="3.6" fill="#f6b928" /><circle cx="16" cy="15" r="1.5" fill="#fff0ae" />
        {[[29, 5], [32.4, 9], [27.6, 9.6], [31.4, 13.6]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2" fill="#ffd84a" stroke="#c99512" strokeWidth="0.4" />)}
      </>
    ),
  },
  pascoa: {
    caixa: '0 0 40 40', largura: 26, classe: 'em-pe enf-orelhas',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}w`} c={['#ffffff', '#f3eef6', '#cfc3d8']} /><Grad id={`${i}p`} c={['#ffd3e4', '#f59ac0', '#d9709b']} /></defs>
        <g className="orelha-e"><path d="M15 34C5 26 4 8 10.4 3.4C17 1.4 20.6 18 19.4 33Z" fill={`url(#${i}w)`} /><path d="M14.8 30C9 22.6 8.2 11.4 11 7.8C14.8 8 17 19 16.8 29.4Z" fill={`url(#${i}p)`} /></g>
        <g className="orelha-d"><path d="M25 34C22.6 22 25 6.6 31 4C36.4 4.4 36 11.6 38.4 16.4C35.4 18.6 33 17.4 32.6 14.6C33.4 22 31.6 29.6 27.4 34Z" fill={`url(#${i}w)`} /><path d="M26.6 29.6C25.6 20 27.6 11 30.4 8.4C31.8 12 30.8 23 27.6 29.6Z" fill={`url(#${i}p)`} /><path d="M32.6 14.6C33 17.4 35.4 18.6 38.4 16.4C36.4 12.4 36.4 8.6 34.4 6C31.6 8.2 32 11.6 32.6 14.6Z" fill="#d8cce0" /></g>
        <path d="M9 36Q20 28.6 31 36Q20 39.4 9 36Z" fill={`url(#${i}w)`} />
      </>
    ),
  },
  indigenas: {
    caixa: '0 0 44 40', largura: 27, classe: 'flor',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}r`} c={['#ff8a70', '#dc2626', '#7f1111']} x2={0} /><Grad id={`${i}b`} c={['#7cc4ff', '#1d6fe0', '#0b2f73']} x2={0} /><Grad id={`${i}y`} c={['#ffe58a', '#f2b01e', '#9a640b']} x2={0} /></defs>
        <g transform="translate(-6 4)"><Pluma id={`${i}b`} giro={34} alt={31} base="20 33" /><Pluma id={`${i}y`} giro={8} alt={28} base="20 33" /><Pluma id={`${i}r`} giro={-18} alt={31} base="22 33" /></g>
        <path d="M12 31.4L29 34.6L27.8 39.4L11 36Z" fill="#7a3f1d" /><path d="M13 33.6L15.4 36.4L17.6 33.9L20 37.2L22.4 34.8L24.8 38L27 35.6" fill="none" stroke="#f5deb3" strokeWidth="1.1" strokeLinejoin="round" />
      </>
    ),
  },
  tiradentes: {
    caixa: '0 0 40 38', largura: 25, classe: 'bandeira',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}w`} c={['#ffffff', '#f2f4f7', '#c4cbd6']} /></defs>
        <path d="M6 3V37" stroke="#8a5a32" strokeWidth="2.4" strokeLinecap="round" /><circle cx="6" cy="2.8" r="2.2" fill="#f4c04a" />
        <g className="enf-tremula"><path d="M7 5C16 1.6 24 9 38 5V26C25 30 16 22.6 7 26Z" fill={`url(#${i}w)`} /><path d="M22.4 8.4L31.4 22.6L13.8 21.6Z" fill="none" stroke="#d11f2f" strokeWidth="2.6" strokeLinejoin="round" /><path d="M12 5.4C17 5.6 21 7.4 26 7.6L25 26.4C20 25.6 16 24 11 24.6Z" fill="#000" opacity="0.05" /></g>
      </>
    ),
  },
  trabalho: {
    caixa: '0 0 48 34', largura: 30, classe: 'largo',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}y`} c={['#ffe98a', '#fbbf24', '#b45309']} /></defs>
        <path d="M9 24C8 11 15 4.6 24 4.6S40 11 39 24Z" fill={`url(#${i}y)`} />
        <path d="M20.6 5C20.6 3 27.4 3 27.4 5L28.6 23H19.4Z" fill="#ffd95c" stroke="#b45309" strokeOpacity="0.45" strokeWidth="0.7" />
        <path d="M14 22C13.6 15.4 15 11 17.6 8.6M34 22C34.4 15.4 33 11 30.4 8.6" fill="none" stroke="#b45309" strokeOpacity="0.5" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M3 25.6C3 22.8 8 22 24 22S45 22.8 45 25.6C45 28.8 36 30.4 24 30.4S3 28.8 3 25.6Z" fill={`url(#${i}y)`} />
        <path d="M5 25C12 23.4 36 23.4 43 25" fill="none" stroke="#fff6cf" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M12.4 17C12.8 12.6 14.6 9.8 17 8.2" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.6" strokeLinecap="round" fill="none" />
      </>
    ),
  },
  maes: {
    caixa: '0 0 38 38', largura: 25, classe: 'flor',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}r`} c={['#ffc4d8', '#f0598e', '#a3174f']} /></defs>
        <path d="M22 23C24 30 30 34 37 33C36 27 30 22.6 22 23ZM14 24C9 30 6 31 1.4 30C3 25 8 22 14 24Z" fill="#2f9e5b" /><path d="M23 24L34 31.6M13 25L4 29" stroke="#1c6b3a" strokeWidth="0.8" />
        <path d="M18.6 28.6C7 28 3 17.4 6.4 10.4C9 5 13 3.4 18.6 3.4S28.4 5 31 10.4C34.4 17.4 30.4 28 18.6 28.6Z" fill={`url(#${i}r)`} />
        <path d="M6.4 10.4C11 13 13 20 18.6 28.6C24.4 20 26.4 13 31 10.4C27 21 24 25 18.6 28.6C13.4 25 10.4 21 6.4 10.4Z" fill="#a3174f" opacity="0.35" />
        <path d="M18.6 17.6C14 17.6 12.4 13.4 14 10.4C16 7.4 22 7.4 23.6 10.6C24.8 14 21.6 15.6 19.4 14.4C17.6 13.2 18.6 11.2 20 11.4M10.4 12C11 6.6 15 5 19 5M27 12.4C27.4 18 23.4 21 18.8 21.2" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
      </>
    ),
  },
  namorados: {
    caixa: '0 0 40 36', largura: 24, classe: 'pulsa',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}r`} c={['#ff8fa8', '#ef2b52', '#93092b']} /></defs>
        <path d="M20 33C-4 19 1.4 1.6 11.4 2.4C16 2.8 19 6 20 9.4C21 6 24 2.8 28.6 2.4C38.6 1.6 44 19 20 33Z" fill={`url(#${i}r)`} />
        <path d="M7 14C6.4 9 8.6 6.4 12 6.2" fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="2.6" strokeLinecap="round" /><circle cx="7.8" cy="18" r="1.3" fill="#fff" opacity="0.8" />
        <path d="M20 30.6C31 23.8 36.4 16 35.6 9.4C34.6 18 28.6 25 20 30.6Z" fill="#5f0519" opacity="0.4" />
      </>
    ),
  },
  junina: {
    caixa: '0 0 56 34', largura: 36, classe: 'largo',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}p`} c={['#fbe6a6', '#e2b44f', '#9a6a1c']} /><Grad id={`${i}f`} c={['#ff6b6b', '#d11f2f', '#7d0f1a']} x2={0} /></defs>
        <path d="M2 24L5 21L4 19L9 19.4L12 17.6H44L47 19.4L52 19L51 21L54 24L50 25.4L48 28L43 28L40 30.4L34 29.6L28 31.6L22 29.6L16 30.4L13 28L8 28L6 25.4Z" fill={`url(#${i}p)`} />
        <path d="M9 23.4C18 27.4 38 27.4 47 23.4M13 20.6C21 23.8 35 23.8 43 20.6" fill="none" stroke="#8a5d17" strokeOpacity="0.6" strokeWidth="0.8" />
        <path d="M14.6 21.4C15 9 18.4 3 28 3S41 9 41.4 21.4C34 25 22 25 14.6 21.4Z" fill={`url(#${i}p)`} />
        <path d="M18 8.4L38 9.6M16.4 13L39.6 11.4M20 5.6L25 20M28 3L28 21M36 5.6L31 20" stroke="#8a5d17" strokeOpacity="0.38" strokeWidth="0.8" />
        <path d="M14.8 17.4C22 21 34 21 41.2 17.4L41.4 21.4C34 25 22 25 14.6 21.4Z" fill={`url(#${i}f)`} />
        <path d="M34 9H39.4V15.6L36.7 13.6L34 15.6Z" fill="#3b82f6" stroke="#fff" strokeWidth="0.5" strokeDasharray="1 0.8" />
        <path d="M19 15C19 9.6 21 6.4 24.4 5.4" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.5" strokeLinecap="round" />
      </>
    ),
  },
  amigo: {
    caixa: '0 0 40 36', largura: 25, classe: 'flor',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}y`} c={['#fff0a0', '#fbc02d', '#c77d08']} /><Grad id={`${i}b`} c={['#b7ecff', '#38a9f0', '#125f9c']} /></defs>
        <circle cx="26" cy="21" r="12" fill={`url(#${i}b)`} /><circle cx="14.4" cy="14.4" r="12.6" fill={`url(#${i}y)`} stroke="#0b0a12" strokeOpacity="0.35" strokeWidth="0.8" />
        <ellipse cx="10.4" cy="11.4" rx="1.5" ry="2.5" fill="#4a2c0a" /><path d="M16 11.4Q18 8.8 20 11.4" fill="none" stroke="#4a2c0a" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M7.4 16.4Q14.4 19 21.4 16.4C20.6 22 17.6 24.4 14.4 24.4S8.2 22 7.4 16.4Z" fill="#4a2c0a" /><path d="M10.6 22.4Q14.4 19.4 18.2 22.4Q14.4 25.6 10.6 22.4Z" fill="#ef5b6e" />
        <path d="M27 27.6Q31 30 34.6 24.6" fill="none" stroke="#0b3350" strokeWidth="1.7" strokeLinecap="round" /><circle cx="31.4" cy="18" r="1.5" fill="#0b3350" />
      </>
    ),
  },
  pais: {
    caixa: '0 0 50 32', largura: 30, classe: 'enf-bone',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}b`} c={['#8cc2ff', '#2f74e0', '#12316f']} /></defs>
        <path d="M6 24C5 9.4 13 4 22 4S38 10 37.6 23.6C28 20.6 15 20.8 6 24Z" fill={`url(#${i}b)`} />
        <path d="M22 4C15 9 13.4 15 13.4 21.8M22 4C29 9 30.6 15 30.4 21.4" fill="none" stroke="#0d2557" strokeOpacity="0.55" strokeWidth="0.9" />
        <circle cx="22" cy="4" r="1.9" fill="#cfe4ff" />
        <path d="M5.6 24C16 19.4 30 19.6 38 23.4C44 24.4 48.6 26.6 49 28.8C40 30.6 33 26.6 24 26.4C15 26.2 10 27.6 6 27.8Z" fill="#163a80" /><path d="M8 24.6C18 20.8 30 21.2 37.6 24.4C41 25 44 26 46.4 27.2" fill="none" stroke="#9cc8ff" strokeOpacity="0.8" strokeWidth="1.1" strokeLinecap="round" />
        <path d="M22 9.6L23.3 12.8L26.8 13L24.1 15.2L25 18.6L22 16.7L19 18.6L19.9 15.2L17.2 13L20.7 12.8Z" fill="#ffd75e" />
        <path d="M9.4 17.6C10 12.4 12.4 8.8 16 7" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.7" strokeLinecap="round" />
      </>
    ),
  },
  folclore: {
    caixa: '0 0 44 36', largura: 29,
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}r`} c={['#ff7a70', '#dc1f2c', '#7c0b18']} /></defs>
        <g className="gorro-corpo"><path d="M5 30C6 13 14 5 24.4 5C34.6 5 41 12 41.4 22C41.4 25.4 37 26 36 22.8C35 18.4 32 16 28.6 16.4C32 20 34.4 25 34.6 30Z" fill={`url(#${i}r)`} /><path d="M28.6 16.4C32 16 35 18.4 36 22.8C37 26 41.4 25.4 41.4 22C40.4 18 34 14.4 28.6 16.4Z" fill="#7c0b18" opacity="0.6" /></g>
        <path d="M4.4 28.4C12 25 27 25 35.2 28.4L35 33C27 30 12.6 30 4.6 33Z" fill="#a80f1e" /><path d="M6 28.6C14 26 26 26 33.6 28.6" fill="none" stroke="#ff9b92" strokeWidth="1" strokeLinecap="round" />
        <path d="M9.4 23C10.6 15 14.6 10 20 8.4" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  independencia: {
    caixa: '0 0 42 38', largura: 27, classe: 'bandeira',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}g`} c={['#3fce78', '#0f9d4a', '#06602b']} /></defs>
        <path d="M5 3V37" stroke="#d9dde3" strokeWidth="2.2" strokeLinecap="round" /><circle cx="5" cy="2.8" r="2.2" fill="#f4c04a" />
        <g className="enf-tremula">
          <path d="M6 5C16 1.4 26 9 40 5V27C26 31 16 23.4 6 27Z" fill={`url(#${i}g)`} />
          <path d="M23 6.8L37 16.6L23 26.8L9 15.6Z" fill="#ffd91c" /><circle cx="23" cy="16.4" r="6" fill="#123f9c" />
          <path d="M17.2 15.2Q23 13.4 28.8 18" fill="none" stroke="#fff" strokeWidth="1.5" />
          {[[21, 19.4], [24.4, 20], [22.6, 21.2], [26, 18.9]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="0.5" fill="#fff" />)}
          <path d="M12 4C17 4.4 21 6.4 26 7L25.4 27.4C20 26.4 16 24.8 11 25.4Z" fill="#fff" opacity="0.1" />
        </g>
      </>
    ),
  },
  primavera: {
    caixa: '0 0 40 36', largura: 26, classe: 'flor enf-borboleta',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}a`} c={['#ffd98a', '#fb8b24', '#b3460a']} /><Grad id={`${i}b`} c={['#ffb7d5', '#ec5a9c', '#97205b']} /></defs>
        {[-1, 1].map((l) => (
          <g key={l} className={l < 0 ? 'asa-e' : 'asa-d'}><g transform={l < 0 ? 'translate(40 0) scale(-1 1)' : undefined}>
            <path d="M20.6 15C23 5 33 0 38 4.6C41 10 32 18 20.6 18Z" fill={`url(#${i}a)`} stroke="#3a1d10" strokeWidth="1" /><path d="M20.6 18C29 17.4 36 22 34.6 28C32 34 22.6 30 20.6 20.6Z" fill={`url(#${i}b)`} stroke="#3a1d10" strokeWidth="1" />
            <path d="M21 16.6L33 7M21 17.6L35.4 11M21.4 19.6L31.6 27" stroke="#3a1d10" strokeOpacity="0.45" strokeWidth="0.7" /><circle cx="34.6" cy="6.8" r="1.4" fill="#fff" /><circle cx="31.4" cy="26" r="1.3" fill="#fff" />
          </g></g>
        ))}
        <path d="M20 9C21.8 9 21.6 14 21.4 19C21.2 24 20.8 28 20 28S18.8 24 18.6 19C18.4 14 18.2 9 20 9Z" fill="#6b4636" /><path d="M19.6 9.4C18.6 5.6 16.8 3.4 14.6 2.6M20.4 9.4C21.4 5.6 23.2 3.4 25.4 2.6" fill="none" stroke="#e8c39a" strokeWidth="1" strokeLinecap="round" />
      </>
    ),
  },
  criancas: {
    caixa: '0 0 44 36', largura: 27,
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}r`} c={['#ff9a8a', '#ef3b3b', '#96121a']} /><Grad id={`${i}y`} c={['#fff1a0', '#facc15', '#b98304']} /><Grad id={`${i}b`} c={['#9ccaff', '#3b82f6', '#143a8c']} /></defs>
        <path d="M5 30C4.6 17 12 10 22 10C16 15 14.4 22 14.6 30Z" fill={`url(#${i}r)`} /><path d="M14.6 30C14.4 22 16 15 22 10C28 15 29.6 22 29.4 30Z" fill={`url(#${i}y)`} /><path d="M29.4 30C29.6 22 28 15 22 10C32 10 39.4 17 39 30Z" fill={`url(#${i}b)`} />
        <path d="M4 30.4Q22 26.6 40 30.4L39.6 34.4Q22 30.6 4.4 34.4Z" fill="#16a34a" /><path d="M9 24C9.6 19 12 15.4 15.4 13.4" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M22 10.4V5" stroke="#3f3f46" strokeWidth="1.8" /><g className="helice-gira"><path d="M22 4.6C17 .6 9 1 6.6 4C9 7.6 17 7.4 22 4.6Z" fill="#ef4444" /><path d="M22 4.6C27 8.6 35 8.2 37.4 5.2C35 1.6 27 1.8 22 4.6Z" fill="#3b82f6" /></g><circle cx="22" cy="4.8" r="2" fill="#facc15" stroke="#a16207" strokeWidth="0.5" />
      </>
    ),
  },
  professor: {
    caixa: '0 0 50 34', largura: 32, classe: 'largo',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}k`} c={['#7d89a3', '#3d475c', '#1c2333']} /><Grad id={`${i}o`} c={OURO} /></defs>
        <path d="M12 16V25C17 30 33 30 38 25V16Z" fill="#2a3347" /><path d="M12 22C18 26.6 32 26.6 38 22V25C33 30 17 30 12 25Z" fill="#c9302c" />
        <path d="M25 3L48 12.4L25 22L2 12.4Z" fill={`url(#${i}k)`} stroke="#8a94aa" strokeOpacity="0.5" strokeWidth="0.6" /><path d="M25 3L2 12.4" stroke="#aeb8cc" strokeOpacity="0.8" strokeWidth="0.8" />
        <circle cx="25" cy="12.4" r="1.5" fill="#f4c04a" />
        <g className="enf-borla"><path d="M25 12.4C34 13 41 14 42 17V25" fill="none" stroke={`url(#${i}o)`} strokeWidth="1.5" strokeLinecap="round" /><path d="M40.4 24.6H43.6L44.6 32H39.4Z" fill={`url(#${i}o)`} /><path d="M40.8 26.2H43.2" stroke="#8a5a12" strokeWidth="0.8" /></g>
      </>
    ),
  },
  halloween: {
    caixa: '0 0 50 42', largura: 32,
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}k`} c={['#7a55a6', '#3a2057', '#160a26']} /><Grad id={`${i}o`} c={['#ffb45c', '#f97316', '#9a3c06']} x2={0} /></defs>
        <path d="M2 33C4 28.4 14 27.4 25 27.4S46 28.4 48 33C46 38 36 40 25 40S4 38 2 33Z" fill={`url(#${i}k)`} /><path d="M4 32C10 29.4 40 29.4 46 32" fill="none" stroke="#a884d6" strokeOpacity="0.7" strokeWidth="1" />
        <path d="M11.4 31.4C16 24 18.6 13 26 7C31 3 37.4 3.4 41 7C36.4 7.4 33.6 10 33 14C32.4 20 35.6 27 38.6 31.4C31 35.4 19 35.4 11.4 31.4Z" fill={`url(#${i}k)`} /><path d="M33 14C33.6 10 36.4 7.4 41 7C37.6 5.6 33 7.6 30.4 12Z" fill="#0f0619" opacity="0.6" />
        <path d="M13.6 27.6C20 31 30.6 31 36.4 27.4L38.6 31.4C31 35.4 19 35.4 11.4 31.4Z" fill={`url(#${i}o)`} /><path d="M21.4 27.6H28.6V34H21.4Z" fill="none" stroke="#ffe08a" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M18.4 24C21 18 23.6 12.4 27.6 9.6" fill="none" stroke="#cbb1ec" strokeOpacity="0.65" strokeWidth="1.7" strokeLinecap="round" /><path d="M24 17.4l1 2 2.2.2-1.7 1.5.5 2.1-2-1.1-1.9 1.1.5-2.1-1.7-1.5 2.2-.2Z" fill="#fde047" opacity="0.9" />
      </>
    ),
  },
  republica: {
    caixa: '0 0 52 34', largura: 35, classe: 'em-pe enf-louros',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}o`} c={OURO} /></defs>
        {[-1, 1].map((l) => (
          <g key={l} transform={l > 0 ? 'translate(52 0) scale(-1 1)' : undefined}>
            <path d="M25 31C14 30 6 22 6.4 9" fill="none" stroke="#a8701a" strokeWidth="1.2" strokeLinecap="round" />
            {[[6.4, 9, -4], [7, 15, -28], [9, 20.4, -46], [12.6, 25, -62], [17.4, 28.6, -78]].map(([x, y, g]) => (
              <g key={y} transform={`rotate(${g} ${x} ${y})`} fill={`url(#${i}o)`} stroke="#8a5a12" strokeWidth="0.4"><path d={`M${x} ${y}c-4.6-1.6-5.6-6-3.2-9.4c3 1.6 4.6 5.6 3.2 9.4Z`} /><path d={`M${x} ${y}c4.6-.6 6.6-4 5.6-7.8c-3.6.2-6 3.6-5.6 7.8Z`} /></g>
            ))}
          </g>
        ))}
        <path d="M26 3.4L27.9 8.2L33 8.5L29 11.7L30.4 16.7L26 13.9L21.6 16.7L23 11.7L19 8.5L24.1 8.2Z" fill="#fff" stroke="#2f6bd8" strokeWidth="1.1" strokeLinejoin="round" />
      </>
    ),
  },
  consciencia: {
    caixa: '0 0 36 42', largura: 24, classe: 'flor enf-pente',
    desenho: (i) => (
      <>
        <defs><Grad id={`${i}k`} c={['#d59a5f', '#93592e', '#4f2a14']} /></defs>
        <path d="M8 18H28V39C28 41 25.4 41 25.4 39V24H23.6V40C23.6 42 21 42 21 40V24H19.2V40C19.2 42 16.8 42 16.8 40V24H15V40C15 42 12.4 42 12.4 40V24H10.6V39C10.6 41 8 41 8 39Z" fill={`url(#${i}k)`} />
        <path d="M6 9C6 3.6 11 1.4 18 1.4S30 3.6 30 9V16C30 18.6 28.6 20 26 20H10C7.4 20 6 18.6 6 16Z" fill={`url(#${i}k)`} stroke="#ffd9a8" strokeOpacity="0.6" strokeWidth="0.7" />
        <path d="M8.4 7.6H27.6V10H8.4Z" fill="#d62828" /><path d="M8.4 10H27.6V12.6H8.4Z" fill="#f6c02c" /><path d="M8.4 12.6H27.6V15.2H8.4Z" fill="#1f9d55" />
        <path d="M8.4 15.2L10.8 7.6L13.2 15.2L15.6 7.6L18 15.2L20.4 7.6L22.8 15.2L25.2 7.6L27.6 15.2" fill="none" stroke="#170d08" strokeWidth="1.1" strokeLinejoin="round" />
        <path d="M9 5.4C11 3.8 14 3.2 17 3.2" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
      </>
    ),
  },
};

/**
 * O gorro do Natal: veludo vermelho, aba felpuda e o
 * pompom na ponta caída, balançando de leve.
 */
export function GorroNatal({ className = '', ref }: { className?: string; ref?: Ref<SVGSVGElement> }) {
  // Cada gorro com os seus degradês: há dois na página (barra do topo e topo do celular).
  const id = useId().replace(/:/g, '');
  return (
    <svg ref={ref} className={`enfeite-epoca enfeite-natal gorro-natal ${className}`.trim()} viewBox="0 0 44 36" style={noTamanho('0 0 44 36', 30)} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}v`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4b55" />
          <stop offset="0.55" stopColor="#d91c2f" />
          <stop offset="1" stopColor="#8f0f22" />
        </linearGradient>
        <radialGradient id={`${id}p`} cx="0.38" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#f1f4f8" />
          <stop offset="1" stopColor="#c9d3df" />
        </radialGradient>
      </defs>
      <g className="gorro-corpo">
        <path d="M6 28 Q8.5 11 23 6.2 Q33.5 3.6 38.6 13.6 Q33.6 10.2 28.4 12.2 Q29.6 20 34.5 28 Z" fill={`url(#${id}v)`} />
        <path d="M28.4 12.2 Q33.6 10.2 38.6 13.6 Q33.2 12.6 29.2 15 Z" fill="#7a0c1c" opacity="0.75" />
        <path d="M9.6 24.5 Q11.6 13.4 21.4 8.6" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      <g className="gorro-pompom">
        <circle cx="38.6" cy="15.6" r="4.4" fill={`url(#${id}p)`} />
        <circle cx="36.6" cy="13.6" r="1.6" fill="#fff" opacity="0.9" />
      </g>
      <g fill={`url(#${id}p)`}>
        <rect x="3" y="25" width="34" height="8.4" rx="4.2" />
        <circle cx="7" cy="29.6" r="4.2" />
        <circle cx="13.4" cy="30.4" r="3.6" />
        <circle cx="20" cy="30" r="3.8" />
        <circle cx="26.6" cy="30.4" r="3.6" />
        <circle cx="33" cy="29.6" r="4.2" />
      </g>
      <path d="M6 26.6 Q20 24.2 34 26.6" fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}

/* ───────────── as peças do varal (quadro de 20 × 24, penduradas em 10, 0) ───────────── */

const Fio = () => <path d="M10 0V4" stroke="rgba(255,255,255,.45)" strokeWidth="0.9" />;

export const PECAS_VARAL: Record<Exclude<TipoVaral, 'luzes'>, (cor: string, n: number) => ReactNode> = {
  // A bandeirinha de São João de verdade: o corte em V embaixo.
  bandeirinhas: (c, n) => (
    <><path d="M2 1H18V22L10 15.6L2 22Z" fill={c} /><path d="M2 1H18V4H2Z" fill="#fff" opacity="0.34" /><path d="M10 1H18V22L10 15.6Z" fill="#000" opacity="0.13" />
      {n % 2 ? <path d="M10 6.4L13 9.6L10 12.8L7 9.6Z" fill="#fff" opacity="0.75" /> : <path d="M5 9.4H15" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.6" strokeDasharray="1.8 1.4" />}</>
  ),
  bandeirolas: (c) => (
    <><path d="M1.6 1H18.4L10 21Z" fill={c} /><path d="M10 1H18.4L10 21Z" fill="#000" opacity="0.14" /><path d="M1.6 1H18.4L17.3 3.6H2.7Z" fill="#fff" opacity="0.4" /></>
  ),
  losangos: (c, n) => (n % 2
    ? <><path d="M2 1H18V20H2Z" fill="#0f9d4a" /><path d="M10 3.6L16.4 10.5L10 17.4L3.6 10.5Z" fill="#ffd91c" /><circle cx="10" cy="10.5" r="3" fill="#123f9c" /><path d="M7.2 10Q10 9 12.8 11.2" fill="none" stroke="#fff" strokeWidth="0.8" /></>
    : <><path d="M1.6 1H18.4L10 21Z" fill={c} /><path d="M10 1H18.4L10 21Z" fill="#000" opacity="0.14" /></>),
  // Tecido de padrão geométrico, no espírito dos panos da África Ocidental.
  panos: (c, n) => (
    <><path d="M2 1H18V19L10 23L2 19Z" fill={c} /><path d={n % 2 ? 'M2 6L6 10L10 6L14 10L18 6V9.6L14 13.6L10 9.6L6 13.6L2 9.6Z' : 'M10 4L15 10L10 16L5 10Z'} fill="#1a0f08" /><path d={n % 2 ? 'M2 14.6L6 18.4L10 14.6L14 18.4L18 14.6' : 'M10 7.4L12.4 10L10 12.6L7.6 10Z'} fill={n % 2 ? 'none' : '#fff3d6'} stroke={n % 2 ? '#fff3d6' : 'none'} strokeWidth="1.3" /><path d="M2 1H18V2.8H2Z" fill="#1a0f08" /></>
  ),
  coracoes: (c) => (
    <><Fio /><path d="M10 20.6C-3 12.4 1.6 3.4 6.4 4.2C8.6 4.6 9.6 6 10 7.4C10.4 6 11.4 4.6 13.6 4.2C18.4 3.4 23 12.4 10 20.6Z" fill={c} /><path d="M10 20.6C17 16 18.6 11.4 17.6 7.6C17 12.6 14 17.4 10 20.6Z" fill="#000" opacity="0.22" /><path d="M4.8 9.6C4.6 7.6 5.4 6.6 6.8 6.4" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="1.4" strokeLinecap="round" /></>
  ),
  flores: (c, n) => (n % 3 === 2
    ? <><Fio /><path d="M10 3C16 7 17 15 10 22C3 15 4 7 10 3Z" fill="#35a862" /><path d="M10 4V20M10 9L13.4 7M10 13L14 10.6M10 9L6.6 7M10 13L6 10.6" stroke="#17653a" strokeWidth="0.9" /></>
    : <><Fio />{[0, 72, 144, 216, 288].map((g) => <path key={g} transform={`rotate(${g} 10 12)`} d="M10 12C5.6 10 5.6 4.4 10 3.6C14.4 4.4 14.4 10 10 12Z" fill={c} stroke="#fff" strokeOpacity="0.4" strokeWidth="0.4" />)}<circle cx="10" cy="12" r="2.7" fill="#f6b928" /><circle cx="9.3" cy="11.3" r="1.1" fill="#fff0ae" /></>),
  estrelas: (c, n) => (
    <><path d={`M10 0V${n % 2 ? 7 : 3}`} stroke="rgba(255,255,255,.45)" strokeWidth="0.9" /><g transform={`translate(0 ${n % 2 ? 4 : 0})`}><path d="M10 2.6L12.3 8.4L18.4 8.8L13.7 12.7L15.2 18.6L10 15.4L4.8 18.6L6.3 12.7L1.6 8.8L7.7 8.4Z" fill={c} stroke={c} strokeWidth="1" strokeLinejoin="round" /><path d="M10 2.6V11.2L1.6 8.8L7.7 8.4Z" fill="#fff" opacity="0.45" /></g></>
  ),
  ovos: (c, n) => (
    <><Fio /><path d="M10 3.6C15 3.6 18 10.6 18 15C18 19.6 14.6 22.8 10 22.8S2 19.6 2 15C2 10.6 5 3.6 10 3.6Z" fill={c} />
      {n % 3 === 0 ? <path d="M2.4 12.4L5 10L7.6 12.4L10 10L12.4 12.4L15 10L17.6 12.4M2.2 16.6L5 19L7.6 16.6L10 19L12.4 16.6L15 19L17.8 16.6" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
        : n % 3 === 1 ? [[7, 9], [13, 10], [10, 14], [5.4, 15], [14.6, 15.6], [10, 19]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" fill="#fff" />)
          : <path d="M2.6 11H17.4M2 15H18M3.4 19H16.6" stroke="#fff" strokeWidth="1.7" />}
      <path d="M5.4 11.6C6 8.8 7.2 7 8.8 6.2" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.3" strokeLinecap="round" /><path d="M10 22.8C14.6 22.8 18 19.6 18 15C18 13 17.4 10.6 16.4 8.6C16.4 15 14 20 7 22.3C8 22.6 9 22.8 10 22.8Z" fill="#000" opacity="0.14" /></>
  ),
  penas: (c) => (
    <><Fio /><path d="M10 3C15.6 8 15.4 17 10 23.6C4.6 17 4.4 8 10 3Z" fill={c} /><path d="M10 3C15.6 8 15.4 17 10 23.6Z" fill="#000" opacity="0.16" /><path d="M10 3V21.6" stroke="#fff" strokeOpacity="0.75" strokeWidth="0.9" /><path d="M10 10L6.6 8M10 14L6 11.8M10 10L13.4 8M10 14L14 11.8" stroke="#fff" strokeOpacity="0.4" strokeWidth="0.7" /><circle cx="10" cy="4.4" r="1.5" fill="#7a3f1d" /></>
  ),
  baloes: (c) => (
    <><path d="M10 0C8.6 1.4 11.4 2.6 10 4" fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="0.9" /><path d="M8.6 5.4L10 3.6L11.4 5.4Z" fill={c} /><path d="M10 5C15 5.4 17.8 9.6 17.8 14C17.8 19 14.4 22.6 10 22.6S2.2 19 2.2 14C2.2 9.6 5 5.4 10 5Z" fill={c} /><path d="M5.4 13C5.6 10.4 6.8 8.8 8.4 8" fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.6" strokeLinecap="round" /><path d="M10 22.6C14.4 22.6 17.8 19 17.8 14C17.8 12.4 17.4 10.8 16.7 9.4C16.4 16 13 20.6 7.4 22.2C8.2 22.5 9.1 22.6 10 22.6Z" fill="#000" opacity="0.18" /></>
  ),
  gravatas: (c, n) => (
    <><path d="M7 .6H13L11.8 5.4H8.2Z" fill={c} /><path d="M8.2 5.4H11.8L14.6 18.6L10 23.4L5.4 18.6Z" fill={c} /><path d={n % 2 ? 'M7.4 9.4L12.4 7.6M6.6 13.2L13.4 10.6M5.9 17L14.2 13.8M7.6 20.6L14.4 17.8' : 'M10 8V20'} stroke="#fff" strokeOpacity="0.6" strokeWidth={n % 2 ? 1.2 : 1.6} strokeDasharray={n % 2 ? undefined : '0.1 3.2'} strokeLinecap="round" /><path d="M10 5.4H11.8L14.6 18.6L10 23.4Z" fill="#000" opacity="0.15" /></>
  ),
  sorrisos: (c, n) => (n % 2
    ? <><Fio /><path d="M10 20.6C-3 12.4 1.6 3.4 6.4 4.2C8.6 4.6 9.6 6 10 7.4C10.4 6 11.4 4.6 13.6 4.2C18.4 3.4 23 12.4 10 20.6Z" fill={c} /><path d="M4.8 9.6C4.6 7.6 5.4 6.6 6.8 6.4" fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="1.4" strokeLinecap="round" /></>
    : <><Fio /><circle cx="10" cy="12.4" r="8.6" fill={c} /><path d="M5.4 13.4Q10 15.4 14.6 13.4C14 17 12.2 18.4 10 18.4S6 17 5.4 13.4Z" fill="#4a2c0a" /><ellipse cx="7.2" cy="9.8" rx="1.1" ry="1.8" fill="#4a2c0a" /><ellipse cx="12.8" cy="9.8" rx="1.1" ry="1.8" fill="#4a2c0a" /></>),
  lapis: (c, n) => (n % 3 === 2
    ? <><Fio /><path d="M10 8C6-1 -2 14 4.4 20.4C6.6 22.4 8.6 21.4 10 21.4S13.4 22.4 15.6 20.4C22 14 14 -1 10 8Z" transform="translate(0 1)" fill="#e23b3b" /><path d="M10 8.6C10 5.6 11 3.8 13 3" fill="none" stroke="#7a4a2a" strokeWidth="1.3" strokeLinecap="round" /><path d="M11 6.4C13 3.6 16 4 17 5C15 7.4 12.4 7.4 11 6.4Z" fill="#35a862" /><path d="M4.6 13.4C4.4 10.8 5.6 9.2 7.2 9" fill="none" stroke="#fff" strokeOpacity="0.75" strokeWidth="1.4" strokeLinecap="round" /></>
    : <><path d="M7 1H13V3.4H7Z" fill="#f59ac0" /><path d="M7 3.4H13V5.6H7Z" fill="#c9d1dc" /><path d="M7 5.6H13V17.4L10 23L7 17.4Z" fill="#f3d6ab" /><path d="M7 5.6H13V17L12 16L11 17.4L10 16L9 17.4L8 16L7 17Z" fill={c} /><path d="M11 5.6H13V17L12 16L11 17.4Z" fill="#000" opacity="0.2" /><path d="M9 21.2H11L10 23Z" fill="#2b2b33" /></>),
  aboboras: (c, n) => (n % 3 === 2
    ? <><Fio /><path d="M10 9L8.8 6.6L8 9.4C5.6 6.4 2.6 6.6.4 8.6C2.4 9.4 2.8 11.4 2.6 13.6C4 12.4 5.4 12.8 6 14.2C6.8 13.2 8 13.4 8.4 14.6L10 17L11.6 14.6C12 13.4 13.2 13.2 14 14.2C14.6 12.8 16 12.4 17.4 13.6C17.2 11.4 17.6 9.4 19.6 8.6C17.4 6.6 14.4 6.4 12 9.4L11.2 6.6Z" fill="#8b5cf6" /><circle cx="8.9" cy="10.8" r="0.7" fill="#fde047" /><circle cx="11.1" cy="10.8" r="0.7" fill="#fde047" /></>
    : <><path d="M10 0V5" stroke="#65a30d" strokeWidth="1.8" strokeLinecap="round" /><ellipse cx="5.8" cy="13.4" rx="4.8" ry="7.6" fill={tom(c, -0.14)} /><ellipse cx="14.2" cy="13.4" rx="4.8" ry="7.6" fill={tom(c, -0.22)} /><ellipse cx="10" cy="13.4" rx="5.4" ry="8.4" fill={c} /><g className="abobora-luz" fill="#ffe45c"><path d="M4.6 12L8.4 12L6.6 8.8ZM11.6 12L15.4 12L13.4 8.8Z" /><path d="M4 15.2L6.4 16.4L8 15.4L10 16.6L12 15.4L13.6 16.4L16 15.2C15 19.4 12.4 20.4 10 20.4S5 19.4 4 15.2Z" /></g></>),
};

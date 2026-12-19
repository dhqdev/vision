/**
 * Enfeites em cima das próprias letras (dentro do SVG de cada uma, então
 * amassam e pulam junto): neve no alto no Natal, gosma escorrendo no
 * Halloween, flores na Páscoa e no Dia das Mães, confete no Carnaval,
 * remendos de chita na Festa Junina... Medidas no palco da intro.
 */
import type { ReactNode } from 'react';

export type TipoNasLetras = 'neve' | 'ouro' | 'confete' | 'flores' | 'coracoes' | 'gosma' | 'estrelas' | 'remendos';

export type FormaDaLetra =
  | { tipo: 'anel'; cx: number; cy: number; r: number }
  | { tipo: 'v'; esq: number; meio: number; dir: number; alto: number; baixo: number }
  /** "i" parado, com o pingo (centro em `pingo`). */
  | { tipo: 'i'; x: number; alto: number; baixo: number; pingo: number }
  /** "s": duas meias elipses (meia largura `meia`, meia altura `a`) empilhadas. */
  | { tipo: 's'; cx: number; meia: number; alto: number; baixo: number }
  | { tipo: 'n'; perna: number; raio: number; alto: number; baixo: number };

const MEIO_TRACO = 16;
const rad = Math.PI / 180;

function sorteio(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Arcos do "alto" de cada letra (por onde a neve, a gosma e as flores assentam). */
type Arco = { cx: number; cy: number; R: number; a0: number; a1: number; grande: boolean };
function altos(f: FormaDaLetra): Arco[] {
  if (f.tipo === 'anel') return [{ cx: f.cx, cy: f.cy, R: f.r + MEIO_TRACO, a0: 203, a1: 337, grande: true }];
  if (f.tipo === 'v') {
    return [
      { cx: f.esq, cy: f.alto, R: MEIO_TRACO, a0: 190, a1: 330, grande: false },
      { cx: f.dir, cy: f.alto, R: MEIO_TRACO, a0: 210, a1: 350, grande: false },
    ];
  }
  if (f.tipo === 'i') {
    return [
      { cx: f.x, cy: f.pingo, R: MEIO_TRACO, a0: 190, a1: 350, grande: false },
      { cx: f.x, cy: f.alto, R: MEIO_TRACO, a0: 200, a1: 340, grande: false },
    ];
  }
  if (f.tipo === 's') {
    // O alto da curva de cima, como um arco de círculo que encosta no alto do traço.
    return [{ cx: f.cx, cy: f.alto + f.meia, R: f.meia + MEIO_TRACO, a0: 232, a1: 318, grande: true }];
  }
  return [
    { cx: f.perna, cy: f.alto, R: MEIO_TRACO, a0: 195, a1: 345, grande: false },
    { cx: f.perna + f.raio, cy: f.alto + f.raio, R: f.raio + MEIO_TRACO, a0: 195, a1: 345, grande: true },
  ];
}

const noArco = (a: Arco, u: number, mais = 0): [number, number] => {
  const ang = (a.a0 + (a.a1 - a.a0) * u) * rad;
  return [a.cx + (a.R + mais) * Math.cos(ang), a.cy + (a.R + mais) * Math.sin(ang)];
};

/** Um ponto qualquer no meio do traço da letra (para confete, estrelas, remendos). */
function noTraco(f: FormaDaLetra, r: () => number, folga = 9): [number, number] {
  const desvio = (r() * 2 - 1) * folga;
  if (f.tipo === 'anel') {
    const ang = r() * Math.PI * 2;
    return [f.cx + (f.r + desvio) * Math.cos(ang), f.cy + (f.r + desvio) * Math.sin(ang)];
  }
  if (f.tipo === 'i') return [f.x + desvio * 0.6, f.alto + r() * (f.baixo - f.alto)];
  if (f.tipo === 's') {
    const a = (f.baixo - f.alto) / 4;
    const u = r();
    const ang = (u < 0.5 ? 25 + 245 * (u / 0.5) : 90 - 245 * ((u - 0.5) / 0.5)) * rad;
    const cy = u < 0.5 ? f.alto + a : f.alto + 3 * a;
    return [f.cx + (f.meia + desvio) * Math.cos(ang), cy - (a + desvio) * Math.sin(ang)];
  }
  if (f.tipo === 'v') {
    const [x0, x1] = r() < 0.5 ? [f.esq, f.meio] : [f.dir, f.meio];
    const t = 0.08 + r() * 0.84;
    const dx = x1 - x0, dy = f.baixo - f.alto, len = Math.hypot(dx, dy);
    return [x0 + dx * t + (-dy / len) * desvio, f.alto + dy * t + (dx / len) * desvio];
  }
  const perna = f.baixo - f.alto, arco = Math.PI * f.raio, direita = f.baixo - (f.alto + f.raio);
  let s = r() * (perna + arco + direita);
  if (s < perna) return [f.perna + desvio, f.alto + s];
  s -= perna;
  if (s < arco) {
    const ang = Math.PI + (s / arco) * Math.PI;
    return [f.perna + f.raio + (f.raio + desvio) * Math.cos(ang), f.alto + f.raio + (f.raio + desvio) * Math.sin(ang)];
  }
  s -= arco;
  return [f.perna + 2 * f.raio + desvio, f.alto + f.raio + s];
}

/** Capa no alto do arco (neve ou gosma): mais grossa no meio, fina nas pontas, borda de fora ondulada. */
function capa(a: Arco, grossura: number, r: () => number): string {
  const n = a.grande ? 28 : 14;
  const fora: string[] = [];
  const dentro: string[] = [];
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const g = grossura * Math.sin(Math.PI * u) ** 0.55 + (k % 3 === 1 ? r() * 2.2 : 0);
    const [x, y] = noArco(a, u, g);
    fora.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    const [xi, yi] = noArco(a, u, -4.5);
    dentro.unshift(`${xi.toFixed(1)} ${yi.toFixed(1)}`);
  }
  return `M${fora.join(' L')} L${dentro.join(' L')} Z`;
}

function Flor({ x, y, cor, giro }: { x: number; y: number; cor: string; giro: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${giro})`}>
      <path d="M0 0 C-7 -1 -12 3 -14 7 C-8 8 -3 6 0 0 Z" fill="#22c55e" />
      <path d="M0 0 C7 -1 12 3 14 7 C8 8 3 6 0 0 Z" fill="#16a34a" />
      <g transform="translate(0 -6)">
        {[0, 72, 144, 216, 288].map((ang) => <ellipse key={ang} cx="0" cy="-5" rx="3.6" ry="5.2" fill={cor} transform={`rotate(${ang})`} />)}
        <circle r="3" fill="#fde047" /><circle cx="-1" cy="-1" r="1" fill="#fff" opacity="0.8" />
      </g>
    </g>
  );
}

const coracao = (x: number, y: number, t: number) =>
  `M${x} ${y + t * 0.9} C${x - t * 1.1} ${y + t * 0.2} ${x - t * 1.05} ${y - t * 0.75} ${x - t * 0.5} ${y - t * 0.75} C${x - t * 0.2} ${y - t * 0.75} ${x} ${y - t * 0.5} ${x} ${y - t * 0.3} C${x} ${y - t * 0.5} ${x + t * 0.2} ${y - t * 0.75} ${x + t * 0.5} ${y - t * 0.75} C${x + t * 1.05} ${y - t * 0.75} ${x + t * 1.1} ${y + t * 0.2} ${x} ${y + t * 0.9} Z`;

const estrela = (x: number, y: number, t: number) => {
  const p: string[] = [];
  for (let k = 0; k < 10; k++) {
    const ang = (-90 + k * 36) * rad, rr = k % 2 ? t * 0.45 : t;
    p.push(`${(x + rr * Math.cos(ang)).toFixed(1)} ${(y + rr * Math.sin(ang)).toFixed(1)}`);
  }
  return `M${p.join(' L')} Z`;
};

const CONFETE = ['#ec4899', '#facc15', '#2dd4bf', '#f97316', '#22c55e', '#60a5fa', '#ffffff'];
const CHITA = ['#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#db2777'];

export function NasLetras({ tipo, forma, semente, id, cores }: { tipo: TipoNasLetras; forma: FormaDaLetra; semente: number; id: string; cores?: string[] }) {
  const r = sorteio(semente);
  const arcos = altos(forma);
  const pecas: ReactNode[] = [];

  switch (tipo) {
    case 'neve': {
      pecas.push(
        <defs key="d">
          <linearGradient id={`${id}-neve`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#d7e3fb" /></linearGradient>
        </defs>,
      );
      arcos.forEach((a, i) => {
        pecas.push(<path key={`n${i}`} d={capa(a, a.grande ? 13 : 9.5, r)} fill={`url(#${id}-neve)`} />);
        pecas.push(<path key={`s${i}`} d={capa(a, 2.5, r)} fill="#a5b8e6" opacity="0.45" transform="translate(0 3)" />);
        // Brilhinhos de gelo na neve.
        for (let k = 0; k < (a.grande ? 3 : 1); k++) {
          const [x, y] = noArco(a, 0.25 + r() * 0.5, 5);
          pecas.push(<circle key={`b${i}-${k}`} cx={x} cy={y} r={1.2} fill="#fff" className="en-letra-cintila" style={{ animationDelay: `${(-r() * 2).toFixed(2)}s` }} />);
        }
      });
      // Raminho de azevinho na neve do primeiro arco grande.
      const grande = arcos.find((a) => a.grande);
      if (grande && semente % 2 === 0) {
        const [x, y] = noArco(grande, 0.28, 8);
        pecas.push(
          <g key="az" transform={`translate(${x} ${y}) rotate(-20)`}>
            <path d="M0 0 C-4 -6 -12 -6 -16 -2 C-12 -2 -10 2 -12 5 C-7 4 -3 3 0 0 Z" fill="#15803d" />
            <path d="M0 0 C4 -6 12 -7 16 -3 C12 -2 11 2 13 5 C8 4 3 3 0 0 Z" fill="#16a34a" />
            <circle cx="-2" cy="-3" r="3" fill="#dc2626" /><circle cx="3" cy="-3.5" r="3" fill="#ef4444" /><circle cx="0.5" cy="-7" r="3" fill="#b91c1c" />
          </g>,
        );
      }
      break;
    }
    case 'gosma': {
      pecas.push(
        <defs key="d">
          <linearGradient id={`${id}-gosma`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bef264" /><stop offset="1" stopColor="#4d7c0f" /></linearGradient>
        </defs>,
      );
      arcos.forEach((a, i) => {
        pecas.push(<path key={`g${i}`} d={capa(a, a.grande ? 7 : 5, r)} fill={`url(#${id}-gosma)`} />);
        const pingos = a.grande ? 3 : 1;
        for (let k = 0; k < pingos; k++) {
          const [x, y] = noArco(a, 0.15 + ((k + r() * 0.6) / pingos) * 0.7, -3);
          const L = 10 + r() * 22, w = 2.6 + r() * 1.4;
          pecas.push(
            <path key={`p${i}-${k}`} className="en-letra-pingo" style={{ animationDelay: `${(r() * 1.5).toFixed(2)}s` }}
              d={`M${x - w} ${y} C${x - w} ${y + L * 0.6} ${x - w * 1.6} ${y + L} ${x} ${y + L + 3} C${x + w * 1.6} ${y + L} ${x + w} ${y + L * 0.6} ${x + w} ${y} Z`}
              fill={`url(#${id}-gosma)`} />,
          );
        }
        const [hx, hy] = noArco(a, 0.35, a.grande ? 4 : 3);
        pecas.push(<ellipse key={`h${i}`} cx={hx} cy={hy} rx={a.grande ? 6 : 3} ry={1.6} fill="#fff" opacity="0.55" />);
      });
      // Aranhinha descendo no fio, dentro do "n".
      if (forma.tipo === 'n') {
        const x = forma.perna + forma.raio, y0 = forma.alto + forma.raio - forma.raio + MEIO_TRACO;
        pecas.push(
          <g key="ar" className="en-letra-aranha">
            <path d={`M${x} ${y0} V${y0 + 46}`} stroke="#e9e5ff" strokeOpacity="0.7" strokeWidth="1" />
            <g transform={`translate(${x} ${y0 + 52})`}>
              <path d="M-4 -2 L-10 -7 M-4 0 L-11 0 M-4 2 L-10 7 M4 -2 L10 -7 M4 0 L11 0 M4 2 L10 7" stroke="#1a0f2e" strokeWidth="1.6" strokeLinecap="round" />
              <ellipse rx="5.5" ry="6.5" fill="#1a0f2e" />
              <circle cx="-2" cy="-1.5" r="1.4" fill="#fff" /><circle cx="2" cy="-1.5" r="1.4" fill="#fff" />
            </g>
          </g>,
        );
      }
      break;
    }
    case 'flores': {
      const paleta = cores ?? ['#f9a8d4', '#fde68a', '#c4b5fd', '#fda4af'];
      arcos.forEach((a, i) => {
        const n = a.grande ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const u = n === 1 ? 0.5 : 0.28 + k * 0.44;
          const [x, y] = noArco(a, u, 1);
          const ang = a.a0 + (a.a1 - a.a0) * u + 90;
          pecas.push(<Flor key={`f${i}-${k}`} x={x} y={y} cor={paleta[(i * 2 + k + semente) % paleta.length]} giro={ang} />);
        }
      });
      break;
    }
    case 'coracoes': {
      const paleta = cores ?? ['#ef233c', '#ec4899', '#fda4af'];
      arcos.forEach((a, i) => {
        const [x, y] = noArco(a, 0.3 + r() * 0.4, 7);
        pecas.push(<path key={`c${i}`} d={coracao(x, y, 8)} fill={paleta[(i + semente) % paleta.length]} stroke="#fff" strokeWidth="1.4" transform={`rotate(${(r() * 30 - 15).toFixed(0)} ${x} ${y})`} />);
      });
      for (let k = 0; k < 2; k++) {
        const [x, y] = noTraco(forma, r, 4);
        pecas.push(<path key={`a${k}`} d={coracao(x, y, 5)} fill="#fff" opacity="0.85" />);
      }
      break;
    }
    case 'confete': {
      const paleta = cores ?? CONFETE;
      for (let k = 0; k < 16; k++) {
        const [x, y] = noTraco(forma, r);
        const c = paleta[k % paleta.length];
        pecas.push(k % 4 === 0
          ? <circle key={k} cx={x} cy={y} r={2.2} fill={c} />
          : <rect key={k} x={x - 3.5} y={y - 1.3} width={7} height={2.6} rx={1.3} fill={c} transform={`rotate(${(r() * 180).toFixed(0)} ${x} ${y})`} />);
      }
      break;
    }
    case 'ouro': {
      for (let k = 0; k < 18; k++) {
        const [x, y] = noTraco(forma, r);
        pecas.push(<circle key={k} cx={x} cy={y} r={0.9 + r() * 1.4} fill={k % 3 ? '#fde68a' : '#fff8d6'} />);
      }
      for (let k = 0; k < 2; k++) {
        const [x, y] = noTraco(forma, r, 3);
        pecas.push(<path key={`e${k}`} d={estrela(x, y, 6)} fill="#f4c542" stroke="#fff6cf" strokeWidth="0.8" className="en-letra-cintila" style={{ animationDelay: `${(-r() * 2).toFixed(2)}s` }} />);
      }
      break;
    }
    case 'estrelas': {
      for (let k = 0; k < 3; k++) {
        const [x, y] = noTraco(forma, r, 3);
        pecas.push(<path key={k} d={estrela(x, y, 6.5)} fill={k % 2 ? '#fde68a' : '#93c5fd'} stroke="#fff" strokeWidth="0.8" transform={`rotate(${(r() * 30).toFixed(0)} ${x} ${y})`} />);
      }
      break;
    }
    case 'remendos': {
      for (let k = 0; k < 2; k++) {
        const [x, y] = noTraco(forma, r, 2);
        const c = CHITA[(k + semente) % CHITA.length];
        const giro = (r() * 40 - 20).toFixed(0);
        pecas.push(
          <g key={k} transform={`rotate(${giro} ${x} ${y})`}>
            <rect x={x - 7} y={y - 7} width={14} height={14} rx={1.5} fill={c} />
            <g fill="#fff" opacity="0.8"><circle cx={x - 3} cy={y - 3} r={1.2} /><circle cx={x + 3} cy={y + 1} r={1.2} /><circle cx={x - 2} cy={y + 4} r={1} /></g>
            <rect x={x - 6} y={y - 6} width={12} height={12} rx={1} fill="none" stroke="#fef3c7" strokeWidth="0.9" strokeDasharray="2 1.6" />
          </g>,
        );
      }
      break;
    }
  }
  return <g className={`en-nas-letras en-nas-letras-${tipo}`}>{pecas}</g>;
}

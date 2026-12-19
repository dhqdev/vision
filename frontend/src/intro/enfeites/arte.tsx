/**
 * Desenhos dos enfeites de cada época (SVG feitos à mão, nada de banco de imagens).
 * Cada peça desenha na própria caixa (viewBox) e o tamanho vem do CSS.
 */
import type { ReactNode } from 'react';

type Cor = { claro: string; meio: string; escuro: string };
const CORES: Record<string, Cor> = {
  vermelho: { claro: '#ff8fa3', meio: '#ef233c', escuro: '#8d0801' },
  dourado: { claro: '#fff3b0', meio: '#f4c542', escuro: '#a26b00' },
  verde: { claro: '#a7f3d0', meio: '#10b981', escuro: '#065f46' },
  azul: { claro: '#bae6fd', meio: '#38bdf8', escuro: '#075985' },
  violeta: { claro: '#e9d5ff', meio: '#a855f7', escuro: '#581c87' },
  rosa: { claro: '#fbcfe8', meio: '#ec4899', escuro: '#831843' },
  laranja: { claro: '#fed7aa', meio: '#f97316', escuro: '#7c2d12' },
  prata: { claro: '#ffffff', meio: '#cbd5e1', escuro: '#475569' },
  amarelo: { claro: '#fef9c3', meio: '#facc15', escuro: '#854d0e' },
  turquesa: { claro: '#ccfbf1', meio: '#2dd4bf', escuro: '#115e59' },
  lilas: { claro: '#f3e8ff', meio: '#c4b5fd', escuro: '#6d28d9' },
  marinho: { claro: '#bfdbfe', meio: '#3b5bdb', escuro: '#1e2a78' },
  pessego: { claro: '#ffe4e6', meio: '#fda4af', escuro: '#9f1239' },
  menta: { claro: '#ecfdf5', meio: '#86efac', escuro: '#166534' },
  ceu: { claro: '#f0f9ff', meio: '#93c5fd', escuro: '#1d4ed8' },
};

function Svg({ vb, children, className }: { vb: string; children: ReactNode; className?: string }) {
  return <svg className={className} viewBox={vb} aria-hidden="true" focusable="false">{children}</svg>;
}

/** Degradê radial de "vidro": claro no alto à esquerda, escuro embaixo. */
function Vidro({ id, c }: { id: string; c: Cor }) {
  return (
    <radialGradient id={id} cx="0.35" cy="0.3" r="0.8">
      <stop offset="0" stopColor={c.claro} />
      <stop offset="0.45" stopColor={c.meio} />
      <stop offset="1" stopColor={c.escuro} />
    </radialGradient>
  );
}
function Faixa({ id, c, vertical = true }: { id: string; c: Cor; vertical?: boolean }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2={vertical ? '0' : '1'} y2={vertical ? '1' : '0'}>
      <stop offset="0" stopColor={c.claro} />
      <stop offset="0.5" stopColor={c.meio} />
      <stop offset="1" stopColor={c.escuro} />
    </linearGradient>
  );
}

/* ───────── varal (o que vai pendurado no fio de cima) ───────── */

export function Lampada({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-lamp-${cor}`;
  return (
    <Svg vb="0 0 24 40">
      <defs><Vidro id={id} c={c} /></defs>
      <rect x="7.5" y="0" width="9" height="9" rx="2" fill="#2f3b2f" />
      <rect x="7.5" y="5" width="9" height="1.4" fill="#4b5d4b" />
      <path d="M12 7c6 0 9.5 8 9.5 16 0 8-4.5 15-9.5 15S2.5 31 2.5 23C2.5 15 6 7 12 7Z" fill={`url(#${id})`} />
      <ellipse cx="8.5" cy="17" rx="2.2" ry="5" fill="#fff" opacity="0.65" transform="rotate(12 8.5 17)" />
    </Svg>
  );
}

export function Bandeirinha({ cor, padrao = 0 }: { cor: string; padrao?: number }) {
  const c = CORES[cor]; const id = `en-band-${cor}`;
  return (
    <Svg vb="0 0 30 40">
      <defs><Faixa id={id} c={c} vertical={false} /></defs>
      <path d="M0 0H30V40L15 30L0 40Z" fill={`url(#${id})`} />
      {padrao === 1 && <g fill="#fff" opacity="0.55">{[6, 15, 24].map((x) => [8, 17].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="2" />))}</g>}
      {padrao === 2 && <path d="M0 10H30M0 20H30M10 0V30M20 0V33" stroke="#fff" strokeOpacity="0.35" strokeWidth="2.2" />}
      {padrao === 3 && <path d="M3 25 L15 6 L27 25Z" fill="#fff" opacity="0.28" />}
      <path d="M0 0H30V4H0Z" fill="#000" opacity="0.15" />
    </Svg>
  );
}

export function Flamula({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-flam-${cor}`;
  return (
    <Svg vb="0 0 30 38">
      <defs><Faixa id={id} c={c} vertical={false} /></defs>
      <path d="M1 0H29L15 37Z" fill={`url(#${id})`} />
      <path d="M1 0H15L15 37Z" fill="#fff" opacity="0.14" />
    </Svg>
  );
}

export function Coracao({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-cor-${cor}`;
  return (
    <Svg vb="0 0 32 30">
      <defs><Vidro id={id} c={c} /></defs>
      <path d="M16 29C7 22 1 16.5 1 10A7.5 7.5 0 0 1 16 6.5 7.5 7.5 0 0 1 31 10c0 6.5-6 12-15 19Z" fill={`url(#${id})`} />
      <ellipse cx="8.5" cy="9" rx="3" ry="2" fill="#fff" opacity="0.7" transform="rotate(-30 8.5 9)" />
    </Svg>
  );
}

export function Estrela({ cor = 'dourado' }: { cor?: string }) {
  const c = CORES[cor]; const id = `en-est-${cor}`;
  return (
    <Svg vb="0 0 40 40">
      <defs><Vidro id={id} c={c} /></defs>
      <path d="M20 2.5l5.1 11.4 12.4 1.3-9.3 8.3 2.7 12.2L20 29.4 9.1 35.7l2.7-12.2-9.3-8.3 12.4-1.3Z" fill={`url(#${id})`} stroke={c.escuro} strokeOpacity="0.35" strokeWidth="1" strokeLinejoin="round" />
      <path d="M20 6l3.4 8.6L20 20Z" fill="#fff" opacity="0.5" />
    </Svg>
  );
}

export function Flor({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-flor-${cor}`;
  return (
    <Svg vb="0 0 40 40">
      <defs><Vidro id={id} c={c} /></defs>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="20" cy="10" rx="7.5" ry="10" fill={`url(#${id})`} transform={`rotate(${a} 20 20)`} />)}
      <circle cx="20" cy="20" r="6" fill="#fde047" />
      <circle cx="18" cy="18" r="2" fill="#fff" opacity="0.7" />
    </Svg>
  );
}

/* ───────── pendentes (pendurados num fio, dos lados) ───────── */

export function Bola({ cor, enfeite = 0 }: { cor: string; enfeite?: number }) {
  const c = CORES[cor]; const id = `en-bola-${cor}`;
  return (
    <Svg vb="0 0 60 74">
      <defs><Vidro id={id} c={c} /><linearGradient id="en-tampa" x1="0" x2="1"><stop offset="0" stopColor="#a26b00" /><stop offset="0.5" stopColor="#ffe08a" /><stop offset="1" stopColor="#8a5a00" /></linearGradient></defs>
      <circle cx="30" cy="5" r="3.5" fill="none" stroke="#e5c15b" strokeWidth="2" />
      <rect x="22" y="8" width="16" height="9" rx="2" fill="url(#en-tampa)" />
      <circle cx="30" cy="45" r="27" fill={`url(#${id})`} />
      {enfeite === 1 && <path d="M4 42c8 5 17 5 26 0s18-5 26 0M5 52c8 5 17 5 25 0s17-5 25 0" stroke="#fff" strokeOpacity="0.55" strokeWidth="3" fill="none" />}
      {enfeite === 2 && <g fill="#fff" opacity="0.6">{[[16, 40], [30, 34], [44, 40], [22, 54], [38, 54], [30, 64]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.6" />)}</g>}
      {enfeite === 3 && <path d="M30 26l3.5 8 8.5.8-6.4 5.6 1.9 8.4L30 44.5 22.5 49l1.9-8.4-6.4-5.6 8.5-.8Z" fill="#fff8d6" opacity="0.8" transform="translate(0 6)" />}
      <ellipse cx="20" cy="33" rx="6" ry="9" fill="#fff" opacity="0.55" transform="rotate(30 20 33)" />
      <circle cx="40" cy="60" r="10" fill="#fff" opacity="0.08" />
    </Svg>
  );
}

export function Globo() {
  return (
    <Svg vb="0 0 64 70">
      <defs>
        <radialGradient id="en-globo" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" /><stop offset="0.5" stopColor="#c7c9d9" /><stop offset="1" stopColor="#3f3d56" /></radialGradient>
        <clipPath id="en-globo-c"><circle cx="32" cy="38" r="28" /></clipPath>
      </defs>
      <rect x="29" y="0" width="6" height="10" rx="2" fill="#8b8fa8" />
      <circle cx="32" cy="38" r="28" fill="url(#en-globo)" />
      <g clipPath="url(#en-globo-c)" stroke="#1f1d33" strokeOpacity="0.45" strokeWidth="1.2" fill="none">
        {[-20, -12, -4, 4, 12, 20].map((d) => <ellipse key={d} cx="32" cy="38" rx={Math.max(1, 28 - Math.abs(d) * 1.1)} ry="28" transform={`translate(${d} 0)`} />)}
        {[16, 24, 32, 40, 48, 56, 64].map((y) => <path key={y} d={`M0 ${y}H64`} />)}
      </g>
      <g fill="#fff">{[[20, 26], [26, 22], [16, 34], [42, 48], [36, 30]].map(([x, y], i) => <rect key={i} x={x} y={y} width="4" height="4" opacity={0.5 + (i % 2) * 0.4} />)}</g>
    </Svg>
  );
}

export function Mascara({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-masc-${cor}`;
  return (
    <Svg vb="0 0 90 70">
      <defs><Faixa id={id} c={c} vertical={false} /></defs>
      {/* Plumas do lado. */}
      {[-30, -12, 6].map((a, i) => (
        <path key={a} d="M70 30C64 14 66 4 74 0c4 10 4 22-4 30Z" fill={[CORES.dourado.meio, CORES.turquesa.meio, CORES.rosa.meio][i]} transform={`rotate(${a} 70 30)`} />
      ))}
      <path d="M6 30c8-12 22-14 39-8 17-6 31-4 39 8-3 15-13 24-26 22-7-1-10-6-13-10-3 4-6 9-13 10C19 54 9 45 6 30Z" fill={`url(#${id})`} />
      <path d="M16 32c5-5 13-6 19-1-4 6-14 7-19 1ZM55 31c6-5 14-4 19 1-5 6-15 5-19-1Z" fill="#1b0f2e" />
      <g fill="#fff" opacity="0.8">{[12, 24, 45, 66, 78].map((x, i) => <circle key={x} cx={x} cy={i % 2 ? 44 : 26} r="1.8" />)}</g>
      <path d="M8 30c8-10 20-12 37-6" stroke="#fff" strokeOpacity="0.5" strokeWidth="2" fill="none" />
      <path d="M45 52v16" stroke={c.escuro} strokeWidth="3" strokeLinecap="round" />
    </Svg>
  );
}

export function Lanterna({ cor }: { cor: string }) {
  const c = CORES[cor]; const id = `en-lant-${cor}`;
  return (
    <Svg vb="0 0 50 72">
      <defs><Vidro id={id} c={c} /></defs>
      <rect x="17" y="4" width="16" height="7" rx="2" fill="#3b2a1a" />
      <ellipse cx="25" cy="38" rx="22" ry="27" fill={`url(#${id})`} />
      <g stroke={c.escuro} strokeOpacity="0.35" strokeWidth="1.5" fill="none">
        {[-16, -8, 0, 8, 16].map((d) => <ellipse key={d} cx="25" cy="38" rx={Math.max(1, 22 - Math.abs(d) * 1.2)} ry="27" transform={`translate(${d * 0.2} 0)`} />)}
      </g>
      <ellipse cx="25" cy="40" rx="9" ry="13" fill="#fff8c5" opacity="0.55" />
      <rect x="18" y="63" width="14" height="5" rx="2" fill="#3b2a1a" />
      <path d="M25 68v4" stroke="#f59e0b" strokeWidth="2" />
    </Svg>
  );
}

export function Morcego() {
  return (
    <Svg vb="0 0 90 46">
      <path d="M45 14c-4 0-7 3-8 6-6-8-17-12-30-9 7 3 10 8 9 14 4-3 10-3 13 1 2-4 7-5 10-2 2 6 4 10 6 10s4-4 6-10c3-3 8-2 10 2 3-4 9-4 13-1-1-6 2-11 9-14-13-3-24 1-30 9-1-3-4-6-8-6Z" fill="#1a1030" />
      <path d="M40 8l2 7M50 8l-2 7" stroke="#1a1030" strokeWidth="3" strokeLinecap="round" />
      <circle cx="41.5" cy="21" r="2.6" fill="#ffe066" /><circle cx="48.5" cy="21" r="2.6" fill="#ffe066" />
      <circle cx="42" cy="21.5" r="1.1" fill="#1a1030" /><circle cx="49" cy="21.5" r="1.1" fill="#1a1030" />
    </Svg>
  );
}

export function Aranha() {
  return (
    <Svg vb="0 0 40 34">
      <g stroke="#1a1030" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <path d="M14 16C8 12 5 8 2 9M14 19C7 18 4 16 1 18M15 22C9 24 6 27 3 29M16 24C12 28 11 31 9 33" />
        <path d="M26 16c6-4 9-8 12-7M26 19c7-1 10-3 13-1M25 22c6 2 9 5 12 7M24 24c4 4 5 7 7 9" />
      </g>
      <ellipse cx="20" cy="20" rx="8" ry="9" fill="#1a1030" />
      <circle cx="17" cy="18" r="2.6" fill="#fff" /><circle cx="23" cy="18" r="2.6" fill="#fff" />
      <circle cx="17.4" cy="18.6" r="1.2" fill="#1a1030" /><circle cx="23.4" cy="18.6" r="1.2" fill="#1a1030" />
    </Svg>
  );
}

export function Ovo({ cor, enfeite = 0 }: { cor: string; enfeite?: number }) {
  const c = CORES[cor]; const id = `en-ovo-${cor}`;
  return (
    <Svg vb="0 0 40 52">
      <defs><Vidro id={id} c={c} /><clipPath id="en-ovo-c"><path d="M20 1C30 1 39 18 39 32 39 44 30 51 20 51S1 44 1 32C1 18 10 1 20 1Z" /></clipPath></defs>
      <path d="M20 1C30 1 39 18 39 32 39 44 30 51 20 51S1 44 1 32C1 18 10 1 20 1Z" fill={`url(#${id})`} />
      <g clipPath="url(#en-ovo-c)">
        {enfeite === 0 && <path d="M0 24l5-5 5 5 5-5 5 5 5-5 5 5 5-5 5 5M0 34l5-5 5 5 5-5 5 5 5-5 5 5 5-5 5 5" stroke="#fff" strokeWidth="2.6" fill="none" opacity="0.8" />}
        {enfeite === 1 && <g fill="#fff" opacity="0.75">{[[10, 20], [20, 16], [30, 20], [8, 32], [20, 30], [32, 32], [14, 42], [26, 42]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.4" />)}</g>}
        {enfeite === 2 && <><rect x="0" y="24" width="40" height="7" fill="#fff" opacity="0.7" /><rect x="0" y="35" width="40" height="3" fill="#fff" opacity="0.5" /></>}
      </g>
      <ellipse cx="13" cy="14" rx="3.5" ry="6" fill="#fff" opacity="0.55" transform="rotate(20 13 14)" />
    </Svg>
  );
}

export function Balao({ cor, coracao = false }: { cor: string; coracao?: boolean }) {
  const c = CORES[cor]; const id = `en-bal-${cor}`;
  return (
    <Svg vb="0 0 50 66">
      <defs><Vidro id={id} c={c} /></defs>
      {coracao
        ? <path d="M25 56C11 46 2 37 2 26A11 11 0 0 1 25 20a11 11 0 0 1 23 6c0 11-9 20-23 30Z" fill={`url(#${id})`} />
        : <ellipse cx="25" cy="27" rx="22" ry="26" fill={`url(#${id})`} />}
      <path d="M22 56l3-3 3 3-3 3Z" fill={c.escuro} />
      <ellipse cx="16" cy="16" rx="4.5" ry="8" fill="#fff" opacity="0.55" transform="rotate(25 16 16)" />
      <path d="M25 59c-3 3 3 4 0 7" stroke="#e2e8f0" strokeOpacity="0.7" strokeWidth="1.2" fill="none" />
    </Svg>
  );
}

/* ───────── cantos (no chão, à esquerda e à direita) ───────── */

export function ArvoreDeNatal() {
  return (
    <Svg vb="0 0 200 270" className="en-arvore">
      <defs>
        <linearGradient id="en-pinho" x1="0" x2="1"><stop offset="0" stopColor="#1f7a4d" /><stop offset="0.55" stopColor="#15603b" /><stop offset="1" stopColor="#0b3d26" /></linearGradient>
        <radialGradient id="en-luz-arv"><stop offset="0" stopColor="#fff7cc" /><stop offset="1" stopColor="#fff7cc" stopOpacity="0" /></radialGradient>
      </defs>
      <rect x="88" y="222" width="24" height="34" rx="4" fill="#6b3f1f" />
      <path d="M100 150 L178 236 Q100 252 22 236Z" fill="url(#en-pinho)" />
      <path d="M100 96 L162 176 Q100 190 38 176Z" fill="url(#en-pinho)" />
      <path d="M100 40 L146 116 Q100 128 54 116Z" fill="url(#en-pinho)" />
      <path d="M100 40 L54 116 Q76 122 100 123Z M100 96L38 176Q66 184 100 186Z M100 150L22 236Q58 246 100 248Z" fill="#fff" opacity="0.06" />
      <g fill="none" stroke="#f4c542" strokeWidth="3" strokeLinecap="round" opacity="0.9">
        <path d="M62 108q40 14 78-6" /><path d="M48 166q52 18 104-8" /><path d="M34 226q66 20 132-10" />
      </g>
      <g className="en-arvore-luzes">
        {[[78, 100, '#ef233c'], [120, 92, '#38bdf8'], [100, 110, '#facc15'], [60, 160, '#a855f7'], [96, 170, '#ef233c'], [138, 158, '#10b981'], [48, 218, '#facc15'], [90, 232, '#38bdf8'], [130, 226, '#ec4899'], [160, 214, '#f97316']].map(([x, y, cor], i) => (
          <g key={i} className="en-pisca" style={{ animationDelay: `${(i * 0.37) % 1.6}s` }}>
            <circle cx={x as number} cy={y as number} r="11" fill="url(#en-luz-arv)" opacity="0.7" />
            <circle cx={x as number} cy={y as number} r="5" fill={cor as string} />
            <circle cx={(x as number) - 1.5} cy={(y as number) - 1.5} r="1.6" fill="#fff" opacity="0.8" />
          </g>
        ))}
      </g>
      <g className="en-estrela-topo">
        <circle cx="100" cy="34" r="26" fill="url(#en-luz-arv)" />
        <path d="M100 12l6.4 14.3 15.6 1.6-11.7 10.4 3.4 15.3L100 45.7l-13.7 7.9 3.4-15.3L78 27.9l15.6-1.6Z" fill="#ffd84d" stroke="#b7791f" strokeWidth="1.5" strokeLinejoin="round" />
      </g>
    </Svg>
  );
}

function Caixa({ x, y, w, h, cor, fita }: { x: number; y: number; w: number; h: number; cor: string; fita: string }) {
  const c = CORES[cor];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="4" fill={c.meio} />
      <rect x={x} y={y} width={w} height={h * 0.22} rx="4" fill={c.claro} opacity="0.55" />
      <rect x={x + w / 2 - 6} y={y} width="12" height={h} fill={fita} />
      <rect x={x} y={y + h * 0.22} width={w} height="4" fill="#000" opacity="0.12" />
      <path d={`M${x + w / 2} ${y} c-18 -16 -30 -4 -14 2 M${x + w / 2} ${y} c18 -16 30 -4 14 2`} stroke={fita} strokeWidth="7" fill="none" strokeLinecap="round" />
    </g>
  );
}

export function Presentes({ paleta = ['vermelho', 'violeta', 'verde'] }: { paleta?: string[] }) {
  return (
    <Svg vb="0 0 200 170">
      <Caixa x={12} y={86} w={84} h={80} cor={paleta[0]} fita="#ffd84d" />
      <Caixa x={104} y={104} w={84} h={62} cor={paleta[1]} fita="#fff" />
      <Caixa x={60} y={36} w={68} h={52} cor={paleta[2]} fita="#ffd84d" />
    </Svg>
  );
}

export function Pandeiro() {
  return (
    <Svg vb="0 0 130 130">
      <defs><radialGradient id="en-pele" cx="0.4" cy="0.35"><stop offset="0" stopColor="#fffaf0" /><stop offset="1" stopColor="#e8d5b0" /></radialGradient></defs>
      <circle cx="65" cy="65" r="58" fill="#8b4513" />
      <circle cx="65" cy="65" r="50" fill="url(#en-pele)" />
      <path d="M38 60c10-14 28-20 46-12" stroke="#ec4899" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M44 76c14 10 32 10 44-4" stroke="#facc15" strokeWidth="5" fill="none" strokeLinecap="round" />
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <g key={a} transform={`rotate(${a} 65 65)`}>
          <rect x="57" y="3" width="16" height="10" rx="2" fill="#5a2d0c" />
          <ellipse cx="65" cy="8" rx="9" ry="3.5" fill="#e2e8f0" stroke="#94a3b8" />
        </g>
      ))}
    </Svg>
  );
}

export function Plumas() {
  const cores = ['#ec4899', '#facc15', '#2dd4bf', '#a855f7', '#f97316', '#38bdf8', '#ef233c'];
  return (
    <Svg vb="0 0 180 170">
      {cores.map((c, i) => {
        const a = -60 + i * 20;
        return (
          <g key={c} transform={`rotate(${a} 90 165)`}>
            <path d="M90 165C76 120 74 60 90 10c16 50 14 110 0 155Z" fill={c} />
            <path d="M90 165V22" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.6" />
            <path d="M90 40c-6 4-9 10-10 18M90 60c6 4 9 10 10 18M90 84c-6 4-8 10-9 18" stroke="#fff" strokeOpacity="0.3" strokeWidth="1.2" fill="none" />
          </g>
        );
      })}
      <circle cx="90" cy="160" r="12" fill="#f4c542" />
      <circle cx="86" cy="156" r="3.5" fill="#fff" opacity="0.7" />
    </Svg>
  );
}

export function Grama({ largura = 200 }: { largura?: number }) {
  const folhas = Array.from({ length: Math.round(largura / 7) }, (_, i) => i * 7);
  return (
    <Svg vb={`0 0 ${largura} 40`}>
      {folhas.map((x, i) => <path key={x} d={`M${x} 40 Q${x + 2} ${18 - (i % 3) * 6} ${x + 5 + (i % 2) * 3} ${6 + (i % 4) * 4} Q${x + 6} 24 ${x + 9} 40Z`} fill={i % 2 ? '#4ade80' : '#22c55e'} />)}
    </Svg>
  );
}

export function CestaDeOvos() {
  return (
    <Svg vb="0 0 200 170">
      <defs><linearGradient id="en-cesta" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d4a373" /><stop offset="1" stopColor="#7f5539" /></linearGradient></defs>
      <path d="M40 80C40 10 160 10 160 80" stroke="#a47148" strokeWidth="9" fill="none" />
      {[['rosa', 1, 62, 52, -14], ['ceu', 0, 92, 44, 4], ['menta', 2, 120, 52, 16], ['amarelo', 1, 78, 58, -4], ['lilas', 0, 106, 60, 10]].map(([cor, e, x, y, a], i) => (
        <g key={i} transform={`translate(${x as number - 20} ${y as number - 26}) rotate(${a} 20 26)`}><Ovo cor={cor as string} enfeite={e as number} /></g>
      ))}
      <path d="M24 84h152l-14 74c-1 6-6 10-12 10H50c-6 0-11-4-12-10Z" fill="url(#en-cesta)" />
      <g stroke="#5c3d2e" strokeOpacity="0.45" strokeWidth="2.5" fill="none">
        <path d="M28 102h144M31 120h138M34 138h132M37 154h126" />
        {[50, 72, 94, 116, 138, 160].map((x) => <path key={x} d={`M${x} 86l-4 80`} />)}
      </g>
      <rect x="20" y="78" width="160" height="12" rx="6" fill="#b5835a" />
    </Svg>
  );
}

export function Coelho() {
  return (
    <Svg vb="0 0 140 180">
      <defs><radialGradient id="en-pelo" cx="0.4" cy="0.35"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#e2d9f3" /></radialGradient></defs>
      <ellipse cx="50" cy="40" rx="13" ry="38" fill="url(#en-pelo)" transform="rotate(-12 50 40)" />
      <ellipse cx="50" cy="42" rx="6" ry="28" fill="#fbcfe8" transform="rotate(-12 50 42)" />
      <ellipse cx="88" cy="40" rx="13" ry="38" fill="url(#en-pelo)" transform="rotate(14 88 40)" />
      <ellipse cx="88" cy="42" rx="6" ry="28" fill="#fbcfe8" transform="rotate(14 88 42)" />
      <ellipse cx="70" cy="138" rx="48" ry="42" fill="url(#en-pelo)" />
      <circle cx="70" cy="88" r="36" fill="url(#en-pelo)" />
      <ellipse cx="57" cy="84" rx="4.5" ry="6" fill="#2b1d3a" /><ellipse cx="83" cy="84" rx="4.5" ry="6" fill="#2b1d3a" />
      <circle cx="55.5" cy="82" r="1.6" fill="#fff" /><circle cx="81.5" cy="82" r="1.6" fill="#fff" />
      <path d="M66 96l4 3 4-3" stroke="#f472b6" strokeWidth="3" strokeLinecap="round" fill="none" />
      <ellipse cx="48" cy="98" rx="6" ry="3.5" fill="#fbcfe8" /><ellipse cx="92" cy="98" rx="6" ry="3.5" fill="#fbcfe8" />
      <ellipse cx="46" cy="172" rx="16" ry="8" fill="#fff" /><ellipse cx="94" cy="172" rx="16" ry="8" fill="#fff" />
    </Svg>
  );
}

export function Buque({ paleta = ['rosa', 'vermelho', 'lilas', 'pessego'] }: { paleta?: string[] }) {
  const flores: [number, number, number][] = [[60, 60, -18], [100, 44, 0], [140, 60, 18], [80, 84, -8], [122, 82, 10]];
  return (
    <Svg vb="0 0 200 200">
      <g stroke="#15803d" strokeWidth="5" strokeLinecap="round" fill="none">
        {flores.map(([x, y], i) => <path key={i} d={`M100 190 Q${(x + 100) / 2} ${(y + 190) / 2 + 10} ${x} ${y + 18}`} />)}
      </g>
      {[[64, 130, -40], [136, 128, 40], [92, 150, -20], [110, 150, 20]].map(([x, y, a], i) => <ellipse key={i} cx={x} cy={y} rx="9" ry="22" fill="#22c55e" transform={`rotate(${a} ${x} ${y})`} />)}
      {flores.map(([x, y, a], i) => {
        const c = CORES[paleta[i % paleta.length]];
        return (
          <g key={i} transform={`rotate(${a} ${x} ${y + 10})`}>
            <path d={`M${x - 18} ${y - 4} Q${x - 20} ${y + 26} ${x} ${y + 26} Q${x + 20} ${y + 26} ${x + 18} ${y - 4} L${x + 9} ${y + 6} L${x} ${y - 10} L${x - 9} ${y + 6} Z`} fill={c.meio} />
            <path d={`M${x - 18} ${y - 4} L${x - 9} ${y + 6} L${x} ${y - 10} Q${x - 4} ${y + 20} ${x - 14} ${y + 18}Z`} fill={c.claro} opacity="0.55" />
          </g>
        );
      })}
      <path d="M70 160 L100 196 L130 160 Q100 172 70 160Z" fill="#f9a8d4" />
      <path d="M86 172 q14 -8 28 0" stroke="#fff" strokeWidth="3" fill="none" />
    </Svg>
  );
}

export function Fogueira() {
  return (
    <Svg vb="0 0 180 170" className="en-fogueira">
      <defs>
        <radialGradient id="en-fogo-luz" cy="0.75"><stop offset="0" stopColor="#ffb347" stopOpacity="0.7" /><stop offset="1" stopColor="#ff7b00" stopOpacity="0" /></radialGradient>
        <linearGradient id="en-chama1" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff4500" /><stop offset="0.6" stopColor="#ff8c00" /><stop offset="1" stopColor="#ffd000" /></linearGradient>
        <linearGradient id="en-chama2" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ffb000" /><stop offset="1" stopColor="#fff3a0" /></linearGradient>
      </defs>
      <ellipse cx="90" cy="120" rx="90" ry="60" fill="url(#en-fogo-luz)" />
      <g className="en-chamas">
        <path className="en-chama en-chama-a" d="M90 140C52 134 48 98 66 74c2 14 10 18 14 14-6-24 6-46 26-58-4 18 4 28 14 36 8-8 8-18 6-26 16 14 24 34 18 62-4 22-26 38-54 38Z" fill="url(#en-chama1)" />
        <path className="en-chama en-chama-b" d="M90 140c-20-4-24-24-14-40 2 8 8 10 10 6-2-14 6-26 16-32-2 10 2 16 8 20 4-4 6-10 4-14 10 10 12 22 8 36-4 14-16 24-32 24Z" fill="url(#en-chama2)" />
      </g>
      <g>
        <rect x="30" y="132" width="120" height="16" rx="8" fill="#7c4a24" transform="rotate(-14 90 140)" />
        <rect x="30" y="132" width="120" height="16" rx="8" fill="#8b5a2b" transform="rotate(14 90 140)" />
        <rect x="40" y="148" width="100" height="14" rx="7" fill="#6b3f1f" />
        <circle cx="42" cy="155" r="6" fill="#c08552" /><circle cx="138" cy="155" r="6" fill="#c08552" />
      </g>
    </Svg>
  );
}

export function Milho() {
  return (
    <Svg vb="0 0 150 170">
      {[[-18, 50], [6, 78], [26, 102]].map(([a, x], k) => (
        <g key={k} transform={`rotate(${a} ${x} 160)`}>
          <path d={`M${x} 160c-26-10-30-60-14-96 4 30 10 60 14 96Z`} fill="#65a30d" />
          <ellipse cx={x} cy="90" rx="15" ry="52" fill="#facc15" />
          <g fill="#fde68a">{Array.from({ length: 18 }, (_, i) => <circle key={i} cx={x - 7 + (i % 3) * 7} cy={50 + Math.floor(i / 3) * 14} r="3.6" />)}</g>
          <path d={`M${x} 160c26-12 28-62 12-98-2 32-8 62-12 98Z`} fill="#84cc16" />
        </g>
      ))}
    </Svg>
  );
}

export function PresenteGravata() {
  return (
    <Svg vb="0 0 170 160">
      <rect x="15" y="54" width="140" height="102" rx="8" fill="#1e3a8a" />
      <rect x="15" y="54" width="140" height="22" rx="8" fill="#3b82f6" />
      <path d="M85 54 L76 70 L85 150 L94 70Z" fill="#f4c542" />
      <path d="M76 54h18l-5 14h-8Z" fill="#b7791f" />
      <path d="M85 54c-22-26-46-14-24 0ZM85 54c22-26 46-14 24 0Z" fill="#f4c542" />
      <g fill="#fff" opacity="0.18">{[30, 50, 120, 140].map((x) => <circle key={x} cx={x} cy="110" r="5" />)}</g>
    </Svg>
  );
}

export function Trofeu() {
  return (
    <Svg vb="0 0 140 170">
      <defs><linearGradient id="en-ouro" x1="0" x2="1"><stop offset="0" stopColor="#a26b00" /><stop offset="0.4" stopColor="#ffe08a" /><stop offset="1" stopColor="#b7791f" /></linearGradient></defs>
      <path d="M30 24c-26 0-26 40 6 44M110 24c26 0 26 40-6 44" stroke="url(#en-ouro)" strokeWidth="9" fill="none" />
      <path d="M28 14h84c0 50-16 74-42 76-26-2-42-26-42-76Z" fill="url(#en-ouro)" />
      <rect x="62" y="88" width="16" height="30" fill="url(#en-ouro)" />
      <rect x="38" y="118" width="64" height="16" rx="4" fill="url(#en-ouro)" />
      <rect x="30" y="134" width="80" height="28" rx="5" fill="#3f2a14" />
      <text x="70" y="154" textAnchor="middle" fontSize="17" fontWeight="800" fill="#ffe08a" fontFamily="Inter, system-ui, sans-serif">PAI</text>
      <path d="M70 30l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1Z" fill="#fff8d6" />
    </Svg>
  );
}

export function Blocos() {
  const b: [number, number, string, string][] = [[14, 96, 'vermelho', 'A'], [84, 96, 'azul', 'B'], [48, 30, 'amarelo', 'C']];
  return (
    <Svg vb="0 0 160 170">
      {b.map(([x, y, cor, l]) => {
        const c = CORES[cor];
        return (
          <g key={l}>
            <path d={`M${x} ${y + 10}l10-10h56l-10 10Z`} fill={c.claro} />
            <path d={`M${x + 56} ${y + 10}l10-10v56l-10 10Z`} fill={c.escuro} />
            <rect x={x} y={y + 10} width="56" height="56" rx="4" fill={c.meio} />
            <rect x={x + 6} y={y + 16} width="44" height="44" rx="4" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="2.5" />
            <text x={x + 28} y={y + 50} textAnchor="middle" fontSize="32" fontWeight="900" fill="#fff" fontFamily="Inter, system-ui, sans-serif">{l}</text>
          </g>
        );
      })}
    </Svg>
  );
}

export function CataVento() {
  const cores = ['#ef4444', '#facc15', '#22c55e', '#3b82f6'];
  return (
    <Svg vb="0 0 140 200">
      <rect x="66" y="70" width="8" height="128" rx="4" fill="#a16207" />
      <g className="en-gira" style={{ transformOrigin: '70px 70px' }}>
        {cores.map((c, i) => (
          <g key={c} transform={`rotate(${i * 90} 70 70)`}>
            <path d="M70 70 L70 12 Q104 26 70 70Z" fill={c} />
            <path d="M70 70 L70 12 Q84 30 70 70Z" fill="#fff" opacity="0.25" />
          </g>
        ))}
        <circle cx="70" cy="70" r="7" fill="#fff" />
      </g>
    </Svg>
  );
}

export function Abobora({ olhar = 0 }: { olhar?: number }) {
  return (
    <Svg vb="0 0 130 110" className="en-abobora">
      <defs>
        <radialGradient id="en-abob" cx="0.4" cy="0.35" r="0.75"><stop offset="0" stopColor="#ffb15c" /><stop offset="0.6" stopColor="#f97316" /><stop offset="1" stopColor="#9a3412" /></radialGradient>
        <radialGradient id="en-abob-luz"><stop offset="0" stopColor="#fff3a0" /><stop offset="1" stopColor="#ffb000" /></radialGradient>
      </defs>
      <path d="M62 18c0-8 4-14 12-16" stroke="#3f6212" strokeWidth="8" strokeLinecap="round" fill="none" />
      <ellipse cx="38" cy="62" rx="32" ry="42" fill="url(#en-abob)" />
      <ellipse cx="92" cy="62" rx="32" ry="42" fill="url(#en-abob)" />
      <ellipse cx="65" cy="62" rx="34" ry="46" fill="url(#en-abob)" />
      <g className="en-abobora-rosto" fill="url(#en-abob-luz)">
        <path d={olhar ? 'M38 50l14-12 6 16Z' : 'M40 46l14 0-7 14Z'} />
        <path d={olhar ? 'M92 50l-14-12-6 16Z' : 'M76 46l14 0-7 14Z'} />
        <path d="M36 72c10 14 48 14 58 0-6 2-10 2-14 0l-4 6-6-6-6 6-6-6-4 6-4-6c-4 2-8 2-14 0Z" />
      </g>
    </Svg>
  );
}

export function Lua() {
  return (
    <Svg vb="0 0 200 200">
      <defs><radialGradient id="en-lua" cx="0.4" cy="0.35"><stop offset="0" stopColor="#fffbea" /><stop offset="0.7" stopColor="#fde68a" /><stop offset="1" stopColor="#f59e0b" /></radialGradient>
        <radialGradient id="en-lua-luz"><stop offset="0.45" stopColor="#fde68a" stopOpacity="0.35" /><stop offset="1" stopColor="#fde68a" stopOpacity="0" /></radialGradient></defs>
      <circle cx="100" cy="100" r="100" fill="url(#en-lua-luz)" />
      <circle cx="100" cy="100" r="48" fill="url(#en-lua)" />
      <g fill="#d97706" opacity="0.22"><circle cx="84" cy="88" r="9" /><circle cx="114" cy="112" r="12" /><circle cx="110" cy="80" r="5" /></g>
    </Svg>
  );
}

export function Teia() {
  const raios = [0, 18, 36, 54, 72, 90];
  return (
    <Svg vb="0 0 140 140">
      <g stroke="#e9e5ff" strokeOpacity="0.55" strokeWidth="1.3" fill="none">
        {raios.map((a) => <path key={a} d={`M0 0L${140 * Math.cos((a * Math.PI) / 180)} ${140 * Math.sin((a * Math.PI) / 180)}`} />)}
        {[30, 55, 80, 105, 128].map((r) => (
          <path key={r} d={raios.slice(1).reduce((d, a, i) => {
            const a0 = (raios[i] * Math.PI) / 180, a1 = (a * Math.PI) / 180, am = (a0 + a1) / 2;
            return `${d} Q${r * 0.86 * Math.cos(am)} ${r * 0.86 * Math.sin(am)} ${r * Math.cos(a1)} ${r * Math.sin(a1)}`;
          }, `M${r} 0`)} />
        ))}
      </g>
    </Svg>
  );
}

export function Serpentina({ cor }: { cor: string }) {
  return (
    <Svg vb="0 0 40 160">
      <path d="M20 0c18 12-18 22 0 34s-18 22 0 34 18 22 0 34-18 22 0 34 12 16 4 24" stroke={CORES[cor].meio} strokeWidth="6" strokeLinecap="round" fill="none" />
      <path d="M20 0c18 12-18 22 0 34s-18 22 0 34 18 22 0 34-18 22 0 34" stroke="#fff" strokeOpacity="0.35" strokeWidth="2" fill="none" transform="translate(-1.5 -1.5)" />
    </Svg>
  );
}

/** Órbitas do fundo padrão: anéis abertos como o da marca, com um ponto de luz andando. */
export function Orbita({ raio = 160, cor = '#a78bfa' }: { raio?: number; cor?: string }) {
  const t = raio * 2 + 20;
  return (
    <Svg vb={`0 0 ${t} ${t}`}>
      <circle cx={t / 2} cy={t / 2} r={raio} fill="none" stroke={cor} strokeOpacity="0.28" strokeWidth="2" strokeDasharray={`${raio * 5.2} ${raio * 1.1}`} strokeLinecap="round" />
      <circle cx={t / 2} cy={t / 2} r={raio * 0.72} fill="none" stroke={cor} strokeOpacity="0.14" strokeWidth="1.5" strokeDasharray="3 9" />
    </Svg>
  );
}

/** Estrelinha de 4 pontas (faíscas, brilhos). */
export function Brilho({ cor = '#fff' }: { cor?: string }) {
  return (
    <Svg vb="0 0 20 20">
      <path d="M10 0C11 7 13 9 20 10 13 11 11 13 10 20 9 13 7 11 0 10 7 9 9 7 10 0Z" fill={cor} />
    </Svg>
  );
}

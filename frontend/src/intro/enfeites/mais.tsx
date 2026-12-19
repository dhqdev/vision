/**
 * Mais detalhes das épocas: o que passa no céu (trenó, bruxa, borboletas, pipa,
 * balão junino, cartas, fantasmas), o chão (neve, cidade, confete) e a faixa
 * de "Feliz Natal!" que aparece quando o Mochi vira o pingo do "i".
 * Desenhos próprios, em SVG; o tamanho vem de quem usa.
 */
import type { ReactNode } from 'react';

function Svg({ vb, children, className }: { vb: string; children: ReactNode; className?: string }) {
  return <svg className={className} viewBox={vb} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">{children}</svg>;
}

/** Mini Mochi (bolinha branca, olhos de ponto) com o chapéu da época: anda no trenó e na vassoura. */
function MiniMochi({ x, y, chapeu }: { x: number; y: number; chapeu: 'noel' | 'bruxa' }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-11 -1 C-11 -9 -6 -11 0 -11 C6 -11 11 -9 11 -1 L11 4 C11 10 6 11 0 11 C-6 11 -11 10 -11 4 Z" fill={chapeu === 'bruxa' ? '#1a0f2e' : '#f8f7fc'} />
      {chapeu === 'noel' && (
        <>
          <circle cx="-3.6" cy="2" r="1.3" fill="#121214" /><circle cx="3.6" cy="2" r="1.3" fill="#121214" />
          <path d="M-10 -8 C-9 -16 -2 -19 4 -18 C10 -17 14 -12 15 -6 L12 -7 C11 -11 8 -13 6 -13 C8 -11 9 -9 9 -8 Z" fill="#e11d48" />
          <rect x="-11" y="-9.5" width="21" height="4" rx="2" fill="#fff" />
          <circle cx="15" cy="-5" r="2.4" fill="#fff" />
        </>
      )}
      {chapeu === 'bruxa' && <path d="M-14 -9 L14 -9 L15 -7 L-15 -7 Z M-7 -9 C-5 -16 -1 -22 6 -26 C4 -21 4 -15 6 -9 Z" fill="#1a0f2e" />}
    </g>
  );
}

/** Rena correndo (silhueta dourada iluminada). */
function Rena({ x, perna = 0 }: { x: number; perna?: number }) {
  const p = perna ? 1 : -1;
  return (
    <g transform={`translate(${x} 0)`} stroke="url(#en-ouro-luz)" strokeLinecap="round" fill="url(#en-ouro-luz)">
      <ellipse cx="0" cy="40" rx="15" ry="6.5" stroke="none" />
      <path d="M11 37 L19 26" strokeWidth="5" />
      <ellipse cx="23" cy="24" rx="6" ry="3.8" stroke="none" transform="rotate(-15 23 24)" />
      <path d="M20 21 L17 12 M17 15 L13 12 M19 18 L22 11 M21.5 13 L26 10" strokeWidth="1.6" fill="none" />
      <path d={`M9 44 L${15 + 4 * p} 54 M5 45 L${9 - 3 * p} 55 M-8 44 L${-15 - 4 * p} 52 M-11 43 L${-7 + 3 * p} 54`} strokeWidth="2.2" fill="none" />
      <path d="M-15 38 L-19 35" strokeWidth="2" />
    </g>
  );
}

/** Trenó com duas renas, levando um Mini Mochi de gorro e um saco de presentes. */
export function Treno() {
  return (
    <Svg vb="0 0 230 70">
      <defs>
        <linearGradient id="en-ouro-luz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6cf" /><stop offset="1" stopColor="#f4c542" /></linearGradient>
        <linearGradient id="en-treno" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff5a6e" /><stop offset="1" stopColor="#a8122b" /></linearGradient>
      </defs>
      <Rena x={150} perna={0} />
      <Rena x={195} perna={1} />
      <path d="M78 44 C110 40 130 38 150 38 M78 46 C112 46 150 42 195 40" stroke="#f4c542" strokeWidth="1.2" fill="none" opacity="0.8" />
      {/* O saco de presentes e o Mochi. */}
      <path d="M22 30 C20 14 34 10 40 16 C46 10 50 22 46 32 Z" fill="#7c3aed" />
      <path d="M34 14 L36 9" stroke="#f4c542" strokeWidth="2" strokeLinecap="round" />
      <MiniMochi x={62} y={26} chapeu="noel" />
      <path d="M14 34 H84 C86 34 87 36 86 38 L80 50 C79 52 77 53 75 53 H24 C18 53 14 48 14 42 Z" fill="url(#en-treno)" />
      <path d="M18 37 H82" stroke="#fde68a" strokeWidth="2" opacity="0.8" />
      <path d="M8 60 H84 C92 60 96 56 96 51 M20 53 V60 M70 53 V60" stroke="url(#en-ouro-luz)" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M8 60 C3 60 1 56 4 53" stroke="url(#en-ouro-luz)" strokeWidth="3" strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** Mochi de bruxa na vassoura, em silhueta (passa na frente da lua). */
export function Bruxa() {
  return (
    <Svg vb="0 0 120 64">
      {/* Contorno de luz violeta: aparece no céu escuro, e a silhueta na frente da lua. */}
      <g fill="#120a22" stroke="#a78bfa" strokeOpacity="0.55" strokeWidth="1.2">
        <path d="M6 44 L92 34" stroke="#120a22" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M86 32 C98 26 112 24 118 26 C112 30 112 36 118 42 C110 44 98 42 88 38 Z" />
        <path d="M30 40 C22 44 18 52 22 58 C26 54 32 48 36 44 Z" />
      </g>
      <g transform="translate(46 30)" stroke="#a78bfa" strokeOpacity="0.55" strokeWidth="1.2"><MiniMochi x={0} y={0} chapeu="bruxa" /></g>
    </Svg>
  );
}

/** Fantasminha fofo (lençol com olhos), com brilho em volta. */
export function Fantasma() {
  return (
    <Svg vb="0 0 60 72">
      <defs>
        <radialGradient id="en-fantasma" cx="0.4" cy="0.3" r="0.9"><stop offset="0" stopColor="#ffffff" /><stop offset="0.7" stopColor="#ede9fe" /><stop offset="1" stopColor="#c4b5fd" /></radialGradient>
        <radialGradient id="en-fantasma-luz"><stop offset="0.3" stopColor="#ddd6fe" stopOpacity="0.4" /><stop offset="1" stopColor="#ddd6fe" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="30" cy="34" r="30" fill="url(#en-fantasma-luz)" />
      <path d="M30 6 C44 6 50 18 50 32 L50 58 C46 54 43 54 40 59 C37 54 34 54 30 59 C26 54 23 54 20 59 C17 54 14 54 10 58 L10 32 C10 18 16 6 30 6 Z" fill="url(#en-fantasma)" />
      <ellipse cx="23" cy="30" rx="3" ry="4" fill="#1e1238" /><ellipse cx="37" cy="30" rx="3" ry="4" fill="#1e1238" />
      <ellipse cx="30" cy="39" rx="3.2" ry="2.4" fill="#1e1238" opacity="0.8" />
      <ellipse cx="18" cy="36" rx="3.4" ry="2" fill="#f9a8d4" opacity="0.6" /><ellipse cx="42" cy="36" rx="3.4" ry="2" fill="#f9a8d4" opacity="0.6" />
    </Svg>
  );
}

/** Borboleta: asas em camadas próprias para bater (CSS). */
export function Borboleta({ cores = ['#f9a8d4', '#c084fc'] }: { cores?: [string, string] | string[] }) {
  const asa = (
    <>
      <path d="M30 24 C20 4 4 2 3 14 C2 24 16 28 30 26 Z" fill={cores[0]} />
      <path d="M30 27 C18 30 8 38 12 46 C16 52 26 42 30 30 Z" fill={cores[1]} />
      <circle cx="13" cy="14" r="3" fill="#fff" opacity="0.6" />
      <circle cx="17" cy="40" r="2" fill="#fff" opacity="0.5" />
    </>
  );
  return (
    <Svg vb="0 0 60 50">
      <g className="en-asa en-asa-e">{asa}</g>
      <g className="en-asa en-asa-d" transform="translate(60 0) scale(-1 1)">{asa}</g>
      <ellipse cx="30" cy="27" rx="2.2" ry="11" fill="#3b0764" />
      <path d="M30 16 C28 10 25 7 23 6 M30 16 C32 10 35 7 37 6" stroke="#3b0764" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </Svg>
  );
}

/** Pipa colorida com rabiola de laços. */
export function Pipa() {
  return (
    <Svg vb="0 0 60 150">
      <path d="M30 2 L56 34 L30 74 L4 34 Z" fill="#ef4444" />
      <path d="M30 2 L56 34 L30 34 Z" fill="#facc15" /><path d="M30 34 L4 34 L30 74 Z" fill="#3b82f6" />
      <path d="M30 2 V74 M4 34 H56" stroke="#7c2d12" strokeWidth="1.4" opacity="0.6" />
      <g className="en-rabiola">
        <path d="M30 74 C38 90 22 104 30 120 C36 132 26 140 30 148" stroke="#f8fafc" strokeWidth="1.2" fill="none" />
        {[[34, 88, '#22c55e'], [26, 106, '#a855f7'], [33, 124, '#f97316'], [28, 141, '#ec4899']].map(([x, y, c]) => (
          <path key={y} d={`M${x} ${y} l-6 -4 v8 Z M${x} ${y} l6 -4 v8 Z`} fill={c as string} />
        ))}
      </g>
    </Svg>
  );
}

/** Aviãozinho de papel. */
export function AviaoDePapel() {
  return (
    <Svg vb="0 0 64 32">
      <path d="M2 14 L62 2 L28 30 Z" fill="#f8fafc" />
      <path d="M2 14 L62 2 L24 18 Z" fill="#e2e8f0" />
      <path d="M24 18 L28 30 L34 21 Z" fill="#cbd5e1" />
    </Svg>
  );
}

/** Balão junino de papel, listrado, com a chama acesa embaixo. */
export function BalaoJunino({ cores = ['#ef4444', '#facc15', '#22c55e', '#3b82f6'] }: { cores?: string[] }) {
  const faixas = cores.length;
  return (
    <Svg vb="0 0 50 76">
      <defs>
        <clipPath id="en-balao-junino"><path d="M25 2 C40 2 47 14 47 28 C47 42 38 52 33 58 H17 C12 52 3 42 3 28 C3 14 10 2 25 2 Z" /></clipPath>
        <radialGradient id="en-chama-junina"><stop offset="0" stopColor="#fff7c2" /><stop offset="0.5" stopColor="#fb923c" stopOpacity="0.8" /><stop offset="1" stopColor="#fb923c" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="25" cy="62" r="13" fill="url(#en-chama-junina)" className="en-chama-junina" />
      <g clipPath="url(#en-balao-junino)">
        {cores.map((c, i) => <rect key={i} x={0} y={2 + (i * 56) / faixas} width={50} height={56 / faixas + 0.5} fill={c} />)}
        <path d="M14 2 C10 20 10 40 17 58 M36 2 C40 20 40 40 33 58" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.2" fill="none" />
        <ellipse cx="17" cy="16" rx="5" ry="9" fill="#fff" opacity="0.25" />
      </g>
      <path d="M17 58 H33 L31 62 H19 Z" fill="#a16207" />
    </Svg>
  );
}

/** Cartinha de amor com selo de coração. */
export function Carta() {
  return (
    <Svg vb="0 0 60 42">
      <rect x="2" y="4" width="56" height="36" rx="3" fill="#fff1f2" />
      <path d="M2 6 L30 26 L58 6" stroke="#fda4af" strokeWidth="2" fill="none" />
      <path d="M2 40 L24 22 M58 40 L36 22" stroke="#fecdd3" strokeWidth="1.5" />
      <path d="M30 31 C24 27 21 24 21 20.5 A4 4 0 0 1 30 19 A4 4 0 0 1 39 20.5 C39 24 36 27 30 31 Z" fill="#e11d48" />
    </Svg>
  );
}

/** Floco de neve de seis pontas. */
export function Floco() {
  const braco = 'M0 0 V-9 M0 -5 L-2.6 -7.4 M0 -5 L2.6 -7.4 M0 -2.4 L-1.8 -4 M0 -2.4 L1.8 -4';
  return (
    <Svg vb="-10 -10 20 20">
      <g stroke="#fff" strokeWidth="1.1" strokeLinecap="round" fill="none">
        {[0, 60, 120, 180, 240, 300].map((a) => <path key={a} d={braco} transform={`rotate(${a})`} />)}
      </g>
    </Svg>
  );
}

/* ───────── o chão ───────── */

/** Gerador de números "aleatórios" que se repetem. */
function sorteio(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Monte de neve em duas camadas, de lado a lado, com brilhinhos. */
export function MonteDeNeve({ largura: w, altura: h }: { largura: number; altura: number }) {
  const r = sorteio(Math.round(w) * 3 + 7);
  const morro = (base: number, amplitude: number, n: number) => {
    let d = `M0 ${h} L0 ${base}`;
    for (let k = 0; k < n; k++) {
      const x0 = (k / n) * w, x1 = ((k + 1) / n) * w;
      d += ` Q${(x0 + x1) / 2} ${base - amplitude * (0.5 + r())} ${x1} ${base + (r() - 0.5) * amplitude * 0.3}`;
    }
    return `${d} L${w} ${h} Z`;
  };
  return (
    <svg className="en-chao-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <linearGradient id="en-neve-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dbeafe" /><stop offset="1" stopColor="#93a8d6" /></linearGradient>
        <linearGradient id="en-neve-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#c7d6f5" /></linearGradient>
      </defs>
      <path d={morro(h * 0.35, h * 0.35, Math.max(4, Math.round(w / 220)))} fill="url(#en-neve-a)" opacity="0.85" />
      <path d={morro(h * 0.6, h * 0.3, Math.max(5, Math.round(w / 160)))} fill="url(#en-neve-b)" />
    </svg>
  );
}

/** Cidade à noite (Réveillon): prédios em silhueta com janelas acesas. */
export function Cidade({ largura: w, altura: h }: { largura: number; altura: number }) {
  const r = sorteio(Math.round(w) * 5 + 11);
  const predios: ReactNode[] = [];
  let x = 0;
  let k = 0;
  while (x < w) {
    const larg = w * (0.035 + r() * 0.05);
    const alto = h * (0.35 + r() * 0.65);
    const y = h - alto;
    const janelas: ReactNode[] = [];
    const col = Math.max(1, Math.floor(larg / 9)), lin = Math.max(1, Math.floor(alto / 12));
    for (let c = 0; c < col; c++) {
      for (let l = 0; l < lin; l++) {
        if (r() < 0.36) {
          janelas.push(<rect key={`${c}-${l}`} className={r() < 0.25 ? 'en-janela-pisca' : undefined}
            x={x + 4 + c * ((larg - 6) / col)} y={y + 6 + l * 12} width={Math.max(2, (larg - 6) / col - 4)} height={5}
            fill={r() < 0.7 ? '#fde68a' : '#c4b5fd'} opacity={0.75} style={{ animationDelay: `${(-r() * 3).toFixed(2)}s` }} />);
        }
      }
    }
    predios.push(
      <g key={k++}>
        <rect x={x} y={y} width={larg + 1} height={alto} fill={k % 2 ? '#150e33' : '#1b1340'} />
        {r() < 0.3 && <rect x={x + larg / 2 - 1} y={y - h * 0.12} width={2} height={h * 0.12} fill="#1b1340" />}
        {janelas}
      </g>,
    );
    x += larg;
  }
  return <svg className="en-chao-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">{predios}</svg>;
}

/** Chão coberto de confete e serpentina (Carnaval, Dia das Crianças). */
export function ConfeteNoChao({ largura: w, altura: h, cores }: { largura: number; altura: number; cores: string[] }) {
  const r = sorteio(Math.round(w) * 7 + 3);
  const n = Math.round(w / 6);
  return (
    <svg className="en-chao-svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {Array.from({ length: n }, (_, k) => {
        const x = r() * w, y = h * (0.35 + 0.65 * Math.sqrt(r()));
        const c = cores[k % cores.length];
        return k % 5 === 0
          ? <circle key={k} cx={x} cy={y} r={2 + r() * 2} fill={c} />
          : <rect key={k} x={x} y={y} width={4 + r() * 4} height={2.4 + r() * 2} fill={c} transform={`rotate(${r() * 180} ${x} ${y})`} />;
      })}
      {Array.from({ length: Math.max(3, Math.round(w / 260)) }, (_, k) => {
        const x = r() * w, y = h * (0.5 + r() * 0.4);
        return <path key={`s${k}`} d={`M${x} ${y} c8 -10 16 6 24 -2 s16 -8 24 2`} stroke={cores[(k + 2) % cores.length]} strokeWidth={3} fill="none" strokeLinecap="round" />;
      })}
    </svg>
  );
}

/* ───────── a faixa da época ───────── */

/** Faixa com a mensagem da época (fita com pontas dobradas), com um brilho que passa. */
export function Faixa({ texto, cores, atraso }: { texto: string; cores: [string, string, string]; atraso: number }) {
  const [claro, meio, escuro] = cores;
  const tam = Math.min(46, 470 / Math.max(6, texto.length * 0.6));
  return (
    <Svg vb="0 0 600 130" className="en-faixa-svg">
      <defs>
        <linearGradient id="en-faixa-meio" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={claro} /><stop offset="0.5" stopColor={meio} /><stop offset="1" stopColor={escuro} />
        </linearGradient>
        <linearGradient id="en-faixa-brilho" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.55" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="en-faixa-recorte"><path d="M60 30 Q300 6 540 30 L540 96 Q300 72 60 96 Z" /></clipPath>
        <path id="en-faixa-linha" d="M80 72 Q300 49 520 72" />
      </defs>
      {/* Pontas dobradas atrás. */}
      <path d="M2 50 L92 46 L92 112 L2 116 L26 83 Z" fill={escuro} />
      <path d="M598 50 L508 46 L508 112 L598 116 L574 83 Z" fill={escuro} />
      <path d="M60 96 L92 112 L92 92 Z M540 96 L508 112 L508 92 Z" fill="#000" opacity="0.35" />
      <path d="M60 30 Q300 6 540 30 L540 96 Q300 72 60 96 Z" fill="url(#en-faixa-meio)" />
      <path d="M66 36 Q300 13 534 36" stroke="#fff" strokeOpacity="0.45" strokeWidth="2" fill="none" />
      <path d="M66 90 Q300 66 534 90" stroke="#000" strokeOpacity="0.18" strokeWidth="2" fill="none" />
      <text fontSize={tam} fontWeight={900} fill="#fff" textAnchor="middle" letterSpacing={tam * 0.03}
        fontFamily="Inter, system-ui, -apple-system, sans-serif" style={{ paintOrder: 'stroke' }} stroke={escuro} strokeWidth={tam * 0.16} strokeLinejoin="round">
        <textPath href="#en-faixa-linha" startOffset="50%" dominantBaseline="middle">{texto}</textPath>
      </text>
      <g clipPath="url(#en-faixa-recorte)"><rect className="en-faixa-luz" x="-160" y="0" width="140" height="130" fill="url(#en-faixa-brilho)" style={{ animationDelay: `${atraso + 0.35}s` }} /></g>
      {[[40, 26, 10], [570, 30, 12], [26, 122, 7], [580, 120, 8]].map(([x, y, r]) => (
        <path key={x} className="en-faixa-estrela" style={{ animationDelay: `${atraso + 0.1 + (x % 7) * 0.05}s` }} d={`M${x} ${y - r}C${x + r * 0.1} ${y - r * 0.3} ${x + r * 0.3} ${y - r * 0.1} ${x + r} ${y} ${x + r * 0.3} ${y + r * 0.1} ${x + r * 0.1} ${y + r * 0.3} ${x} ${y + r} ${x - r * 0.1} ${y + r * 0.3} ${x - r * 0.3} ${y + r * 0.1} ${x - r} ${y} ${x - r * 0.3} ${y - r * 0.1} ${x - r * 0.1} ${y - r * 0.3} ${x} ${y - r}Z`} fill="#fff6d0" />
      ))}
    </Svg>
  );
}

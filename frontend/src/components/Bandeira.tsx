/**
 * A bandeira de um idioma, desenhada em SVG: no Windows os emojis de bandeira
 * aparecem como duas letras, então nada de 🇧🇷 aqui. Desenhos simples, no
 * tamanho de um ícone (30×20).
 */
import type { ReactNode } from "react";
import { codigoIdioma } from "../lib/idiomas";

const listras = (cores: string[], vertical = false) =>
  cores.map((c, i) =>
    vertical
      ? <rect key={i} x={(30 / cores.length) * i} y="0" width={30 / cores.length + 0.2} height="20" fill={c} />
      : <rect key={i} x="0" y={(20 / cores.length) * i} width="30" height={20 / cores.length + 0.2} fill={c} />,
  );

const DESENHOS: Record<string, ReactNode> = {
  BR: (
    <>
      <rect width="30" height="20" fill="#229e45" />
      <path d="M15 2.6 27 10 15 17.4 3 10z" fill="#f8e509" />
      <circle cx="15" cy="10" r="4.4" fill="#2b49a3" />
      <path d="M10.8 9.2c2.8-.5 5.8 0 8.3 1.5" stroke="#fff" strokeWidth=".8" fill="none" />
    </>
  ),
  PT: (
    <>
      <rect width="30" height="20" fill="#e42518" />
      <rect width="12" height="20" fill="#06602f" />
      <circle cx="12" cy="10" r="3.6" fill="#f8e509" />
      <circle cx="12" cy="10" r="2" fill="#e42518" stroke="#fff" strokeWidth=".6" />
    </>
  ),
  US: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {Array.from({ length: 7 }, (_, i) => <rect key={i} x="0" y={i * (40 / 13)} width="30" height={20 / 13} fill="#c8102e" />)}
      <rect width="13" height={20 * 7 / 13} fill="#1f3d7a" />
      {[2.2, 5.4, 8.6].flatMap((y) => [2, 5, 8, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".7" fill="#fff" />))}
    </>
  ),
  ES: (
    <>
      <rect width="30" height="20" fill="#c60b1e" />
      <rect y="5" width="30" height="10" fill="#ffc400" />
      <rect x="7" y="7.6" width="3.4" height="4.8" rx=".6" fill="#ad1519" />
    </>
  ),
  FR: <>{listras(["#1f3d9a", "#fff", "#e1251b"], true)}</>,
  IT: <>{listras(["#009246", "#fff", "#ce2b37"], true)}</>,
  DE: <>{listras(["#111", "#dd0000", "#ffce00"])}</>,
  RU: <>{listras(["#fff", "#1c4fd1", "#d52b1e"])}</>,
  NL: <>{listras(["#ae1c28", "#fff", "#21468b"])}</>,
  PL: <>{listras(["#fff", "#dc143c"])}</>,
  UA: <>{listras(["#0057b7", "#ffd700"])}</>,
  IN: (
    <>
      {listras(["#ff9933", "#fff", "#138808"])}
      <circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" strokeWidth=".7" />
      <circle cx="15" cy="10" r=".6" fill="#000080" />
    </>
  ),
  JP: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="5.6" fill="#bc002d" />
    </>
  ),
  KR: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M10 10a5 5 0 0 1 10 0z" fill="#cd2e3a" />
      <path d="M10 10a5 5 0 0 0 10 0z" fill="#0047a0" />
      <path d="M5 4.4l2.4-1.6M5.8 5.6l2.4-1.6M22 15.4l2.4 1.6M22.8 14.2l2.4 1.6M22 4.4l2.4 1.6M5 15.6l2.4-1.6" stroke="#111" strokeWidth=".8" />
    </>
  ),
  CN: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <path d="M6 3.2l1.2 3.6H11l-3 2.2 1.1 3.6L6 10.4l-3.1 2.2L4 9 1 6.8h3.8z" fill="#ffde00" />
      {[[12, 2.4], [13.6, 4.4], [13.6, 7.2], [12, 9]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r=".7" fill="#ffde00" />)}
    </>
  ),
  TR: (
    <>
      <rect width="30" height="20" fill="#e30a17" />
      <circle cx="11.5" cy="10" r="5" fill="#fff" />
      <circle cx="12.8" cy="10" r="4" fill="#e30a17" />
      <path d="M17.6 10l3.4-1.1-2.1 2.9V8.2l2.1 2.9z" fill="#fff" />
    </>
  ),
  SA: (
    <>
      <rect width="30" height="20" fill="#006c35" />
      <path d="M8 8.6h14M9 12.6h12" stroke="#fff" strokeWidth="1" />
    </>
  ),
  MX: (
    <>
      {listras(["#006847", "#fff", "#ce1126"], true)}
      <circle cx="15" cy="10" r="2.2" fill="#8c5a2b" />
    </>
  ),
  SE: (
    <>
      <rect width="30" height="20" fill="#006aa7" />
      <path d="M0 10h30M11 0v20" stroke="#fecc00" strokeWidth="3.4" />
    </>
  ),
  GR: (
    <>
      {Array.from({ length: 9 }, (_, i) => <rect key={i} y={(20 / 9) * i} width="30" height={20 / 9 + 0.1} fill={i % 2 ? "#fff" : "#0d5eaf"} />)}
      <rect width="11" height="11" fill="#0d5eaf" />
      <path d="M0 5.5h11M5.5 0v11" stroke="#fff" strokeWidth="2.2" />
    </>
  ),
  IL: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M0 3.2h30M0 16.8h30" stroke="#0038b8" strokeWidth="2.2" />
      <path d="M15 6.2l3.3 5.7h-6.6zM15 13.8l-3.3-5.7h6.6z" fill="none" stroke="#0038b8" strokeWidth=".8" />
    </>
  ),
};

/** País da bandeira de cada idioma. */
const PAIS: Record<string, string> = {
  "pt-BR": "BR", pt: "BR", "pt-PT": "PT", en: "US", es: "ES", "es-419": "MX", fr: "FR", it: "IT", de: "DE", ja: "JP",
  ko: "KR", zh: "CN", ru: "RU", hi: "IN", ta: "IN", te: "IN", tr: "TR", pl: "PL", nl: "NL", uk: "UA",
  ar: "SA", sv: "SE", el: "GR", he: "IL",
};

/** Idioma original ou desconhecido: um globo no lugar da bandeira. */
const Globo = () => (
  <>
    <rect width="30" height="20" fill="#2a2d34" />
    <g fill="none" stroke="#cfd3dc" strokeWidth="1">
      <circle cx="15" cy="10" r="6" />
      <ellipse cx="15" cy="10" rx="2.6" ry="6" />
      <path d="M9 10h12M10 6.8h10M10 13.2h10" />
    </g>
  </>
);

export function Bandeira({ idioma, className }: { idioma?: string | null; className?: string }) {
  const pais = PAIS[codigoIdioma(idioma)];
  return (
    <svg className={`bandeira${className ? ` ${className}` : ""}`} viewBox="0 0 30 20" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="bandeira-canto"><rect width="30" height="20" rx="2.4" /></clipPath>
      </defs>
      <g clipPath="url(#bandeira-canto)">{(pais && DESENHOS[pais]) || <Globo />}</g>
      <rect width="30" height="20" rx="2.4" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth=".6" />
    </svg>
  );
}

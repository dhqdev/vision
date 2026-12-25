/**
 * Ajustes do player que ficam no aparelho (como no Ovion): aparência da
 * legenda, quanto os botões pulam, imagem (proporção, brilho, nitidez, cores)
 * e o som (nivelar volume, realçar vozes, reforço de volume). Mudou um, avisa
 * quem estiver ouvindo.
 */

import type { CSSProperties } from "react";

const EVENTO = "vision-ajustes-player";

export type ModoTela = "ajustar" | "zoom" | "esticar" | "16:9" | "4:3";
export type Nitidez = "off" | "hd" | "forte";
export type Cores = "natural" | "vivas" | "cinema";

export interface EstiloLegenda {
  tamanho: "pequena" | "media" | "grande" | "enorme";
  cor: "branco" | "amarelo" | "ciano" | "verde";
  fundo: "nenhum" | "sombra" | "translucido" | "preto";
  posicao: "baixo" | "alto" | "topo";
}

export interface AjustesPlayer {
  legenda: EstiloLegenda;
  pulo: number;
  modoTela: ModoTela;
  brilho: number;
  nitidez: Nitidez;
  cores: Cores;
  nivelar: boolean;
  vozes: boolean;
  /** Reforço de volume, em % (100 = o volume do vídeo; até 400). */
  reforco: number;
}

export const PADRAO: AjustesPlayer = {
  legenda: { tamanho: "media", cor: "branco", fundo: "translucido", posicao: "baixo" },
  pulo: 10,
  modoTela: "ajustar",
  brilho: 100,
  nitidez: "off",
  cores: "natural",
  nivelar: false,
  vozes: false,
  reforco: 100,
};

export const REFORCO_MAX = 400;
export const BRILHO_MIN = 50;
export const BRILHO_MAX = 200;

export const OPCOES_LEGENDA = {
  tamanho: [["pequena", "Pequena"], ["media", "Média"], ["grande", "Grande"], ["enorme", "Enorme"]],
  cor: [["branco", "Branco"], ["amarelo", "Amarelo"], ["ciano", "Ciano"], ["verde", "Verde"]],
  fundo: [["nenhum", "Sem fundo"], ["sombra", "Contorno"], ["translucido", "Caixa translúcida"], ["preto", "Caixa preta"]],
  posicao: [["baixo", "Embaixo"], ["alto", "Mais acima"], ["topo", "No topo"]],
} as const;

export const NOME_MODO: Record<ModoTela, string> = {
  ajustar: "Ajustar", zoom: "Zoom", esticar: "Esticar", "16:9": "16:9", "4:3": "4:3",
};
export const SOBRE_MODO: Record<ModoTela, string> = {
  ajustar: "O vídeo inteiro, com faixas se a proporção não bate",
  zoom: "Preenche a tela cortando as faixas",
  esticar: "Preenche a tela deformando um pouco",
  "16:9": "Força a proporção de TV",
  "4:3": "Força a proporção antiga",
};

const CHAVE = "vision.player.ajustes";

function valido<T extends string>(v: unknown, opcoes: readonly (readonly [T, string])[], padrao: T): T {
  return opcoes.some(([o]) => o === v) ? (v as T) : padrao;
}

export function lerAjustes(): AjustesPlayer {
  try {
    const e = JSON.parse(localStorage.getItem(CHAVE) || "{}") as Partial<AjustesPlayer>;
    const l = (e.legenda ?? {}) as Partial<EstiloLegenda>;
    return {
      legenda: {
        tamanho: valido(l.tamanho, OPCOES_LEGENDA.tamanho, PADRAO.legenda.tamanho),
        cor: valido(l.cor, OPCOES_LEGENDA.cor, PADRAO.legenda.cor),
        fundo: valido(l.fundo, OPCOES_LEGENDA.fundo, PADRAO.legenda.fundo),
        posicao: valido(l.posicao, OPCOES_LEGENDA.posicao, PADRAO.legenda.posicao),
      },
      pulo: [5, 10, 15, 30, 60].includes(Number(e.pulo)) ? Number(e.pulo) : PADRAO.pulo,
      modoTela: (Object.keys(NOME_MODO) as ModoTela[]).includes(e.modoTela as ModoTela) ? (e.modoTela as ModoTela) : PADRAO.modoTela,
      brilho: typeof e.brilho === "number" && e.brilho >= BRILHO_MIN && e.brilho <= BRILHO_MAX ? e.brilho : PADRAO.brilho,
      nitidez: e.nitidez === "hd" || e.nitidez === "forte" ? e.nitidez : "off",
      cores: e.cores === "vivas" || e.cores === "cinema" ? e.cores : "natural",
      nivelar: e.nivelar === true,
      vozes: e.vozes === true,
      reforco: typeof e.reforco === "number" && e.reforco >= 100 && e.reforco <= REFORCO_MAX ? Math.round(e.reforco) : PADRAO.reforco,
    };
  } catch {
    return PADRAO;
  }
}

export function gravarAjustes(parcial: Partial<AjustesPlayer>): AjustesPlayer {
  const novo = { ...lerAjustes(), ...parcial };
  try { localStorage.setItem(CHAVE, JSON.stringify(novo)); } catch { /* sem espaço */ }
  window.dispatchEvent(new Event(EVENTO));
  return novo;
}

export function aoMudarAjustes(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}

/* ───────────── legenda ───────────── */

const TAMANHOS = { pequena: 0.95, media: 1.25, grande: 1.7, enorme: 2.2 } as const;
const CORES_LEGENDA = { branco: "#ffffff", amarelo: "#ffe14d", ciano: "#4fe3d0", verde: "#7ee787" } as const;

/** O tamanho da fala: quantas vezes o tamanho padrão do navegador (5% da altura da tela). */
export const tamanhoDaLegenda = (e: EstiloLegenda, escala = 1): number => TAMANHOS[e.tamanho] * escala;

/** O ::cue das legendas (não dá para estilizar por classe: vira uma folha de estilo). */
export function cssDaLegenda(e: EstiloLegenda, escala = 1): string {
  const fundo = e.fundo === "preto" ? "#000" : e.fundo === "translucido" ? "rgba(0,0,0,0.72)" : "transparent";
  const sombra = e.fundo === "sombra" || e.fundo === "nenhum"
    ? "0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000, -1px -1px 2px #000" : "none";
  return `.movie-video::cue { background: ${fundo}; color: ${CORES_LEGENDA[e.cor]}; font-size: ${tamanhoDaLegenda(e, escala).toFixed(3)}em; line-height: 1.3; text-shadow: ${sombra}; }`;
}

/** O mesmo visual do ::cue para uma prévia na tela (Preferências): --tamanho multiplica o tamanho padrão da fala. */
export function visualDaLegenda(e: EstiloLegenda, escala = 1): CSSProperties {
  return {
    "--tamanho": tamanhoDaLegenda(e, escala).toFixed(3),
    color: CORES_LEGENDA[e.cor],
    background: e.fundo === "preto" ? "#000" : e.fundo === "translucido" ? "rgba(0,0,0,0.72)" : "transparent",
    textShadow: e.fundo === "sombra" || e.fundo === "nenhum" ? "0 0 3px #000, 0 0 3px #000, 1px 1px 2px #000, -1px -1px 2px #000" : "none",
  } as CSSProperties;
}

export function aplicarCssDaLegenda(e: EstiloLegenda, escala = 1): void {
  let folha = document.getElementById("vision-legenda-css") as HTMLStyleElement | null;
  if (!folha) {
    folha = document.createElement("style");
    folha.id = "vision-legenda-css";
    document.head.appendChild(folha);
  }
  folha.textContent = cssDaLegenda(e, escala);
}

/** A linha da fala (negativa conta de baixo para cima, como VTTCue.line). */
export const linhaDaLegenda = (p: EstiloLegenda["posicao"]): number => (p === "topo" ? 1 : p === "alto" ? -7 : -2);

/* ───────────── imagem ───────────── */

/** O filtro CSS do vídeo: brilho, cores e nitidez (o SVG #vision-nitidez-* fica no player). */
export function filtroDaImagem(a: Pick<AjustesPlayer, "brilho" | "cores" | "nitidez">, nitidezLiberada: boolean): string | undefined {
  const partes: string[] = [];
  if (nitidezLiberada && a.nitidez !== "off") partes.push(`url(#vision-nitidez-${a.nitidez})`);
  if (a.cores === "vivas") partes.push("contrast(1.06) saturate(1.22)");
  else if (a.cores === "cinema") partes.push("contrast(1.1) saturate(0.95) sepia(0.06)");
  else if (nitidezLiberada && a.nitidez !== "off") partes.push(a.nitidez === "forte" ? "contrast(1.04) saturate(1.05)" : "contrast(1.02) saturate(1.03)");
  if (a.brilho !== 100) partes.push(`brightness(${a.brilho}%)`);
  return partes.length ? partes.join(" ") : undefined;
}

/** iPhone e iPad: o Safari ignora o filtro de nitidez (SVG) em vídeo. */
export const ehIos = typeof navigator !== "undefined"
  && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

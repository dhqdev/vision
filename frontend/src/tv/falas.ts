/** As falas de um arquivo de legenda (WebVTT, que é o que o servidor entrega de qualquer formato). */
export interface Trecho { texto: string; italico: boolean }
export interface Fala { de: number; ate: number; linhas: Trecho[][] }

const TEMPO = "(?:(\\d+):)?(\\d{1,2}):(\\d{2})[.,](\\d{3})";
const HORARIO = new RegExp(`${TEMPO}\\s*-->\\s*${TEMPO}`);
const SINAIS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", nbsp: " ", lrm: "", rlm: "", "#39": "'" };

const segundos = (m: RegExpExecArray, i: number) => Number(m[i] || 0) * 3600 + Number(m[i + 1]) * 60 + Number(m[i + 2]) + Number(m[i + 3]) / 1000;

/** Do texto da fala fica o itálico; cor, voz e posição saem. */
function linhasDe(texto: string): Trecho[][] {
  let italico = false;
  return texto.split("\n").map((l) => {
    const trechos: Trecho[] = [];
    for (const p of l.split(/(<[^<>]*>)/)) {
      if (/^<\/?i[\s.>]/i.test(p)) italico = p[1] !== "/";
      else if (p && !/^<\/?[a-z\d][^<>]*>$/i.test(p)) trechos.push({ texto: p.replace(/&(#?\w+);/g, (t, n: string) => SINAIS[n.toLowerCase()] ?? t), italico });
    }
    return trechos;
  }).filter((l) => l.some((t) => t.texto.trim()));
}

export function lerFalas(vtt: string): Fala[] {
  const falas: Fala[] = [];
  for (const bloco of vtt.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/)) {
    const m = HORARIO.exec(bloco);
    if (!m) continue;
    const fim = bloco.indexOf("\n", m.index);
    const linhas = fim < 0 ? [] : linhasDe(bloco.slice(fim + 1));
    if (linhas.length) falas.push({ de: segundos(m, 1), ate: segundos(m, 5), linhas });
  }
  return falas.sort((a, b) => a.de - b.de);
}

/** O que está sendo dito neste ponto (às vezes duas falas juntas, na ordem em que começaram). */
export function falasEm(falas: Fala[], t: number): Fala[] {
  let a = 0;
  let b = falas.length;
  while (a < b) {
    const meio = (a + b) >> 1;
    if (falas[meio].de <= t) a = meio + 1; else b = meio;
  }
  return falas.slice(Math.max(0, a - 12), a).filter((f) => f.ate > t);
}

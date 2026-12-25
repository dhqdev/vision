/**
 * Onde estão os quadros-chave de um vídeo, em segundos: o servidor lê no índice
 * do arquivo, uma vez por fonte. Um salto que para num deles começa na hora, sem
 * baixar o que vem antes, e é deles que saem as imagens da barra de tempo.
 */
import { get } from "../api";

export interface IndiceDoVideo {
  /** Em ordem; vazia quando o arquivo não diz. */
  chaves: number[];
  /** O servidor consegue tirar a imagem deles. */
  imagens: boolean;
}

const lidos = new Map<string, Promise<IndiceDoVideo>>();

/** O índice da fonte, pelo endereço da sonda dela (probeUrl). */
export function indiceDoVideo(sonda: string): Promise<IndiceDoVideo> {
  const guardado = lidos.get(sonda);
  if (guardado) return guardado;
  if (lidos.size > 5) lidos.clear();
  const p = get<{ keyframes?: number[]; frames?: boolean }>(`${sonda}&keyframes=1`)
    .then((r) => ({ chaves: r.keyframes ?? [], imagens: !!r.frames }));
  lidos.set(sonda, p);
  p.catch(() => lidos.delete(sonda)); // da próxima vez pergunta de novo
  return p;
}

/** O maior i com chaves[i] <= t (0 quando nenhum). */
export function chaveAte(chaves: number[], t: number): number {
  let a = 0, b = chaves.length - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (chaves[m] <= t) a = m; else b = m - 1;
  }
  return a;
}

/** O i do quadro-chave mais perto de t (-1: não há nenhum). */
export function chavePerto(chaves: number[], t: number): number {
  if (!chaves.length) return -1;
  const i = chaveAte(chaves, t);
  return i + 1 < chaves.length && chaves[i + 1] - t < t - chaves[i] ? i + 1 : i;
}

/**
 * Onde um salto de `de` para `para` deve parar: no quadro-chave mais perto, mas
 * sempre para o lado do salto (com eles longe uns dos outros, avançar 10 segundos
 * caía no mesmo lugar, e a pessoa não saía dali).
 */
export function chaveDoSalto(chaves: number[], de: number, para: number): number {
  let i = chavePerto(chaves, para);
  if (i < 0) return para;
  if (para > de && chaves[i] < de + 1 && i + 1 < chaves.length) i++;
  else if (para < de && chaves[i] > de - 1 && i > 0) i--;
  return chaves[i];
}

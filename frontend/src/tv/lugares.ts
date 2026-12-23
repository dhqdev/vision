/**
 * Onde a pessoa estava em cada tela das fileiras (o Início, Filmes, Séries...).
 * Abrir um gênero ou um streaming troca a tela; no Voltar, o foco cai no mesmo
 * cartão em vez de no alto. Quem chega pelo menu começa do alto.
 */
export interface Lugar { linha: string; cartao: string }

const lugares = new Map<string, Lugar>();
export const lugarDe = (tela: string): Lugar | undefined => lugares.get(tela);
export function guardarLugar(tela: string, l: Lugar | null) {
  if (l) lugares.set(tela, l);
  else lugares.delete(tela);
}
export const esquecerLugares = () => lugares.clear();

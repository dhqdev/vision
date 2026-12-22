/**
 * O tamanho certo de cada imagem. O TMDB e o metahub servem a mesma imagem em
 * vários tamanhos só mudando o endereço: um cartão pequeno não precisa do
 * pôster de 780 px nem do fundo de 1280 px. Aqui a URL troca pelo menor
 * tamanho que ainda fica nítido no cartão (em tela 2x), e as fileiras do
 * Início chegam bem mais rápido. Nunca aumenta uma imagem que já é menor.
 */
const TMDB = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(w(\d+)|original)(\/.+)$/;
const METAHUB = /^(https?:\/\/images\.metahub\.space\/(?:poster|background)\/)(small|medium|large)(\/.+)$/;

/** capa: pôster de cartão · fundo: imagem larga de cartão ou da prévia · borrada: vai sumir num borrão, basta a menor. */
export type UsoDaImagem = "capa" | "fundo" | "borrada";

const denso = () => (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) > 1.25;

export function imagemPara(url: string | null | undefined, uso: UsoDaImagem): string | undefined {
  if (!url) return undefined;
  const t = TMDB.exec(url);
  if (t) {
    const alvo = uso === "borrada" ? 300 : uso === "capa" ? (denso() ? 500 : 342) : 780;
    const atual = t[3] ? Number(t[3]) : Infinity;
    return atual > alvo ? `${t[1]}w${alvo}${t[4]}` : url;
  }
  const m = METAHUB.exec(url);
  if (m && uso === "borrada") return `${m[1]}small${m[3]}`;
  if (m && m[2] === "large") return `${m[1]}medium${m[3]}`;
  return url;
}

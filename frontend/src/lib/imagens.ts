/**
 * O tamanho certo de cada imagem. O TMDB e o metahub servem a mesma imagem em
 * vários tamanhos só mudando o endereço: um cartão pequeno não precisa do
 * pôster de 780 px nem da imagem de tela cheia. Aqui a URL troca pelo menor
 * tamanho que ainda fica nítido naquele lugar. Nunca aumenta uma imagem que já
 * é menor.
 *
 * Na TV isto é o que mais pesa: abrir uma imagem de 1920 x 1080 (780 KB no
 * metahub) para mostrar num cartão de 372 x 209 custa 16 vezes mais que a de
 * 480 x 270, e a tela nova só aparece quando todas as que estão à vista abriram.
 */
const TMDB = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(w(\d+)|original)(\/.+)$/;
const METAHUB = /^(https?:\/\/(?:images|live)\.metahub\.space\/(?:poster|background)\/)(small|medium|large)(\/.+)$/;

/**
 * capa: pôster de cartão · cartao: imagem larga de cartão · fundo: imagem larga da prévia ·
 * tela: imagem que ocupa a tela · logo: o nome desenhado · borrada: vai sumir num borrão, basta a menor.
 */
export type UsoDaImagem = "capa" | "cartao" | "fundo" | "tela" | "logo" | "borrada";

const denso = () => (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) > 1.25;

/** A largura que basta no TMDB. */
function largura(uso: UsoDaImagem): number {
  switch (uso) {
    case "borrada": return 300;
    case "capa": return denso() ? 500 : 342;
    case "cartao": return denso() ? 780 : 500;
    case "fundo": return 780;
    case "tela": return 1280;
    case "logo": return denso() ? Infinity : 500;
  }
}

export function imagemPara(url: string | null | undefined, uso: UsoDaImagem): string | undefined {
  if (!url) return undefined;
  const t = TMDB.exec(url);
  if (t) {
    const alvo = largura(uso);
    const atual = t[3] ? Number(t[3]) : Infinity;
    return atual > alvo ? `${t[1]}w${alvo}${t[4]}` : url;
  }
  const m = METAHUB.exec(url);
  // As do metahub: small tem 480 px de largura (300 no pôster) e medium, 1920 (500 no pôster).
  if (m && (uso === "borrada" || (uso === "cartao" && !denso()))) return `${m[1]}small${m[3]}`;
  if (m && m[2] === "large") return `${m[1]}medium${m[3]}`;
  return url;
}

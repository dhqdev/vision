/**
 * A foto da barra de baixo do celular: o HTML dela, uma por aba, guardado no
 * aparelho. Ao abrir o app, o index.html põe a foto na tela já na primeira
 * pintura, antes de o app carregar e montar (num celular simples isso leva de
 * meio segundo a um segundo e meio, e era esse o tempo sem a barra). O toque na
 * foto já vale: o app abre na aba escolhida.
 *
 * Mudou o HTML da barra (Navegacao.tsx)? Troque o número da chave aqui e no
 * index.html: a foto antiga não serve para o desenho novo.
 */
import { currentUser } from "../../api";

const GUARDA = "vision.barra.v1";

/** A aba `ativo` fica mais larga: ícone e nome dentro da pílula. */
export const colunasDaBarra = (quantas: number, ativo: number, larga: number) =>
  Array.from({ length: quantas }, (_, n) => `${n === ativo ? larga : 1}fr`).join(" ");

/** Fotografa a barra com cada aba aberta (é a mesma barra, só muda qual está acesa). */
export function guardarFotosDaBarra(barra: HTMLElement, rotas: string[], larga: number): void {
  const de = currentUser()?.id;
  if (!de || !barra.offsetWidth) return; // no computador ela nem aparece
  const fotos: Record<string, string> = {};
  rotas.forEach((rota, ativo) => {
    const foto = barra.cloneNode(true) as HTMLElement;
    foto.classList.remove("tocada");
    foto.style.setProperty("--ativo", String(ativo));
    foto.style.setProperty("--f", String(larga));
    foto.style.gridTemplateColumns = colunasDaBarra(rotas.length, ativo, larga);
    foto.querySelector(".navegacao-mobile-indicador")?.classList.remove("some");
    foto.querySelectorAll(".navegacao-mobile-item").forEach((item, n) => item.classList.toggle("ativa", n === ativo));
    foto.querySelectorAll(".ch-ponto").forEach((e) => e.remove());
    fotos[rota] = foto.outerHTML;
  });
  try {
    const novo = JSON.stringify({ de, fotos });
    if (localStorage.getItem(GUARDA) !== novo) localStorage.setItem(GUARDA, novo);
  } catch { /* sem espaço: a barra aparece com o app, como antes */ }
}

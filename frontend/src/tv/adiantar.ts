/**
 * Com a tela parada, as outras do menu já vão sendo buscadas: as fileiras, a ficha
 * do destaque e as imagens que aparecem primeiro. Assim a primeira visita a Filmes
 * ou a Séries abre pronta, em vez de esperar o servidor com a tela vazia.
 *
 * Uma coisa de cada vez, só com o controle parado e nenhum vídeo na tela.
 */
import { enc } from "../api";
import { adiantarBoard, visiveis } from "../lib/board";
import { IDEIAS_DE_BUSCA } from "../lib/buscar";
import { adiantarCatalogos } from "../lib/catalogos";
import { imagemPara } from "../lib/imagens";
import { chaveDe } from "../lib/inicio";
import { adiantar } from "../lib/lembrado";
import { carregarSecoes, temSecao } from "../lib/secoes";
import { withQuery } from "../router";
import type { CatalogInfo, CatalogRow, MetaPreview } from "../types";
import { aoTeclar } from "./controle";
import { buscarFicha } from "./ficha";
import { enderecoDaImagem } from "./ponte";

/* O que cada tela pede ao abrir. Fica aqui porque quem adianta tem de pedir igual. */
export const boardDaSecao = (secao: string) => ({ section: secao, limit: 20 });
export const LISTA = "/api/library?sort=lastwatched";
export const CONTINUAR_DA_LISTA = "/api/library/continue-watching";
export const titulosDoServico = (id: number, tipo: "movie" | "series" = "movie", pagina = 1) => withQuery(`/api/providers/${id}/titles`, { type: tipo, page: pagina });
export const paginaDoCatalogo = (c: Pick<CatalogInfo, "addon" | "type" | "id">, genre = "", skip = 0) =>
  withQuery(`/api/catalog/${enc(c.addon.key)}/${enc(c.type)}/${enc(c.id)}`, { genre, skip: skip || undefined });

/** Por quanto tempo (ms) o que já veio nesta visita aparece sem pedir de novo. */
export const FRESCO = 10 * 60_000;

let sorteio = -1;
const destaques = new Map<string, string>();
/**
 * O destaque de uma seção: um dos primeiros títulos com imagem larga. Fica o mesmo
 * enquanto o app está aberto, mesmo que cheguem mais fileiras: ele não troca na
 * frente da pessoa, e o que foi adiantado é o que aparece.
 */
export function destaqueDa(secao: string, rows: CatalogRow[]): MetaPreview | null {
  const antes = destaques.get(secao);
  if (antes) for (const r of rows) for (const m of r.items) if (chaveDe(m) === antes) return m;
  const com = rows.flatMap((r) => r.items.slice(0, 5)).filter((m) => m.background).slice(0, 10);
  if (sorteio < 0) sorteio = Math.floor(Math.random() * 1000);
  const m = com.length ? com[sorteio % com.length] : rows.find((r) => r.items.length)?.items[0] ?? null;
  if (m) destaques.set(secao, chaveDe(m));
  return m;
}

/** Guardadas aqui, as imagens não saem da memória do navegador antes de a tela abrir. */
const imagens: HTMLImageElement[] = [];
function baixar(url: string | undefined) {
  if (!url) return;
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.src = enderecoDaImagem(url);
  imagens.push(img);
  if (imagens.length > 40) imagens.shift();
}

async function adiantarSecao(secao: string): Promise<void> {
  adiantarCatalogos([secao]);
  const rows = visiveis(await adiantarBoard(boardDaSecao(secao)));
  const m = destaqueDa(secao, rows);
  const ficha = m && (m.type === "movie" || m.type === "series") ? await buscarFicha(m) : null;
  baixar(imagemPara(ficha?.backdrop || m?.background, "tela"));
  baixar(imagemPara(ficha?.logo || m?.logo, "logo"));
  const primeira = rows.find((r) => r.items.length);
  for (const x of primeira?.items.slice(0, 5) ?? []) baixar(imagemPara(x.background, "cartao") ?? imagemPara(x.poster, "capa"));
}

/** O controle precisa estar parado há este tempo (ms) para o próximo pedido sair. */
const PARADO = 1500;

/** Começa a adiantar as telas (o AppTv chama com o app aberto). Devolve como parar. */
export function adiantarTelas(): () => void {
  let vivo = true;
  let tecla = Date.now();
  let relogio = 0;
  const soltar = aoTeclar(() => { tecla = Date.now(); return false; });
  const livre = () => !document.hidden && Date.now() - tecla > PARADO && !document.querySelector("video");
  const passos: (() => Promise<unknown>)[] = [
    () => carregarSecoes().then((s) => {
      passos.unshift(...["movie", "series", "anime"].filter((id) => temSecao(s, id)).map((id) => () => adiantarSecao(id)));
    }),
    () => adiantar(LISTA),
    () => adiantar(CONTINUAR_DA_LISTA),
    () => adiantar(IDEIAS_DE_BUSCA),
  ];
  const seguir = () => {
    if (!vivo) return;
    if (!livre()) { relogio = window.setTimeout(seguir, 500); return; }
    const passo = passos.shift();
    if (!passo) { soltar(); return; }
    void passo().catch(() => undefined).then(() => { relogio = window.setTimeout(seguir, 400); });
  };
  relogio = window.setTimeout(seguir, 2500);
  return () => { vivo = false; window.clearTimeout(relogio); soltar(); };
}

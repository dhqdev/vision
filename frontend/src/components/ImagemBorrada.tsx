/**
 * Uma imagem já borrada, para o fundo das telas.
 *
 * O `filter: blur()` do CSS não é feito uma vez só: o aparelho refaz o borrão a
 * cada quadro da rolagem, e numa imagem do tamanho da tela ele era a coisa mais
 * cara do app inteiro. Aqui o borrão é pintado uma vez, num canvas pequenino: a
 * imagem encolhe até virar um punhado de pontos, as cores são acertadas e ela
 * cresce de volta, lisa. Na tela fica igual; na rolagem não custa nada.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { imagemPara } from "../lib/imagens";
import { enderecoDaImagem } from "../tv/ponte";

export interface Borrao {
  /** O raio, como no blur() do CSS, em px da tela. */
  raio: number;
  /** Como o saturate() e o brightness() do CSS. */
  saturacao?: number;
  brilho?: number;
  /** O ponto da imagem que fica no meio quando ela sobra (o object-position), de 0 a 1. */
  foco?: readonly [number, number];
  /** A força da imagem na folha, de 0 a 1 (o que vier por cima não conta). */
  forca?: number;
  /** O que vai pintado por cima, já na mesma folha (vinheta, véu): solto, seria mais uma tela inteira para juntar. */
  porCima?: (g: CanvasRenderingContext2D, larg: number, alt: number) => void;
}

type Folha = { cv: HTMLCanvasElement; g: CanvasRenderingContext2D };

function folha(larg: number, alt: number, cv = document.createElement("canvas")): Folha | null {
  cv.width = Math.max(1, larg);
  cv.height = Math.max(1, alt);
  // São folhas minúsculas, desenhadas uma vez: na memória comum saem mais baratas do que na placa de vídeo.
  const g = cv.getContext("2d", { willReadFrequently: true });
  return g ? { cv, g } : null;
}

function copiar(de: HTMLCanvasElement, larg = de.width, alt = de.height): Folha | null {
  const f = folha(larg, alt);
  f?.g.drawImage(de, 0, 0, f.cv.width, f.cv.height);
  return f;
}

/** Cada ponto vira a média dele com os vizinhos, na horizontal e na vertical. */
function alisar({ cv, g }: Folha) {
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const antes = copiar(cv);
    if (!antes) return;
    g.globalAlpha = 1 / 2;
    g.drawImage(antes.cv, dx, dy);
    g.globalAlpha = 1 / 3;
    g.drawImage(antes.cv, -dx, -dy);
  }
  g.globalAlpha = 1;
}

/** saturate() e brightness() feitos na mão: o Safari não tem filtro no canvas. */
function acertarCores({ cv, g }: Folha, saturacao: number, brilho: number) {
  const cobrir = (f: CanvasRenderingContext2D, cor: string, quanto = 1) => {
    f.globalAlpha = quanto;
    f.fillStyle = cor;
    f.fillRect(0, 0, cv.width, cv.height);
  };
  if (brilho < 1) cobrir(g, "#000", 1 - brilho);
  const mais = Math.min(1, saturacao - 1);
  if (mais > 0) {
    // Mais cor = a cor + a diferença dela para o cinza que ela teria sem cor nenhuma.
    const cor = copiar(cv);
    const cinza = copiar(cv);
    if (cor && cinza) {
      cinza.g.globalCompositeOperation = "saturation";
      cobrir(cinza.g, "#808080");
      cinza.g.globalCompositeOperation = "source-over";
      cobrir(cinza.g, "#000", 1 - mais);
      g.globalAlpha = mais;
      g.globalCompositeOperation = "lighter";
      g.drawImage(cor.cv, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "difference";
      g.drawImage(cinza.cv, 0, 0);
    }
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
}

/** Pinta em `alvo` a imagem borrada, cortada para uma caixa de larg × alt px da tela. */
function borrar(alvo: HTMLCanvasElement, img: HTMLImageElement, larg: number, alt: number, b: Borrao) {
  const escala = Math.max(larg / img.naturalWidth, alt / img.naturalHeight);
  if (!Number.isFinite(escala) || escala <= 0) return;
  const [fx, fy] = b.foco ?? [0.5, 0.5];
  const rl = larg / escala;
  const ra = alt / escala;
  // Na menor folha, cada ponto vale o raio do borrão.
  const l = Math.max(3, Math.round(larg / b.raio));
  const a = Math.max(3, Math.round(alt / b.raio));
  // Encolhe de metade em metade: de uma vez só, a maior parte da imagem seria pulada.
  let vezes = 0;
  while (vezes < 5 && (l << (vezes + 1)) <= rl) vezes++;
  let f = folha(l << vezes, a << vezes);
  f?.g.drawImage(img, (img.naturalWidth - rl) * fx, (img.naturalHeight - ra) * fy, rl, ra, 0, 0, f.cv.width, f.cv.height);
  while (f && vezes-- > 0) f = copiar(f.cv, l << vezes, a << vezes);
  if (!f) return;
  alisar(f);
  acertarCores(f, b.saturacao ?? 1, b.brilho ?? 1);
  // Cresce de dobro em dobro: é o que deixa o borrão liso, sem quadriculado.
  for (let k = 1; f && k <= 2; k++) f = copiar(f.cv, l << k, a << k);
  if (!f) return;
  const fim = folha(l << 3, a << 3, alvo);
  if (!fim) return;
  fim.g.globalAlpha = b.forca ?? 1;
  fim.g.drawImage(f.cv, 0, 0, alvo.width, alvo.height);
  fim.g.globalAlpha = 1;
  b.porCima?.(fim.g, alvo.width, alvo.height);
}

/** Carrega a versão pequena da imagem (borrada, ninguém vê a diferença); se não houver, a própria. */
export function carregarMiuda(url: string): Promise<HTMLImageElement> {
  const pedir = (src: string) => new Promise<HTMLImageElement>((ok, falhou) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.onload = () => ok(img);
    img.onerror = () => falhou(new Error("a imagem não abriu"));
    img.src = enderecoDaImagem(src);
  });
  const miuda = imagemPara(url, "borrada") ?? url;
  return miuda === url ? pedir(url) : pedir(miuda).catch(() => pedir(url));
}

/** O canvas com a imagem (já carregada) borrada. Ocupa a caixa que o CSS der a ele. */
export function CanvasBorrado({ img, className, ...borrao }: Borrao & { img: HTMLImageElement; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const { raio, saturacao, brilho, forca, porCima } = borrao;
  const [fx, fy] = borrao.foco ?? [0.5, 0.5];
  useLayoutEffect(() => {
    let formato = 0;
    const pintar = () => {
      const c = cv.current;
      if (!c || !c.offsetWidth || !c.offsetHeight) return;
      // Só refaz quando a tela vira ou muda de formato (a barra do navegador que some e volta não conta).
      const novo = c.offsetWidth / c.offsetHeight;
      if (formato && Math.abs(novo / formato - 1) < 0.15) return;
      formato = novo;
      borrar(c, img, c.offsetWidth, c.offsetHeight, { raio, saturacao, brilho, forca, porCima, foco: [fx, fy] });
    };
    pintar();
    window.addEventListener("resize", pintar);
    return () => window.removeEventListener("resize", pintar);
  }, [img, raio, saturacao, brilho, forca, porCima, fx, fy]);
  return <canvas ref={cv} className={className} aria-hidden="true" />;
}

/** O mesmo, a partir do endereço da imagem: aparece quando ela chega. */
export function ImagemBorrada({ url, ...resto }: Borrao & { url: string; className?: string }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let vivo = true;
    carregarMiuda(url).then((i) => { if (vivo) setImg(i); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [url]);
  return img && <CanvasBorrado key={img.src} img={img} {...resto} />;
}

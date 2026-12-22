/**
 * O fundo dos catálogos (Filmes, Séries, Anime, a página de um streaming): a
 * imagem do destaque, borrada, e, no computador, a do cartão que está sob o
 * mouse, nítida, por cima. Quem está sob o mouse fica guardado aqui, e não na
 * tela: passar por um cartão não pode redesenhar os outros cem da grade. E a
 * página rolando sob o mouse parado passa por dezenas deles: o fundo só troca
 * quando ela para, em vez de carregar uma imagem de tela inteira por cartão.
 *
 * Os véus (que escurecem a esquerda e o pé da tela, para o texto) já vão
 * pintados na imagem borrada: soltos, eram três telas inteiras para o aparelho
 * juntar a cada quadro da rolagem. Só a nítida, que aparece com o mouse parado
 * num cartão, e a tela sem imagem nenhuma usam os véus do CSS.
 */
import { useEffect, useSyncExternalStore } from "react";
import { aoMudarRolagem, estaRolando } from "../lib/rolagem";
import { ImagemBorrada } from "./ImagemBorrada";

/** O fundo do cartão sob o mouse, e o que está na tela (os dois só diferem com a página rolando). */
let sobOMouse: string | null = null;
let naTela: string | null = null;
const ouvintes = new Set<() => void>();
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
const atual = () => naTela;

function mostrar() {
  if (sobOMouse === naTela) return;
  naTela = sobOMouse;
  ouvintes.forEach((f) => f());
}
aoMudarRolagem((rolando) => { if (!rolando) mostrar(); });

/** O mouse entrou num cartão (o fundo dele) ou saiu (null). */
export function passarPor(fundo: string | null) {
  sobOMouse = fundo;
  if (!estaRolando()) mostrar();
}

const NO_ALTO = [0.5, 0.25] as const;

/** Os mesmos véus do CSS (.vod-fundo-destaque-veu-*). A imagem passa 4% da tela para cada lado; eles valem para a tela. */
function veus(g: CanvasRenderingContext2D, larg: number, alt: number) {
  const tela = { x: larg * 0.04 / 1.08, y: alt * 0.04 / 1.08, l: larg / 1.08, a: alt / 1.08 };
  const lado = g.createLinearGradient(tela.x, 0, tela.x + tela.l, 0);
  lado.addColorStop(0, "rgba(11, 10, 18, 0.96)");
  lado.addColorStop(0.45, "rgba(11, 10, 18, 0.65)");
  lado.addColorStop(1, "rgba(11, 10, 18, 0.15)");
  const pe = g.createLinearGradient(0, tela.y, 0, tela.y + tela.a);
  pe.addColorStop(0.2, "rgba(11, 10, 18, 0)");
  pe.addColorStop(0.6, "rgba(11, 10, 18, 0.85)");
  pe.addColorStop(1, "rgba(11, 10, 18, 1)");
  for (const veu of [lado, pe]) { g.fillStyle = veu; g.fillRect(0, 0, larg, alt); }
}

export function FundoDestaque({ url }: { url: string | null }) {
  const nitida = useSyncExternalStore(assinar, atual, atual);
  // Trocou de tela com o mouse em cima de um cartão: ele não existe mais.
  useEffect(() => () => { sobOMouse = null; mostrar(); }, []);
  return (
    <div className={`vod-fundo-destaque${nitida ? " com-nitida" : ""}`} aria-hidden="true">
      {url && <ImagemBorrada url={url} raio={12} foco={NO_ALTO} forca={0.85} porCima={veus} className="borrada" />}
      {(nitida || !url) && (
        <div className="nitida">
          {nitida && <img key={nitida} src={nitida} alt="" referrerPolicy="no-referrer" />}
          <div className="vod-fundo-destaque-veu-horiz" />
          <div className="vod-fundo-destaque-veu-vert" />
        </div>
      )}
    </div>
  );
}

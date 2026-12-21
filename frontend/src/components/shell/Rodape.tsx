/**
 * O rodapé das telas de catálogo: a marca, o aviso de que o Vision não hospeda
 * nada e, numa data comemorativa, a cena de pixel dela (pinheiros e boneco de
 * neve no Natal, abóboras no Halloween, fogueira na Festa Junina...) num chão
 * onde o que cai vai se juntando.
 */
import type { CSSProperties } from "react";
import { MarcaVision } from "../Marca";
import { DesenhoPixel } from "../../epoca/Ambiente";
import { useClima, type Clima } from "../../epoca/efeitos";
import { TEMAS } from "../../epoca/temas";

function Cena({ clima }: { clima: Clima }) {
  const { grupos, chao } = TEMAS[clima].cena;
  const classes = ["rodape-grupo", "rodape-grupo rodape-grupo-meio", "rodape-grupo"];
  return (
    <div className="rodape-cena" aria-hidden="true" style={{ "--chao": chao[0], "--chao-sombra": chao[1] } as CSSProperties}>
      {grupos.map((pecas, g) => (
        <div key={g} className={classes[g]}>
          {pecas.map((p, n) => (
            <DesenhoPixel key={n} d={p.d} celula={p.celula} className={`rodape-sprite${p.classe ? ` ${p.classe}` : ""}`} />
          ))}
        </div>
      ))}
      <div className="rodape-chao" data-neve="chao" />
    </div>
  );
}

export function Rodape() {
  const clima = useClima();
  return (
    <footer className={`rodape${clima ? " com-cena" : ""}`}>
      {clima && <Cena key={clima} clima={clima} />}
      <div className="rodape-miolo">
        <div className="rodape-marca"><MarcaVision tamanho={26} /> <span>Vision</span></div>
        <p>
          O Vision não hospeda nenhum filme, série ou canal: ele só organiza o que os add-ons
          instalados oferecem. Cada add-on responde pelo próprio conteúdo.
        </p>
        <small>© {new Date().getFullYear()} Vision · feito para assistir em casa</small>
      </div>
    </footer>
  );
}

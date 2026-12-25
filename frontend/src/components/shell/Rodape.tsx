/**
 * O rodapé das telas de catálogo: a marca, o aviso de que o Vision não hospeda
 * nada e, numa data comemorativa, a cena de pixel dela (abóboras no Halloween,
 * fogueira na Festa Junina... e, no Natal, uma vila desenhada) num chão onde o
 * que cai vai se juntando, com as colinas nas cores da data atrás e a saudação
 * embaixo.
 */
import type { CSSProperties } from "react";
import { MarcaVision } from "../Marca";
import { DesenhoPixel } from "../../epoca/Ambiente";
import { useClima, type Clima } from "../../epoca/efeitos";
import { TEMAS } from "../../epoca/temas";

/** A do Natal: uma vila na neve (scripts/enfeites), com as luzes da árvore piscando por cima. */
const Vila = () => <div className="rodape-cena rodape-vila" aria-hidden="true"><i /><div className="rodape-chao" data-neve="chao" /></div>;

function Cena({ clima }: { clima: Clima }) {
  const { grupos, chao } = TEMAS[clima].cena;
  const classes = ["rodape-grupo", "rodape-grupo rodape-grupo-meio", "rodape-grupo"];
  return (
    <div className="rodape-cena" aria-hidden="true" style={{ "--chao": chao[0], "--chao-sombra": chao[1] } as CSSProperties}>
      <svg className="rodape-colinas" viewBox="0 0 1200 100" preserveAspectRatio="none">
        <path d="M0 62C120 30 260 34 380 56S620 84 760 50S1040 20 1200 58V100H0Z" />
        <path d="M0 82C160 52 300 66 460 78S760 58 900 74S1100 88 1200 70V100H0Z" />
      </svg>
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
      {clima && (clima === "natal" ? <Vila /> : <Cena key={clima} clima={clima} />)}
      <div className="rodape-miolo">
        <div className="rodape-marca">
          <MarcaVision tamanho={34} /> <span>Vision</span>
          {clima && <em className="rodape-saudacao" style={{ "--cor": TEMAS[clima].varal.cores[0] } as CSSProperties}>{TEMAS[clima].saudacao}</em>}
        </div>
        <p>
          O Vision não hospeda nenhum filme, série ou canal: ele só organiza o que os add-ons
          instalados oferecem. Cada add-on responde pelo próprio conteúdo.
        </p>
        <small>© {new Date().getFullYear()} Vision · feito para assistir em casa</small>
      </div>
    </footer>
  );
}

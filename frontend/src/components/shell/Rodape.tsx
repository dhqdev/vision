/**
 * O rodapé das telas de catálogo: a marca, o aviso de que o Vision não hospeda
 * nada e, no Natal, uma cena de pixel (pinheiros, boneco de neve e presentes)
 * num chão de neve onde os flocos que caem vão se juntando.
 */
import { MarcaVision } from "../Marca";
import { useClima } from "../../epoca/efeitos";

const CORES: Record<string, string> = {
  G: "#2f9e5b", D: "#23784a", Y: "#ffd24d", R: "#e23b3b", B: "#4da3ff", T: "#7a4a2a",
  W: "#ffffff", S: "#d6dee8", K: "#1b1b22", O: "#ff8a3d", P: "#b46be8",
};

const PINHEIRO = [
  ".....Y.....",
  "....YGY....",
  "....GGG....",
  "...GGDGG...",
  "....GRG....",
  "...GGGGG...",
  "..GGDGGBG..",
  "...GGGGG...",
  "..GYGGGDG..",
  ".GGGGDGGRG.",
  "..GGGGGGG..",
  ".GDGGBGGGG.",
  "GGGGGGGDGGG",
  ".....T.....",
  ".....T.....",
];

const BONECO = [
  "...KKK...",
  "...KKK...",
  "..KKKKK..",
  "..WWWWW..",
  ".WWKWKWW.",
  ".WWWOOWW.",
  "..WWWWW..",
  ".RRRRRRR.",
  "WWWWRWWWW",
  "WWWWKWWWW",
  "WWWWWWWWW",
  "SWWWKWWWS",
  ".SSSSSSS.",
];

const PRESENTE = [
  "..Y..Y..",
  "...YY...",
  "RRRYRRRR",
  "RRRYRRRR",
  "YYYYYYYY",
  "RRRYRRRR",
  "DRRYRRRD",
];

const PRESENTE_2 = [
  ".Y...",
  "..YY.",
  "PPYPP",
  "YYYYY",
  "PPYPP",
  "PPYPP",
];

function Sprite({ arte, celula, className }: { arte: string[]; celula: number; className?: string }) {
  const rects: React.ReactNode[] = [];
  arte.forEach((linha, y) => {
    for (let i = 0; i < linha.length; i++) {
      const c = CORES[linha[i]];
      if (c) rects.push(<rect key={`${i}-${y}`} x={i} y={y} width={1.04} height={1.04} fill={c} />);
    }
  });
  return (
    <svg className={`rodape-sprite ${className ?? ""}`.trim()} viewBox={`0 0 ${arte[0].length} ${arte.length}`}
      width={arte[0].length * celula} height={arte.length * celula} shapeRendering="crispEdges" aria-hidden="true">
      {rects}
    </svg>
  );
}

function CenaNatal() {
  return (
    <div className="rodape-cena" aria-hidden="true">
      <div className="rodape-grupo">
        <Sprite arte={PINHEIRO} celula={5} />
        <Sprite arte={PRESENTE} celula={4} />
        <Sprite arte={PINHEIRO} celula={4} className="atras" />
      </div>
      <div className="rodape-grupo rodape-grupo-meio">
        <Sprite arte={BONECO} celula={5} />
        <Sprite arte={PRESENTE_2} celula={4} />
      </div>
      <div className="rodape-grupo">
        <Sprite arte={PRESENTE} celula={4} className="atras" />
        <Sprite arte={PINHEIRO} celula={4} className="atras" />
        <Sprite arte={PINHEIRO} celula={6} />
      </div>
      <div className="rodape-chao" data-neve="chao" />
    </div>
  );
}

export function Rodape() {
  const clima = useClima();
  return (
    <footer className={`rodape${clima === "neve" ? " com-cena" : ""}`}>
      {clima === "neve" && <CenaNatal />}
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

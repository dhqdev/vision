/**
 * O logo de um título. Alguns chegam estragados: um retângulo branco com as letras
 * quase invisíveis dentro, ou letras pretas que somem no fundo escuro. O primeiro dá
 * lugar ao nome escrito; o segundo fica branco. Sem conseguir ler a imagem (o servidor
 * dela não deixa), ela aparece como veio.
 */
import { useState, type ReactNode } from "react";
import { imagemPara } from "../lib/imagens";

type Estado = "bom" | "escuro" | "ruim";
const vistos = new Map<string, Estado>();

function examinar(img: HTMLImageElement): Estado {
  const w = 96;
  const h = Math.max(8, Math.min(96, Math.round((w * img.naturalHeight) / (img.naturalWidth || 1))));
  try {
    const tela = document.createElement("canvas");
    tela.width = w;
    tela.height = h;
    const c = tela.getContext("2d");
    if (!c) return "bom";
    c.drawImage(img, 0, 0, w, h);
    const px = c.getImageData(0, 0, w, h).data;
    let borda = 0, bordaCheia = 0, tinta = 0, clara = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
          borda++;
          // Fundo branco, preto ou cinza: uma placa colorida é o desenho do logo mesmo.
          if (a > 235 && Math.max(r, g, b) - Math.min(r, g, b) < 28) bordaCheia++;
        }
        if (a > 100) {
          tinta++;
          if (Math.max(r, g, b) > 75) clara++;
        }
      }
    }
    if (!tinta || bordaCheia / borda > 0.9) return "ruim";
    return clara / tinta < 0.04 ? "escuro" : "bom";
  } catch {
    return "bom";
  }
}

/** Troca de título: use `key` ou deixe o `src` mudar, o estado é de cada endereço. */
export function LogoTitulo({ src: original, alt, className = "", senao, envolver }: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  /** O que aparece sem logo que preste (o nome escrito). */
  senao: ReactNode;
  /** O que vai em volta do logo (o h1, por exemplo), só quando ele aparece. */
  envolver?: (img: ReactNode) => ReactNode;
}) {
  const src = imagemPara(original, "logo");
  const [, refazer] = useState(0);
  const [semLeitura, setSemLeitura] = useState("");
  if (!src || vistos.get(src) === "ruim") return <>{senao}</>;
  const estado = vistos.get(src);
  const livre = semLeitura === src; // o servidor da imagem não deixa ler: vai como imagem comum
  const saber = (e: Estado) => { vistos.set(src, e); refazer((n) => n + 1); };
  const img = (
    <img key={`${src}${livre}`} src={src} alt={alt} className={className || undefined} referrerPolicy="no-referrer" decoding="async"
      crossOrigin={livre ? undefined : "anonymous"}
      style={estado === "escuro" ? { filter: "brightness(0) invert(1)" } : estado ? undefined : { visibility: "hidden" }}
      onLoad={(e) => { if (!estado) saber(livre ? "bom" : examinar(e.currentTarget)); }}
      onError={() => { if (livre) saber("ruim"); else setSemLeitura(src); }} />
  );
  return <>{envolver ? envolver(img) : img}</>;
}

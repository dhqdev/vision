/**
 * A bandeira de um país, tirada de uma imagem só com todas (scripts/bandeiras). `codigo`: "br", "pt"… O
 * tamanho vem da folha de estilo, sempre 3 por 2.
 */
import paises from "./paises.json";
import imagem from "./paises.png";

const COLUNAS = 16;
const LINHAS = Math.ceil(paises.length / 2 / COLUNAS);
const LUGAR = new Map(Array.from({ length: paises.length / 2 }, (_, i) => [paises.slice(i * 2, i * 2 + 2).toLowerCase(), i]));

export function BandeiraPais({ codigo }: { codigo: string }) {
  const i = LUGAR.get(codigo);
  if (i === undefined) return <span className="bandeira-pais" aria-hidden="true" />;
  return (
    <span className="bandeira-pais" aria-hidden="true" style={{
      backgroundImage: `url(${imagem})`, backgroundSize: `${COLUNAS * 100}% ${LINHAS * 100}%`,
      backgroundPosition: `${((i % COLUNAS) / (COLUNAS - 1)) * 100}% ${(Math.floor(i / COLUNAS) / (LINHAS - 1)) * 100}%`,
    }} />
  );
}

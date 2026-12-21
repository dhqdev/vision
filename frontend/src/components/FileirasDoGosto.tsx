/**
 * "Porque você curte ...": uma fileira por gênero favorito do perfil
 * (perfis/gostos.ts), com os títulos do gênero nos catálogos dos add-ons
 * (lib/porGenero). Usada nas abas Filmes e Séries.
 */
import { useEffect, useState } from "react";
import { titulosDoGenero, type TipoVod } from "../lib/porGenero";
import { generoPorId, type Genero } from "../onboarding/generos";
import { useGostos } from "../perfis/gostos";
import type { MetaPreview } from "../types";
import { Fileira } from "./Cartoes";
import { CartaoDoCatalogo } from "./FileiraCatalogo";

export function FileirasDoGosto({ tipo, deitado, maximo = 3 }: { tipo: TipoVod; deitado: boolean; maximo?: number }) {
  const gostos = useGostos();
  const chave = `${tipo}|${gostos.slice(0, maximo).join(",")}`;
  const [filas, setFilas] = useState<{ de: string; filas: { g: Genero; itens: MetaPreview[] }[] } | null>(null);
  useEffect(() => {
    const generos = gostos.slice(0, maximo).map(generoPorId).filter((g): g is Genero => !!g);
    if (!generos.length) return;
    let vivo = true;
    Promise.all(generos.map(async (g) => ({ g, itens: await titulosDoGenero(g, [tipo]).catch(() => [] as MetaPreview[]) })))
      .then((f) => { if (vivo) setFilas({ de: chave, filas: f }); });
    return () => { vivo = false; };
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!filas || filas.de !== chave) return null;
  const usados = new Set<string>();
  return (
    <>
      {filas.filas.map(({ g, itens }) => {
        const novos = itens.filter((m) => !usados.has(`${m.type}/${m.id}`)).slice(0, 20);
        novos.forEach((m) => usados.add(`${m.type}/${m.id}`));
        if (novos.length < 4) return null;
        return (
          <Fileira key={g.id} titulo={`Porque você curte ${g.nome}`} className={`fileira-genero${deitado ? " fileira-deitada" : ""}`}>
            {novos.map((m) => <CartaoDoCatalogo key={`${m.type}/${m.id}`} m={m} deitado={deitado} />)}
          </Fileira>
        );
      })}
    </>
  );
}

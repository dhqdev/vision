/**
 * As fileiras dos catálogos, uma embaixo da outra (Início, Filmes, Séries...).
 * As da primeira tela entram na hora; as outras guardam o lugar e vão sendo
 * montadas nos intervalos (aosPoucos.ts). Trocar de aba deixa de travar enquanto
 * vinte fileiras são montadas, e a página já nasce com a altura certa.
 */
import { Fragment, type ReactNode } from "react";
import { nomeCatalogo } from "../lib/nomes";
import type { CatalogRow } from "../types";
import { useAosPoucos } from "./aosPoucos";
import { EsqueletoFileiras } from "./Carregando";
import { chaveCatalogo, FileiraCatalogo } from "./FileiraCatalogo";

export function FileirasAosPoucos({ rows, deitado, comTipo = true, cabem, depoisDe = 0, entre }: {
  rows: CatalogRow[];
  deitado: boolean;
  comTipo?: boolean;
  /** Quantas aparecem na primeira tela. */
  cabem: number;
  /** O que vai no meio da lista, depois da fileira de número `depoisDe` (ou da última, se houver menos). */
  depoisDe?: number;
  entre?: ReactNode;
}) {
  const montadas = useAosPoucos(rows.length, cabem);
  const meio = Math.min(depoisDe, rows.length);
  return (
    <>
      {meio === 0 && entre}
      {rows.map((row, i) => (
        <Fragment key={chaveCatalogo(row)}>
          {i >= montadas
            ? <section className={`fileira fileira-vaga${deitado ? " fileira-deitada" : ""}`} aria-hidden="true" />
            : row.pending
              ? <EsqueletoFileiras quantas={1} deitado={deitado} rotulo={`Carregando ${nomeCatalogo(row.name)}`} />
              : <FileiraCatalogo row={row} deitado={deitado} comTipo={comTipo} />}
          {i + 1 === meio && entre}
        </Fragment>
      ))}
    </>
  );
}

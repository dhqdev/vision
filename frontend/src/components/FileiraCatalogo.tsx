/**
 * Uma fileira de um catálogo de add-on (a mesma linha do /api/board): cartões
 * deitados no computador e no tablet, capas em pé no celular.
 */
import { abrirFicha, assistir } from "../lib/abrir";
import { navigate, withQuery } from "../router";
import type { CatalogRow, MetaPreview } from "../types";
import { nomeCatalogo } from "../lib/nomes";
import { CartaoCapa, CartaoDeitado, Fileira, rotuloTipo } from "./Cartoes";

export const chaveCatalogo = (row: { addon: { key: string }; type: string; id: string }) => `${row.addon.key}/${row.type}/${row.id}`;

export const rotuloItem = (m: MetaPreview) => [rotuloTipo(m.type), m.releaseInfo].filter(Boolean).join(" · ");

export function CartaoDoCatalogo({ m, deitado }: { m: MetaPreview; deitado: boolean }) {
  return deitado ? (
    <CartaoDeitado meta={m} rotulo={rotuloItem(m)} aoAbrir={() => abrirFicha(m.type, m.id)} aoAssistir={() => assistir(m.type, m.id)} />
  ) : (
    <CartaoCapa titulo={m.name} capa={m.poster} rotulo={m.releaseInfo || rotuloTipo(m.type)} formato={m.posterShape}
      aoAbrir={() => abrirFicha(m.type, m.id)} />
  );
}

export function FileiraCatalogo({ row, deitado, comTipo = true, verMais = true }: { row: CatalogRow; deitado: boolean; comTipo?: boolean; verMais?: boolean }) {
  return (
    <Fileira
      className={deitado ? "fileira-deitada" : ""}
      titulo={<>{nomeCatalogo(row.name)} <small className="fileira-origem">{comTipo ? `${rotuloTipo(row.type)} · ` : ""}{row.addon.name}</small></>}
      aoVerTodos={row.error || !verMais ? undefined : () => navigate(withQuery("/discover", { section: row.section && ["movie", "series", "anime"].includes(row.section) ? row.section : undefined, catalog: chaveCatalogo(row) }))}
      rotuloVerTodos="Ver mais"
    >
      {row.error
        ? <p className="fileira-erro">O add-on {row.addon.name} não respondeu: {row.error}</p>
        : row.items.map((m) => <CartaoDoCatalogo key={`${m.type}/${m.id}`} m={m} deitado={deitado} />)}
    </Fileira>
  );
}

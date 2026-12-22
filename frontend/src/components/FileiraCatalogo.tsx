/**
 * Uma fileira de um catálogo de add-on (a mesma linha do /api/board): cartões
 * deitados no computador e no tablet, capas em pé no celular.
 */
import { memo } from "react";
import { veFontes } from "../api";
import { abrirTitulo, assistir } from "../lib/abrir";
import { navigate, withQuery } from "../router";
import type { CatalogRow, MetaPreview } from "../types";
import { nomeCatalogo } from "../lib/nomes";
import { CartaoCapa, CartaoDeitado, Fileira, rotuloTipo } from "./Cartoes";

export const chaveCatalogo = (row: { addon: { key: string }; type: string; id: string }) => `${row.addon.key}/${row.type}/${row.id}`;

export const rotuloItem = (m: MetaPreview) => [rotuloTipo(m.type), m.releaseInfo].filter(Boolean).join(" · ");

export function CartaoDoCatalogo({ m, deitado }: { m: MetaPreview; deitado: boolean }) {
  return deitado ? (
    <CartaoDeitado meta={m} rotulo={rotuloItem(m)} aoAbrir={() => abrirTitulo(m)} aoAssistir={() => assistir(m.type, m.id)} />
  ) : (
    <CartaoCapa titulo={m.name} capa={m.poster} rotulo={m.releaseInfo || rotuloTipo(m.type)} formato={m.posterShape} nota={m.imdbRating}
      aoAbrir={() => abrirTitulo(m)} />
  );
}

/** O mesmo cartão para quem olha: o mesmo título, com o mesmo texto e a mesma imagem. */
const mesmoCartao = (a: MetaPreview, b: MetaPreview) => a === b || (a.id === b.id && a.type === b.type && a.name === b.name && a.poster === b.poster
  && a.background === b.background && a.posterShape === b.posterShape && a.releaseInfo === b.releaseInfo && a.imdbRating === b.imdbRating);
const mesmaFileira = (a: CatalogRow, b: CatalogRow) => a === b || (a.addon.key === b.addon.key && a.type === b.type && a.id === b.id && a.name === b.name
  && a.section === b.section && a.error === b.error && a.items.length === b.items.length && a.items.every((m, i) => mesmoCartao(m, b.items[i])));

interface PropsFileiraCatalogo { row: CatalogRow; deitado: boolean; comTipo?: boolean; verMais?: boolean }

/** As fileiras guardadas aparecem na hora e as do servidor chegam por trás, quase sempre iguais: aí nada é refeito. */
export const FileiraCatalogo = memo(function FileiraCatalogo({ row, deitado, comTipo = true, verMais = true }: PropsFileiraCatalogo) {
  return (
    <Fileira
      className={deitado ? "fileira-deitada" : ""}
      titulo={<>{nomeCatalogo(row.name)} {(comTipo || veFontes()) && <small className="fileira-origem">{[comTipo ? rotuloTipo(row.type) : "", veFontes() ? row.addon.name : ""].filter(Boolean).join(" · ")}</small>}</>}
      aoVerTodos={row.error || !verMais ? undefined : () => navigate(withQuery("/discover", { section: row.section && ["movie", "series", "anime"].includes(row.section) ? row.section : undefined, catalog: chaveCatalogo(row) }))}
      rotuloVerTodos="Ver mais"
    >
      {row.error
        ? <p className="fileira-erro">{veFontes() ? `O add-on ${row.addon.name} não respondeu: ${row.error}` : "Esta lista não carregou agora. Tente de novo daqui a pouco."}</p>
        : row.items.map((m) => <CartaoDoCatalogo key={`${m.type}/${m.id}`} m={m} deitado={deitado} />)}
    </Fileira>
  );
}, (a, b) => a.deitado === b.deitado && a.comTipo === b.comTipo && a.verMais === b.verMais && mesmaFileira(a.row, b.row));

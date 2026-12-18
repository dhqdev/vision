import { useState } from "react";
import { get } from "../api";
import { Empty, ErrorBox, PosterCard, Row, Spinner, typeLabel, useLoad } from "../components/ui";
import { href, withQuery } from "../router";
import type { CatalogRow, LibraryItem } from "../types";

export default function Home() {
  const [type, setType] = useState("");
  const types = useLoad(() => get<{ types: string[] }>("/api/types"), []);
  const board = useLoad(() => get<{ rows: CatalogRow[] }>(withQuery("/api/board", { type, limit: 20 })), [type]);
  const cw = useLoad(() => get<{ items: LibraryItem[] }>("/api/library/continue-watching?limit=20"), []);

  const noAddons = types.data && types.data.types.length === 0;

  return (
    <div className="page">
      {noAddons && (
        <div className="alert info">
          Nenhum catálogo disponível. Instale add-ons em <a href="#/addons">Add-ons</a> (por exemplo Cinemeta).
        </div>
      )}

      {cw.data && cw.data.items.length > 0 && (
        <Row title="Continuar assistindo">
          {cw.data.items.map((it) => (
            <div key={it.id} className="cw-item">
              <PosterCard
                item={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }}
                subtitle={it.state.duration > 0 ? `${Math.round((it.state.timeOffset / it.state.duration) * 100)}% assistido` : undefined}
              />
              {it.state.duration > 0 && (
                <div className="progress">
                  <div style={{ width: `${Math.min(100, (it.state.timeOffset / it.state.duration) * 100)}%` }} />
                </div>
              )}
            </div>
          ))}
        </Row>
      )}

      <div className="chips">
        <button className={type === "" ? "chip active" : "chip"} onClick={() => setType("")}>
          Tudo
        </button>
        {types.data?.types.map((t) => (
          <button key={t} className={type === t ? "chip active" : "chip"} onClick={() => setType(t)}>
            {typeLabel(t)}
          </button>
        ))}
      </div>

      {board.loading && <Spinner label="Consultando os catálogos dos add-ons…" />}
      {board.error && <ErrorBox error={board.error} onRetry={board.reload} />}
      {board.data?.rows.map((row) => (
        <Row
          key={`${row.addon.key}/${row.type}/${row.id}`}
          title={
            <>
              {row.name} <span className="muted small">· {typeLabel(row.type)} · {row.addon.name}</span>
            </>
          }
          extra={
            <a className="link" href={withQuery("#/discover", { catalog: `${row.addon.key}/${row.type}/${row.id}` })}>
              Ver tudo →
            </a>
          }
        >
          {row.error ? (
            <div className="alert error small">Erro do add-on: {row.error}</div>
          ) : row.items.length === 0 ? (
            <Empty>Sem itens</Empty>
          ) : (
            row.items.map((m) => <PosterCard key={m.id} item={m} />)
          )}
        </Row>
      ))}
      {board.data && board.data.rows.length === 0 && !noAddons && <Empty>Nenhum catálogo para este tipo.</Empty>}
      <p className="muted small">
        Dica: abra um título para ver as fontes de todos os add-ons instalados. <a href={href("console")}>Console da API</a> para testar as rotas.
      </p>
    </div>
  );
}

/**
 * Minha lista (a Biblioteca do Vision) no layout dos Favoritos do Ovion: o
 * Continuar assistindo em fileira e a grade de capas, com pílulas de tipo e de
 * ordem. As mesmas rotas de antes: /api/library (sort, type, includeRemoved,
 * includeTemp), /api/library/continue-watching, o dismiss e o DELETE (purge).
 */
import { useEffect, useState } from "react";
import { del, enc, get, post } from "../api";
import { CartaoCapa, CartaoDeitado, Fileira, rotuloTipo } from "../components/Cartoes";
import { EsqueletoGrade } from "../components/Carregando";
import { IconePlay } from "../components/Icones";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirFicha, assistir } from "../lib/abrir";
import { marcarNaLista } from "../lib/biblioteca";
import { navigate } from "../router";
import type { LibraryItem } from "../types";
import { fracaoAssistida, rotuloEpisodio } from "./Home";
import { pluralTipo } from "./Discover";
import "../styles/telas-vs.css";

const ORDENS: [string, string][] = [
  ["lastwatched", "Vistos por último"],
  ["added", "Adicionados por último"],
  ["name", "Nome"],
  ["timeswatched", "Mais assistidos"],
];

export default function Library() {
  const celular = useEhCelular();
  const [type, setType] = useState("");
  const [sort, setSort] = useState("lastwatched");
  const [history, setHistory] = useState(false);
  const lib = useLoad(
    () => get<{ items: LibraryItem[] }>(`/api/library?sort=${sort}${type ? `&type=${enc(type)}` : ""}${history ? "&includeRemoved=true&includeTemp=true" : ""}`),
    [type, sort, history],
  );
  const cw = useLoad(() => get<{ items: LibraryItem[] }>("/api/library/continue-watching"), []);
  const [tipos, setTipos] = useState<string[]>([]);
  useEffect(() => {
    const novos = (lib.data?.items ?? []).map((i) => i.type);
    setTipos((t) => (novos.some((n) => !t.includes(n)) ? Array.from(new Set([...t, ...novos])) : t));
  }, [lib.data]);

  const itens = lib.data?.items ?? [];
  const continuar = cw.data?.items ?? [];

  return (
    <Tela className="tela-favoritos tela-lista-vs">
      <div className="tela-miolo">
        <h1 className="tela-titulo">Minha lista</h1>
        <p className="tela-sub">Os títulos que você guardou e o que está assistindo.</p>
      </div>

      {continuar.length > 0 && (
        <Fileira titulo="Continuar assistindo" className={`fileira-continuar${celular ? "" : " fileira-deitada"}`}>
          {continuar.map((it) => {
            const ep = rotuloEpisodio(it);
            const video = it.state.videoId && it.state.videoId !== it.id ? it.state.videoId : undefined;
            const dispensar = async () => {
              await post(`/api/library/${enc(it.type)}/${enc(it.id)}/dismiss`);
              cw.reload();
            };
            return celular ? (
              <CartaoCapa key={`${it.type}/${it.id}`} titulo={it.name} capa={it.poster} rotulo={ep ?? rotuloTipo(it.type)}
                progresso={fracaoAssistida(it)} aoAbrir={() => assistir(it.type, it.id, video)} aoRemover={() => void dispensar()}
                extra={<span className="cartao-capa-play" aria-hidden="true"><IconePlay /></span>} />
            ) : (
              <CartaoDeitado key={`${it.type}/${it.id}`} meta={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }}
                rotulo={ep ?? rotuloTipo(it.type)} progresso={fracaoAssistida(it)}
                aoAbrir={() => abrirFicha(it.type, it.id)} aoAssistir={() => assistir(it.type, it.id, video)} aoRemover={() => void dispensar()} />
            );
          })}
        </Fileira>
      )}

      <div className="tela-miolo">
        <div className="vs-lista-filtros">
          <nav className="fav-pilulas" aria-label="Tipo">
            <button type="button" className={`fav-pilula${type === "" ? " on" : ""}`} onClick={() => setType("")}>Tudo</button>
            {tipos.map((t) => (
              <button key={t} type="button" className={`fav-pilula${type === t ? " on" : ""}`} onClick={() => setType(t)}>{pluralTipo(t)}</button>
            ))}
          </nav>
          <div className="vs-lista-ordem">
            <label>
              <span>Ordem</span>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                {ORDENS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </label>
            <button type="button" className={`fav-pilula${history ? " on" : ""}`} aria-pressed={history} onClick={() => setHistory((h) => !h)}
              title="Mostrar também os assistidos e os removidos">
              Histórico
            </button>
          </div>
        </div>

        {lib.loading && !lib.data && <EsqueletoGrade quantos={12} rotulo="Abrindo a sua lista" />}
        {lib.error && <ErrorBox error={lib.error} onRetry={lib.reload} />}
        {lib.data && itens.length === 0 && (
          <div className="tela-vazio sem-lista">
            <h2>Nada por aqui ainda</h2>
            <p>Toque em “Minha lista” na ficha de um filme ou série para guardar aqui.</p>
            <button type="button" className="sem-lista-acao" onClick={() => navigate("/")}>Explorar o Início</button>
          </div>
        )}
        <div className="grade">
          {itens.map((it) => (
            <div key={`${it.type}/${it.id}`} className={`grade-item${it.removed ? " removido" : ""}`}>
              <CartaoCapa
                titulo={it.name}
                capa={it.poster}
                formato={it.posterShape}
                progresso={it.state.timeOffset > 0 ? fracaoAssistida(it) : undefined}
                rotulo={it.removed ? "No histórico" : it.state.timesWatched > 0 ? `Assistido ${it.state.timesWatched}×` : rotuloEpisodio(it) ?? rotuloTipo(it.type)}
                aoAbrir={() => abrirFicha(it.type, it.id)}
              />
              <button
                type="button"
                className="grade-tirar"
                title={it.removed ? "Apagar do histórico" : "Tirar da Minha lista"}
                aria-label={it.removed ? `Apagar ${it.name} do histórico` : `Tirar ${it.name} da Minha lista`}
                onClick={async () => {
                  await del(`/api/library/${enc(it.type)}/${enc(it.id)}${it.removed ? "?purge=true" : ""}`);
                  if (!it.removed) marcarNaLista(it.type, it.id, false);
                  lib.reload();
                }}
              >
                {it.removed ? "×" : "♥"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </Tela>
  );
}

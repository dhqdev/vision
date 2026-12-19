/**
 * Início no layout do Ovion: o destaque no alto (no celular, o cartaz grande
 * com os botões embaixo; no computador, a imagem larga ocupando a primeira
 * tela), o Continuar assistindo, o Top 10 e as fileiras dos catálogos.
 *
 * Os dados são os mesmos de antes, das mesmas rotas: /api/types, /api/board,
 * /api/library/continue-watching e o dismiss do Continuar assistindo.
 */
import { useMemo, useState } from "react";
import { enc, get, post, veFontes } from "../api";
import { BotaoChat } from "../chat/BotaoChat";
import { CartaoCapa, CartaoDeitado, CartaoRanking, Fileira, Heroi, HeroiCartaz, rotuloTipo, type Destaque } from "../components/Cartoes";
import { EsqueletoFileiras } from "../components/Carregando";
import { FileiraCatalogo } from "../components/FileiraCatalogo";
import { IconeInfo, IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { MarcaVision } from "../components/Marca";
import { BuscaUniversal } from "../components/shell/Busca";
import { Avatar } from "../components/shell/Navegacao";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirFicha, assistir } from "../lib/abrir";
import { useBoard, visiveis } from "../lib/board";
import { alternarNaLista, naLista, useBiblioteca } from "../lib/biblioteca";
import { navigate } from "../router";
import { nomeCatalogo } from "../lib/nomes";
import type { CatalogRow, LibraryItem, MetaPreview, TmdbDetails, User } from "../types";

/** "tt123:1:4" → "T1 · E4" (o episódio em que parou). */
export function rotuloEpisodio(item: { id: string; state: { videoId?: string } }): string | null {
  const v = item.state.videoId;
  if (!v || v === item.id) return null;
  const m = /:(\d+):(\d+)$/.exec(v);
  return m ? `T${Number(m[1])} · E${Number(m[2])}` : null;
}

export const fracaoAssistida = (it: LibraryItem) =>
  it.state.duration > 0 ? Math.min(1, it.state.timeOffset / it.state.duration) : undefined;

/** O destaque desta visita: um dos primeiros títulos com imagem larga (fica o mesmo até recarregar). */
let sorteio: number | null = null;
function escolherDestaque(rows: CatalogRow[]): MetaPreview | null {
  const candidatos = rows.flatMap((r) => r.items.slice(0, 6)).filter((m) => m.background).slice(0, 8);
  if (!candidatos.length) return rows.find((r) => r.items.length)?.items[0] ?? null;
  if (sorteio === null) sorteio = Math.floor(Math.random() * 1000);
  return candidatos[sorteio % candidatos.length];
}

function TopoCelular({ user }: { user: User }) {
  return (
    <header className="inicio-topo">
      <div className="inicio-topo-linha">
        <div className="inicio-topo-marca">
          <MarcaVision tamanho={32} />
          <h1>Início</h1>
        </div>
        <div className="inicio-topo-botoes">
          <BotaoChat className="inicio-topo-chat" />
          <button type="button" className="inicio-topo-perfil" onClick={() => navigate("/ajustes")} aria-label={`Conta de ${user.name || user.email}. Abrir os ajustes`}>
            <Avatar user={user} tamanho={30} />
          </button>
        </div>
      </div>
      <BuscaUniversal />
    </header>
  );
}

export default function Home({ user }: { user: User }) {
  const celular = useEhCelular();
  useBiblioteca();
  const types = useLoad(() => get<{ types: string[] }>("/api/types"), []);
  const board = useBoard({ section: "home", limit: 20 });
  const cw = useLoad(() => get<{ items: LibraryItem[] }>("/api/library/continue-watching?limit=20"), []);
  const [tirados, setTirados] = useState<Set<string>>(new Set());

  const noAddons = types.data && types.data.types.length === 0;
  const rows = useMemo(() => visiveis(board.rows ?? []), [board.rows]);
  const prontas = useMemo(() => rows.filter((r) => !r.pending), [rows]);
  const destaque = useMemo(() => escolherDestaque(prontas), [prontas]);
  // O destaque em português (título, sinopse, fundo e logo do TMDB); sem TMDB, fica o do add-on.
  const ficha = useLoad(async () => {
    if (!destaque) return null;
    const de = `${destaque.type}/${destaque.id}`;
    if (destaque.type !== "movie" && destaque.type !== "series") return { de, pt: null };
    const pt = await get<{ details: TmdbDetails }>(`/api/details/${enc(destaque.type)}/${enc(destaque.id)}`).then((r) => r.details).catch(() => null);
    return { de, pt };
  }, [destaque?.type, destaque?.id]);
  const pt = ficha.data?.pt ?? null;
  const continuar = (cw.data?.items ?? []).filter((it) => !tirados.has(`${it.type}/${it.id}`));

  // Espera a ficha (meio segundo) antes de mostrar o destaque: sem isso ele
  // aparecia em inglês e trocava de imagem na frente da pessoa.
  const fichaPronta = !!destaque && (ficha.data?.de === `${destaque.type}/${destaque.id}` || !!ficha.error);
  const heroi: Destaque | null = !destaque || !fichaPronta ? null : {
    titulo: pt?.title || destaque.name,
    selos: [rotuloTipo(destaque.type), destaque.releaseInfo || pt?.year, pt?.certification ? `${pt.certification === "L" ? "Livre" : pt.certification + " anos"}` : "", destaque.imdbRating ? `★ ${destaque.imdbRating}` : ""].filter(Boolean) as string[],
    sinopse: pt?.overview || destaque.description,
    fundo: pt?.backdrop || destaque.background,
    capa: pt?.poster || destaque.poster,
    capaLimpa: pt?.posterClean,
  };
  const naMinhaLista = destaque ? naLista(destaque.type, destaque.id) : false;
  const acoes = destaque && (
    <>
      <button type="button" className="heroi-btn heroi-btn-play" onClick={() => assistir(destaque.type, destaque.id)}>
        <IconePlay /> {destaque.type === "series" && !celular ? "Assistir à série" : "Assistir"}
      </button>
      <button type="button" className={`heroi-btn heroi-btn-vidro${naMinhaLista ? " ativo" : ""}`} aria-pressed={naMinhaLista}
        onClick={() => { void alternarNaLista(destaque).catch(() => undefined); }}>
        {naMinhaLista ? <IconeOk /> : <IconeMais />} Minha lista
      </button>
      {!celular && (
        <button type="button" className="heroi-btn heroi-btn-vidro" onClick={() => abrirFicha(destaque.type, destaque.id)}>
          <IconeInfo /> Mais informações
        </button>
      )}
    </>
  );
  const linhaCartaz = destaque ? [rotuloTipo(destaque.type), ...(pt?.genres?.length ? pt.genres.slice(0, 3) : destaque.genres?.length ? destaque.genres.slice(0, 3) : destaque.releaseInfo ? [destaque.releaseInfo] : [])] : [];

  const dispensar = async (it: LibraryItem) => {
    setTirados((s) => new Set(s).add(`${it.type}/${it.id}`));
    try {
      await post(`/api/library/${enc(it.type)}/${enc(it.id)}/dismiss`);
    } catch {
      cw.reload();
    }
  };

  const deitado = !celular;
  const classeDeitada = deitado ? " fileira-deitada" : "";
  const ranking = prontas.find((r) => r.items.length >= 5);

  return (
    <Tela className="tela-inicio">
      {celular && <TopoCelular user={user} />}
      {celular
        ? <HeroiCartaz item={heroi} logo={pt?.logo || destaque?.logo} linha={linhaCartaz} acoes={acoes}
            aoAbrir={() => { if (destaque) abrirFicha(destaque.type, destaque.id); }} />
        : <Heroi item={heroi} logo={pt?.logo || destaque?.logo} acoes={acoes} />}

      {noAddons && (
        <div className="tela-vazio sem-lista">
          <h2>Nenhum catálogo por aqui ainda</h2>
          <p>{veFontes() ? "Instale add-ons de catálogo (por exemplo o Cinemeta) para encher o Início de filmes e séries." : "O conteúdo está sendo preparado. Volte em instantes."}</p>
          {user?.superAdmin && <button type="button" className="sem-lista-acao" onClick={() => navigate("/superadmin")}>Abrir o Super Admin</button>}
        </div>
      )}

      {continuar.length > 0 && (
        <Fileira titulo="Continuar assistindo" className={`fileira-continuar${classeDeitada}`}>
          {continuar.map((it) => {
            const ep = rotuloEpisodio(it);
            const video = it.state.videoId && it.state.videoId !== it.id ? it.state.videoId : undefined;
            return deitado ? (
              <CartaoDeitado key={`${it.type}/${it.id}`}
                meta={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }}
                rotulo={ep ?? rotuloTipo(it.type)} progresso={fracaoAssistida(it)}
                aoAbrir={() => abrirFicha(it.type, it.id)} aoAssistir={() => assistir(it.type, it.id, video)}
                aoRemover={() => void dispensar(it)} />
            ) : (
              <CartaoCapa key={`${it.type}/${it.id}`} titulo={it.name} capa={it.poster}
                rotulo={ep ?? rotuloTipo(it.type)} progresso={fracaoAssistida(it)}
                aoAbrir={() => assistir(it.type, it.id, video)} aoRemover={() => void dispensar(it)}
                extra={<span className="cartao-capa-play" aria-hidden="true"><IconePlay /></span>} />
            );
          })}
        </Fileira>
      )}

      {board.loading && !board.rows && <EsqueletoFileiras quantas={3} deitado={deitado} rotulo="Carregando os catálogos" className="inicio-esqueleto" />}
      {board.error && <div className="tela-miolo"><ErrorBox error={board.error} onRetry={board.reload} /></div>}

      {ranking && (
        <Fileira titulo={`Top 10 · ${nomeCatalogo(ranking.name)}`} className="fileira-ranking">
          {ranking.items.slice(0, 10).map((m, n) => (
            <CartaoRanking key={`${m.type}/${m.id}`} posicao={n + 1} titulo={m.name} capa={m.poster} aoAbrir={() => abrirFicha(m.type, m.id)} />
          ))}
        </Fileira>
      )}

      {rows.map((row) => row.pending
        ? <EsqueletoFileiras key={`${row.addon.key}/${row.type}/${row.id}`} quantas={1} deitado={deitado} rotulo={`Carregando ${row.name}`} />
        : <FileiraCatalogo key={`${row.addon.key}/${row.type}/${row.id}`} row={row} deitado={deitado} />)}

      {board.rows && rows.length === 0 && !noAddons && (
        <div className="tela-vazio"><h2>Nada para mostrar</h2><p>{veFontes() ? "Os add-ons instalados não têm catálogos para o Início." : "Ainda não há títulos por aqui. Volte em instantes."}</p></div>
      )}
    </Tela>
  );
}

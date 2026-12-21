/**
 * Início no layout do Ovion: o destaque no alto (no celular, o cartaz grande
 * com os botões embaixo; no computador, a imagem larga ocupando a primeira
 * tela), o Continuar assistindo, o Top 10 e as fileiras dos catálogos.
 *
 * Os dados são os mesmos de antes, das mesmas rotas: /api/types, /api/board,
 * /api/library/continue-watching e o dismiss do Continuar assistindo.
 *
 * Sugestões como no Ovion: "Porque você curte ..." com os gêneros favoritos do
 * perfil (escolhidos no onboarding ou nos Ajustes) e "Porque você assistiu ..."
 * com o gênero do último título do Continuar assistindo, pelos catálogos dos
 * add-ons que filtram por gênero (lib/porGenero). Com gêneros escolhidos, o
 * destaque do alto também prefere um título deles.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { enc, get, post, veFontes } from "../api";
import { BotaoChat } from "../chat/BotaoChat";
import { CartaoCapa, CartaoDeitado, CartaoRanking, Fileira, Heroi, HeroiCartaz, rotuloTipo, type Destaque } from "../components/Cartoes";
import { EsqueletoFileiras } from "../components/Carregando";
import { CartaoDoCatalogo, FileiraCatalogo } from "../components/FileiraCatalogo";
import { IconeInfo, IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { MarcaVision } from "../components/Marca";
import { useFundo } from "../components/shell/Fundo";
import { Avatar, useOutrasSecoes } from "../components/shell/Navegacao";
import { FileiraStreaming } from "../components/Streamings";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirFicha, assistir } from "../lib/abrir";
import { aquecer } from "../lib/aquecer";
import { useBoard, visiveis } from "../lib/board";
import { alternarNaLista, naLista, useBiblioteca } from "../lib/biblioteca";
import { navigate } from "../router";
import { nomeCatalogo } from "../lib/nomes";
import { titulosDoGenero, type TipoVod } from "../lib/porGenero";
import { generoDoNome, generoPorId, type Genero } from "../onboarding/generos";
import { useGostos } from "../perfis/gostos";
import { EnfeiteDaMarca, Luzinhas } from "../epoca/Ambiente";
import { useClima } from "../epoca/efeitos";
import type { CatalogRow, LibraryItem, MetaPreview, TmdbDetails, User } from "../types";

/** "tt123:1:4" → "T1 · E4" (o episódio em que parou). */
export function rotuloEpisodio(item: { id: string; state: { videoId?: string } }): string | null {
  const v = item.state.videoId;
  if (!v || v === item.id) return null;
  const m = /:(\d+):(\d+)$/.exec(v);
  return m ? `T${Number(m[1])} · E${Number(m[2])}` : null;
}

const chave = (m: { type: string; id: string }) => `${m.type}/${m.id}`;

export const fracaoAssistida = (it: LibraryItem) =>
  it.state.duration > 0 ? Math.min(1, it.state.timeOffset / it.state.duration) : undefined;

/** O destaque desta visita: um dos primeiros títulos com imagem larga (fica o mesmo até recarregar). */
let sorteio: number | null = null;
function escolherDestaque(rows: CatalogRow[], preferidos: Genero[]): MetaPreview | null {
  const todos = rows.flatMap((r) => r.items.slice(0, 6)).filter((m) => m.background);
  // Com gêneros favoritos, o destaque sai de um título deles (se algum estiver nas primeiras fileiras).
  const doGosto = preferidos.length ? todos.filter((m) => (m.genres ?? []).some((g) => preferidos.includes(generoDoNome(g)!))) : [];
  const candidatos = (doGosto.length ? doGosto : todos).slice(0, 8);
  if (!candidatos.length) return rows.find((r) => r.items.length)?.items[0] ?? null;
  if (sorteio === null) sorteio = Math.floor(Math.random() * 1000);
  return candidatos[sorteio % candidatos.length];
}

/** Celular: o topo transparente por cima do cartaz (a marca, o suporte e o perfil). */
function TopoCelular({ user }: { user: User }) {
  const clima = useClima();
  const outras = useOutrasSecoes();
  return (
    <header className="inicio-topo">
      <div className="inicio-topo-linha">
        <div className="inicio-topo-marca">
          <span className="inicio-topo-logo">
            <MarcaVision tamanho={30} />
            {clima && <EnfeiteDaMarca clima={clima} />}
          </span>
          <strong>Vision</strong>
        </div>
        <div className="inicio-topo-botoes">
          <BotaoChat className="inicio-topo-chat" />
          <button type="button" className="inicio-topo-perfil" onClick={() => navigate("/ajustes")} aria-label={`Conta de ${user.name || user.email}. Abrir os ajustes`}>
            <Avatar user={user} tamanho={30} />
          </button>
        </div>
      </div>
      {/* As seções que não estão na barra de baixo (somem ao rolar, como nos apps). */}
      {outras.length > 0 && (
        <nav className="inicio-topo-atalhos" aria-label="Mais seções">
          {outras.map((a) => (
            <button key={a.rota} type="button" onClick={() => navigate(a.rota)}>{a.rotulo}</button>
          ))}
        </nav>
      )}
      {clima && <Luzinhas clima={clima} quantas={12} className="inicio-topo-luzinhas" />}
    </header>
  );
}

const IconeEstrela = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 3.2 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.5-4.2 6.1-.8z" /></svg>
);
const IconeCalendario = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>
);
const IconeMascaras = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5c3 1.3 6 1.3 9 0v6a4.5 4.5 0 0 1-9 0z" /><path d="M13 9c2.4-.9 4.8-.9 7 0v5.5a4.5 4.5 0 0 1-7.2 3.6" /><path d="M6.6 9.4h.01M10.4 9.4h.01M15.6 12.8h.01M18.4 12.8h.01" /></svg>
);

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
  const gostos = useGostos();
  const generosFav = useMemo(() => gostos.map(generoPorId).filter((g): g is Genero => !!g), [gostos]);
  const destaque = useMemo(() => escolherDestaque(prontas, generosFav), [prontas, generosFav]);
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
  // Celular: "Assistir" em branco e, ao lado, a pílula de vidro com Minha lista e Mais informações.
  const acoes = destaque && (celular ? (
    <>
      <button type="button" className="heroi-btn heroi-btn-play" onClick={() => assistir(destaque.type, destaque.id, undefined, destaque.releaseInfo)}>
        <IconePlay /> Assistir
      </button>
      <span className="heroi-pilula-vidro">
        <button type="button" className={naMinhaLista ? "ativo" : ""} aria-pressed={naMinhaLista}
          aria-label={naMinhaLista ? "Tirar da Minha lista" : "Pôr na Minha lista"}
          onClick={() => { void alternarNaLista(destaque).catch(() => undefined); }}>
          {naMinhaLista ? <IconeOk /> : <IconeMais />}
        </button>
        <i aria-hidden="true" />
        <button type="button" aria-label="Mais informações" onClick={() => abrirFicha(destaque.type, destaque.id, destaque.releaseInfo)}>
          <IconeInfo />
        </button>
      </span>
    </>
  ) : (
    <>
      <button type="button" className="heroi-btn heroi-btn-play" onClick={() => assistir(destaque.type, destaque.id, undefined, destaque.releaseInfo)}>
        <IconePlay /> {destaque.type === "series" ? "Assistir à série" : "Assistir"}
      </button>
      <button type="button" className={`heroi-btn heroi-btn-vidro${naMinhaLista ? " ativo" : ""}`} aria-pressed={naMinhaLista}
        onClick={() => { void alternarNaLista(destaque).catch(() => undefined); }}>
        {naMinhaLista ? <IconeOk /> : <IconeMais />} Minha lista
      </button>
      <button type="button" className="heroi-btn heroi-btn-vidro" onClick={() => abrirFicha(destaque.type, destaque.id, destaque.releaseInfo)}>
        <IconeInfo /> Mais informações
      </button>
    </>
  ));
  // A linha do cartaz no celular: nota, ano e gênero, cada um com o ícone dele.
  const generoCartaz = destaque ? (pt?.genres?.[0] || destaque.genres?.[0] || rotuloTipo(destaque.type)) : "";
  const anoCartaz = destaque ? (pt?.year || destaque.releaseInfo || "") : "";
  const linhaCartaz = destaque ? [
    destaque.imdbRating ? <><IconeEstrela /> {destaque.imdbRating}</> : null,
    anoCartaz ? <><IconeCalendario /> {String(anoCartaz).slice(0, 4)}</> : null,
    generoCartaz ? <><IconeMascaras /> {generoCartaz}</> : null,
  ].filter(Boolean) as ReactNode[] : [];
  useFundo(heroi?.fundo || heroi?.capa);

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

  // "Porque você curte ...": até 4 gêneros favoritos, cada um com os títulos dele.
  const chaveGostos = gostos.join(",");
  const [filasGenero, setFilasGenero] = useState<{ de: string; filas: { g: Genero; itens: MetaPreview[] }[] } | null>(null);
  useEffect(() => {
    const escolhidos = generosFav.slice(0, 4);
    if (!escolhidos.length) return;
    let vivo = true;
    Promise.all(escolhidos.map(async (g) => ({ g, itens: await titulosDoGenero(g).catch(() => [] as MetaPreview[]) })))
      .then((filas) => { if (vivo) setFilasGenero({ de: chaveGostos, filas }); });
    return () => { vivo = false; };
  }, [chaveGostos]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sem repetir o Top 10, nem o mesmo título em duas fileiras de gênero.
  const fileirasGenero = useMemo(() => {
    if (!filasGenero || filasGenero.de !== chaveGostos) return [];
    const usados = new Set((ranking?.items ?? []).slice(0, 10).map(chave));
    return filasGenero.filas.map(({ g, itens }) => {
      const novos = itens.filter((m) => !usados.has(chave(m))).slice(0, 20);
      novos.forEach((m) => usados.add(chave(m)));
      return { g, itens: novos };
    }).filter((f) => f.itens.length >= 4);
  }, [filasGenero, chaveGostos, ranking]);

  // O que tem mais chance de tocar (o primeiro do Continuar assistindo e o
  // destaque) já vai sendo preparado: a ficha, as fontes e, no servidor, o
  // começo do torrent. O Assistir então começa quase na hora.
  const primeiro = continuar[0];
  const videoDoPrimeiro = primeiro?.state.videoId && primeiro.state.videoId !== primeiro.id ? primeiro.state.videoId : undefined;
  useEffect(() => {
    if (!primeiro && !destaque) return;
    const t = window.setTimeout(() => {
      if (document.hidden) return;
      if (primeiro) aquecer(primeiro.type, primeiro.id, { video: videoDoPrimeiro });
      if (destaque) aquecer(destaque.type, destaque.id, { ano: destaque.releaseInfo });
    }, 1200);
    return () => window.clearTimeout(t);
  }, [primeiro?.type, primeiro?.id, videoDoPrimeiro, destaque?.type, destaque?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Porque você assistiu ...": o gênero (da ficha do TMDB) do último filme ou série do Continuar assistindo.
  const ultimo = continuar.find((it) => it.type === "movie" || it.type === "series");
  const [parecidos, setParecidos] = useState<{ de: string; nome: string; itens: MetaPreview[] } | null>(null);
  useEffect(() => {
    if (!ultimo) return;
    let vivo = true;
    const de = chave(ultimo);
    (async () => {
      const d = await get<{ details: TmdbDetails }>(`/api/details/${enc(ultimo.type)}/${enc(ultimo.id)}`).then((r) => r.details).catch(() => null);
      const g = (d?.genres ?? []).map(generoDoNome).find((x): x is Genero => !!x);
      if (!g) return;
      const itens = (await titulosDoGenero(g, [ultimo.type as TipoVod]).catch(() => [] as MetaPreview[]))
        .filter((m) => m.id !== ultimo.id && (!d?.imdbId || m.id !== d.imdbId)).slice(0, 20);
      if (vivo && itens.length >= 4) setParecidos({ de, nome: d?.title || ultimo.name, itens });
    })();
    return () => { vivo = false; };
  }, [ultimo?.type, ultimo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const fileiraParecidos = parecidos && ultimo && parecidos.de === chave(ultimo) ? parecidos : null;

  const fileiraDoCatalogo = (row: CatalogRow) => row.pending
    ? <EsqueletoFileiras key={`${row.addon.key}/${row.type}/${row.id}`} quantas={1} deitado={deitado} rotulo={`Carregando ${row.name}`} />
    : <FileiraCatalogo key={`${row.addon.key}/${row.type}/${row.id}`} row={row} deitado={deitado} />;

  return (
    <Tela className="tela-inicio">
      {celular && <TopoCelular user={user} />}
      {celular
        ? <HeroiCartaz item={heroi} logo={pt?.logo || destaque?.logo} linha={linhaCartaz} acoes={acoes}
            aoAbrir={() => { if (destaque) abrirFicha(destaque.type, destaque.id, destaque.releaseInfo); }} />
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

      <FileiraStreaming />

      {board.loading && !board.rows && <EsqueletoFileiras quantas={3} deitado={deitado} rotulo="Carregando os catálogos" className="inicio-esqueleto" />}
      {board.error && <div className="tela-miolo"><ErrorBox error={board.error} onRetry={board.reload} /></div>}

      {ranking && (
        <Fileira titulo={`Top 10 · ${nomeCatalogo(ranking.name)}`} className="fileira-ranking">
          {ranking.items.slice(0, 10).map((m, n) => (
            <CartaoRanking key={`${m.type}/${m.id}`} posicao={n + 1} titulo={m.name} capa={m.poster} aoAbrir={() => abrirFicha(m.type, m.id)} />
          ))}
        </Fileira>
      )}

      {fileirasGenero.map(({ g, itens }) => (
        <Fileira key={g.id} titulo={`Porque você curte ${g.nome}`} className={`fileira-genero${classeDeitada}`}>
          {itens.map((m) => <CartaoDoCatalogo key={chave(m)} m={m} deitado={deitado} />)}
        </Fileira>
      ))}

      {!gostos.length && board.rows && rows.length > 0 && (
        <button type="button" className="inicio-convite-gostos" onClick={() => navigate("/ajustes?secao=gostos")}>
          <span className="inicio-convite-gostos-texto">
            <strong>Deixe o Início com a sua cara</strong>
            <span>Escolha os gêneros que você mais curte e a gente mostra mais deles aqui.</span>
          </span>
          <span className="inicio-convite-gostos-botao">Escolher gêneros</span>
        </button>
      )}

      {rows.slice(0, 3).map(fileiraDoCatalogo)}

      {fileiraParecidos && (
        <Fileira titulo={`Porque você assistiu ${fileiraParecidos.nome}`} className={`fileira-genero${classeDeitada}`}>
          {fileiraParecidos.itens.map((m) => <CartaoDoCatalogo key={chave(m)} m={m} deitado={deitado} />)}
        </Fileira>
      )}

      {rows.slice(3).map(fileiraDoCatalogo)}

      {board.rows && rows.length === 0 && !noAddons && (
        <div className="tela-vazio"><h2>Nada para mostrar</h2><p>{veFontes() ? "Os add-ons instalados não têm catálogos para o Início." : "Ainda não há títulos por aqui. Volte em instantes."}</p></div>
      )}
    </Tela>
  );
}

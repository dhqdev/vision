/**
 * Início no layout do Ovion: o destaque no alto (no celular, o cartaz grande
 * com os botões embaixo; no computador, a imagem larga ocupando a primeira
 * tela), o Continuar assistindo, o Top 10 e as fileiras dos catálogos.
 *
 * Os dados vêm de lib/inicio (o mesmo Início da TV, em tv/InicioTv.tsx).
 *
 * Sugestões como no Ovion: "Porque você curte ..." com os gêneros favoritos do
 * perfil (escolhidos no onboarding ou nos Ajustes) e "Porque você assistiu ..."
 * com o gênero do último título do Continuar assistindo, pelos catálogos dos
 * add-ons que filtram por gênero (lib/porGenero). Com gêneros escolhidos, o
 * destaque do alto também prefere um título deles.
 */
import type { ReactNode } from "react";
import { veFontes } from "../api";
import { BotaoChat } from "../chat/BotaoChat";
import { CartaoCapa, CartaoDeitado, CartaoRanking, Fileira, Heroi, HeroiCartaz, rotuloTipo, type Destaque } from "../components/Cartoes";
import { EsqueletoFileiras } from "../components/Carregando";
import { CartaoDoCatalogo, FileiraCatalogo } from "../components/FileiraCatalogo";
import { IconeInfo, IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { MarcaVision } from "../components/Marca";
import { useFundo } from "../components/shell/Fundo";
import { Avatar } from "../components/shell/Navegacao";
import { FileiraStreaming } from "../components/Streamings";
import { Tela } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox } from "../components/ui";
import { abrirTitulo, assistir } from "../lib/abrir";
import { alternarNaLista, naLista } from "../lib/biblioteca";
import { chaveDe, fracaoAssistida, rotuloEpisodio, useInicio, videoGuardado } from "../lib/inicio";
import { navigate } from "../router";
import { nomeCatalogo } from "../lib/nomes";
import { EnfeiteDaMarca, Luzinhas } from "../epoca/Ambiente";
import { useClima } from "../epoca/efeitos";
import type { CatalogRow, User } from "../types";

/** Celular: o topo transparente por cima do cartaz (a marca, o suporte e o perfil). */
function TopoCelular({ user }: { user: User }) {
  const clima = useClima();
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
  const { board, rows, semAddons, gostos, destaque, pt, fichaPronta, continuar, dispensar, ranking, fileirasGenero, parecidos } = useInicio();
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
        <button type="button" aria-label="Mais informações" onClick={() => abrirTitulo(destaque)}>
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
      <button type="button" className="heroi-btn heroi-btn-vidro" onClick={() => abrirTitulo(destaque)}>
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

  const deitado = !celular;
  const classeDeitada = deitado ? " fileira-deitada" : "";
  const fileiraDoCatalogo = (row: CatalogRow) => row.pending
    ? <EsqueletoFileiras key={`${row.addon.key}/${row.type}/${row.id}`} quantas={1} deitado={deitado} rotulo={`Carregando ${row.name}`} />
    : <FileiraCatalogo key={`${row.addon.key}/${row.type}/${row.id}`} row={row} deitado={deitado} />;

  return (
    <Tela className="tela-inicio">
      {celular && <TopoCelular user={user} />}
      {celular
        ? <HeroiCartaz item={heroi} logo={pt?.logo || destaque?.logo} linha={linhaCartaz} acoes={acoes}
            aoAbrir={() => { if (destaque) abrirTitulo(destaque); }} />
        : <Heroi item={heroi} logo={pt?.logo || destaque?.logo} acoes={acoes} />}

      {semAddons && (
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
            const video = videoGuardado(it);
            return deitado ? (
              <CartaoDeitado key={`${it.type}/${it.id}`}
                meta={{ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape }}
                rotulo={ep ?? rotuloTipo(it.type)} progresso={fracaoAssistida(it)}
                aoAbrir={() => abrirTitulo(it)} aoAssistir={() => assistir(it.type, it.id, video)}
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
            <CartaoRanking key={`${m.type}/${m.id}`} posicao={n + 1} titulo={m.name} capa={m.poster} aoAbrir={() => abrirTitulo(m)} />
          ))}
        </Fileira>
      )}

      {fileirasGenero.map(({ g, itens }) => (
        <Fileira key={g.id} titulo={`Porque você curte ${g.nome}`} className={`fileira-genero${classeDeitada}`}>
          {itens.map((m) => <CartaoDoCatalogo key={chaveDe(m)} m={m} deitado={deitado} />)}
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

      {parecidos && (
        <Fileira titulo={`Porque você assistiu ${parecidos.nome}`} className={`fileira-genero${classeDeitada}`}>
          {parecidos.itens.map((m) => <CartaoDoCatalogo key={chaveDe(m)} m={m} deitado={deitado} />)}
        </Fileira>
      )}

      {rows.slice(3).map(fileiraDoCatalogo)}

      {board.rows && rows.length === 0 && !semAddons && (
        <div className="tela-vazio"><h2>Nada para mostrar</h2><p>{veFontes() ? "Os add-ons instalados não têm catálogos para o Início." : "Ainda não há títulos por aqui. Volte em instantes."}</p></div>
      )}
    </Tela>
  );
}

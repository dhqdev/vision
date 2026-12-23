/**
 * Filmes, Séries (e os outros tipos dos add-ons) no layout do "On Demand" do
 * Ovion: a barra de vidro com a busca e as pílulas, a imagem do destaque ao
 * fundo, as fileiras dos catálogos do tipo e, ao abrir um catálogo, a grade
 * com os gêneros.
 *
 * As chamadas são as mesmas de antes: /api/catalogs, /api/board?type= (a
 * mesma do filtro de tipo do Início) e /api/catalog/{addon}/{type}/{id} com
 * genre e skip (que andam do tamanho da página de cada add-on).
 *
 * Em Filmes e Séries, depois da primeira fileira, entram as "Porque você curte
 * ..." dos gêneros favoritos do perfil (como no Ovion).
 */
import { nomeCatalogo, nomesUnicos } from "../lib/nomes";
import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { enc, get, veFontes } from "../api";
import { useAosPoucos } from "../components/aosPoucos";
import { rotuloTipo } from "../components/Cartoes";
import { EsqueletoFileiras, EsqueletoGrade } from "../components/Carregando";
import { chaveCatalogo } from "../components/FileiraCatalogo";
import { FileirasAosPoucos } from "../components/FileirasAosPoucos";
import { FileirasDoGosto } from "../components/FileirasDoGosto";
import { FundoDestaque, passarPor } from "../components/FundoDestaque";
import { secaoDoDescobrir } from "../components/shell/secao";
import { Tela, useCasca } from "../components/shell/Tela";
import { useEhCelular } from "../components/tela";
import { ErrorBox, useLoad } from "../components/ui";
import { abrirTitulo } from "../lib/abrir";
import { useBoard, visiveis } from "../lib/board";
import { useCatalogos } from "../lib/catalogos";
import { naLista, useBiblioteca } from "../lib/biblioteca";
import { navigate, withQuery, type Route } from "../router";
import { temSecao, useSecoes } from "../lib/secoes";
import { BarraGeneros, nomeDoGenero } from "../components/BarraGeneros";
import { Sorteio } from "../components/Sorteio";
import { ResultadosBusca } from "../components/shell/Busca";
import type { CatalogRow, MetaPreview } from "../types";
import "../styles/vod.css";
import "../styles/telas-vs.css";
import { imagemPara } from "../lib/imagens";

const PLURAL: Record<string, string> = { movie: "Filmes", series: "Séries", anime: "Anime", channel: "Canais", tv: "TV ao vivo" };
export const pluralTipo = (t: string) => PLURAL[t] ?? t.charAt(0).toUpperCase() + t.slice(1);

export const Capa = memo(function Capa({ m, aoPassar }: { m: MetaPreview; aoPassar?: (fundo: string | null) => void }) {
  const [quebrou, setQuebrou] = useState(false);
  useBiblioteca(); // a estrela da Minha lista
  const fav = naLista(m.type, m.id);
  return (
    <button type="button" className="vod-card-poster" onClick={() => abrirTitulo(m)} title={m.name}
      onMouseEnter={() => aoPassar?.(m.background ?? null)} onMouseLeave={() => aoPassar?.(null)}>
      <div className="vod-card-poster-thumb">
        {m.poster && !quebrou
          ? <img src={imagemPara(m.poster, "capa")} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} />
          : <span className="vod-poster-letra">{m.name.charAt(0)}</span>}
        {fav && <span className="vod-badge-favorito" title="Na Minha lista">★</span>}
      </div>
      <strong className="vod-card-poster-nome">{m.name}</strong>
      {(m.releaseInfo || m.imdbRating) && <small className="vod-card-poster-ano">{[m.releaseInfo, m.imdbRating ? `★ ${m.imdbRating}` : ""].filter(Boolean).join(" · ")}</small>}
    </button>
  );
});

/** A grade de um catálogo (até 100 títulos): os da primeira tela na hora, o resto em levas. */
function Grade({ itens, larga }: { itens: MetaPreview[]; larga: boolean }) {
  const montados = useAosPoucos(itens.length, 24, 12);
  return (
    <div className={`vod-grade-cards${larga ? " larga" : ""}`}>
      {itens.slice(0, montados).map((m) => <Capa key={`${m.type}/${m.id}`} m={m} aoPassar={passarPor} />)}
    </div>
  );
}

export default function Discover({ route }: { route: Route }) {
  const celular = useEhCelular();
  const user = useCasca()?.user;
  useBiblioteca();
  const secao = secaoDoDescobrir(route);
  const catalogs = useCatalogos(secao);
  const q = route.query;
  const selectedKey = q.get("catalog") ?? "";
  const genre = q.get("genre") ?? "";
  const skip = Number(q.get("skip") ?? 0) || 0;
  const [termo, setTermo] = useState("");
  const [sorteando, setSorteando] = useState(false);
  const secoes = useSecoes();

  const browsable = useMemo(
    () => (catalogs.data ?? []).filter((c) => c.boardEligible || c.supportsGenre),
    [catalogs.data],
  );
  const tipos = useMemo(() => Array.from(new Set(browsable.map((c) => c.type))), [browsable]);
  const selected = useMemo(
    () => (selectedKey ? (catalogs.data ?? []).find((c) => chaveCatalogo(c) === selectedKey) ?? null : null),
    [catalogs.data, selectedKey],
  );
  const modoGrade = selectedKey !== "";
  // Por seção (Filmes, Séries, Anime) as fileiras são da seção toda; sem seção, de um tipo.
  const tipo = secao ? "" : selected?.type ?? q.get("type") ?? (catalogs.data ? tipos[0] ?? "" : "");

  const genreRequired = selected?.extra.some((e) => e.name === "genre" && e.isRequired);
  const effectiveGenre = genre || (genreRequired ? selected?.genres?.[0] ?? "" : "");

  // Um catálogo: a mesma chamada da tela Descobrir de antes.
  const page = useLoad(async () => {
    if (!selected) return null;
    const path = `/api/catalog/${enc(selected.addon.key)}/${enc(selected.type)}/${enc(selected.id)}`;
    return get<{ row: CatalogRow }>(withQuery(path, { genre: effectiveGenre, skip: skip || undefined }));
  }, [selected?.addon.key, selected?.type, selected?.id, effectiveGenre, skip]);

  // O tamanho da página deste catálogo (20, 50, 100…), para o Anterior: a maior já vista, porque a última vem menor.
  const tamanhos = useRef(new Map<string, number>());
  const chavePasso = `${selectedKey}|${effectiveGenre}`;
  const vindos = (page.data?.row.nextSkip ?? 0) - skip;
  if (!page.loading && vindos > (tamanhos.current.get(chavePasso) ?? 0)) tamanhos.current.set(chavePasso, vindos);
  const passo = tamanhos.current.get(chavePasso) || 100;

  // As fileiras da seção (ou do tipo), aparecendo conforme os add-ons respondem.
  const board = useBoard(modoGrade || (!secao && !tipo) ? null : secao ? { section: secao, limit: 20 } : { type: tipo, limit: 20 });

  useEffect(() => { passarPor(null); }, [selectedKey, tipo]);

  const go = (params: Record<string, string | number | undefined>) =>
    navigate(withQuery("/discover", { section: secao || undefined, catalog: selected ? chaveCatalogo(selected) : undefined, genre, skip, ...params }));

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const t = termo.trim();
    if (t) navigate(withQuery("/search", { q: t }));
  };

  const rows = visiveis(board.rows ?? []);
  // Um add-on às vezes repete o mesmo título na página; aparece uma vez só.
  const itens = useMemo(() => {
    const vistos = new Set<string>();
    return (page.data?.row.items ?? []).filter((m) => {
      const k = `${m.type}/${m.id}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  }, [page.data]);
  const fundo = (modoGrade ? itens : rows.flatMap((r) => r.items)).find((m) => m.background)?.background ?? null;
  const catalogosDoTipo = secao ? browsable : browsable.filter((c) => c.type === tipo);
  const nomeSecao = secao ? pluralTipo(secao) : tipo ? pluralTipo(tipo) : "Catálogos";
  const larga = itens.length > 0 && itens.every((m) => m.posterShape === "landscape");
  const titulo = selected ? nomeCatalogo(selected.name) : nomeSecao;
  const nomes = nomesUnicos(catalogosDoTipo);
  const tipoDoGosto = secao === "movie" || secao === "series" ? secao : !secao && (tipo === "movie" || tipo === "series") ? tipo : null;

  // Filmes, Séries e Anime: a barra de baixo com os gêneros (do primeiro catálogo
  // da seção que filtra por gênero), os filtros e o sorteio.
  const comBarra = secao !== "";
  const procurando = !comBarra && termo.trim() !== "";
  const catGenero = useMemo(() => {
    const cands = browsable.filter((c) => c.supportsGenre && (c.genres?.length ?? 0) >= 3);
    return cands.find((c) => c.boardEligible) ?? cands[0] ?? null;
  }, [browsable]);
  const chaveGenero = catGenero ? chaveCatalogo(catGenero) : "";
  const generoAtivo = selected && chaveGenero && chaveCatalogo(selected) === chaveGenero ? effectiveGenre : "";
  const escolherGenero = (g: string) => {
    if (!g || !catGenero) { navigate(withQuery("/discover", { section: secao || undefined })); return; }
    navigate(withQuery("/discover", { section: secao || undefined, catalog: chaveGenero, genre: g }));
  };
  const atalho = secao === "series" && temSecao(secoes, "anime") && secoes !== null
    ? { nome: "Anime", aoEscolher: () => navigate(withQuery("/discover", { section: "anime" })) }
    : secao === "anime" ? { nome: "‹ Séries", aoEscolher: () => navigate(withQuery("/discover", { section: "series" })) } : undefined;
  const nomeDaSecao = nomeSecao.toLowerCase();
  const descricaoSorteio = generoAtivo ? `${nomeDaSecao} de ${nomeDoGenero(generoAtivo)}` : selected ? `${nomeDaSecao} de “${titulo}”` : nomeDaSecao;
  const poolSorteio = modoGrade ? itens : rows.flatMap((r) => r.items);
  const tituloDaGrade = generoAtivo ? `${nomeSecao} de ${nomeDoGenero(generoAtivo)}` : titulo;

  return (
    <Tela className={`tela-catalogo${comBarra ? " com-barra-generos" : ""}`}>
      <div className="vod-catalog">
        <FundoDestaque url={fundo} />

        {!comBarra && <nav className="vod-sub-barra" aria-label="Catálogos">
          <form className="vod-sub-barra-acoes" onSubmit={buscar} role="search">
            <label className="vod-sub-busca" title="Buscar filmes, séries e mais">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input type="search" placeholder="Buscar filmes, séries, animes…" autoComplete="off" autoCorrect="off" spellCheck={false}
                enterKeyHint="search" aria-label="Buscar título" value={termo} onChange={(e) => setTermo(e.target.value)} />
              {termo && <button type="button" className="vod-sub-busca-limpar" aria-label="Limpar busca" onClick={() => setTermo("")}>×</button>}
            </label>
          </form>
          <div className="vod-sub-barra-pills">
            {modoGrade ? (
              <>
                <button type="button" className="vod-sub-pill vod-sub-pill-voltar" onClick={() => navigate(withQuery("/discover", secao ? { section: secao } : { type: tipo || undefined }))}>‹ {nomeSecao}</button>
                {selected && catalogosDoTipo.map((c) => (
                  <button key={chaveCatalogo(c)} type="button" className={`vod-sub-pill${chaveCatalogo(c) === selectedKey ? " ativa" : ""}`}
                    onClick={() => navigate(withQuery("/discover", { section: secao || undefined, catalog: chaveCatalogo(c) }))} title={veFontes() ? `${c.name} — ${c.addon.name}` : c.name}>
                    {nomes.get(c) ?? c.name}
                  </button>
                ))}
              </>
            ) : (
              <>
                {!secao && tipos.map((t) => (
                  <button key={t} type="button" className={`vod-sub-pill${t === tipo ? " ativa" : ""}`} onClick={() => navigate(withQuery("/discover", { type: t }))}>
                    {pluralTipo(t)}
                  </button>
                ))}
                {!secao && catalogosDoTipo.length > 0 && <span className="vs-pilula-divisor" aria-hidden="true" />}
                {catalogosDoTipo.map((c) => (
                  <button key={chaveCatalogo(c)} type="button" className="vod-sub-pill" title={veFontes() ? `${c.name} — ${c.addon.name}` : c.name}
                    onClick={() => navigate(withQuery("/discover", { section: secao || undefined, catalog: chaveCatalogo(c) }))}>
                    {nomes.get(c) ?? c.name}
                  </button>
                ))}
              </>
            )}
          </div>
        </nav>}

        {/* Digitou no campo do alto: os títulos aparecem aqui mesmo, a cada letra. */}
        {procurando ? <div className="busca-na-tela"><ResultadosBusca termo={termo} aoTrocarTermo={setTermo} /></div> : <>
        <header className="vs-catalogo-topo">
          {comBarra && modoGrade && (
            <button type="button" className="vs-voltar-secao" onClick={() => navigate(withQuery("/discover", { section: secao }))}>‹ {nomeSecao}</button>
          )}
          <h1 className="tela-titulo">
            {comBarra && modoGrade ? tituloDaGrade : titulo}
            {comBarra && modoGrade && page.data && itens.length > 0 && (
              <span className="vs-contagem">{itens.length + skip}{page.data.row.hasMore ? "+" : ""}</span>
            )}
          </h1>
          {selected && (!comBarra || veFontes()) && <p className="tela-sub">{rotuloTipo(selected.type)}{veFontes() ? ` · ${selected.addon.name}` : ""}</p>}
        </header>

        {catalogs.loading && !catalogs.data && (modoGrade
          ? <div className="vod-conteudo-grade"><EsqueletoGrade quantos={18} rotulo="Carregando os catálogos" /></div>
          : <EsqueletoFileiras quantas={3} deitado={!celular} rotulo="Carregando os catálogos" />)}
        {catalogs.error && <div className="vod-conteudo-grade"><ErrorBox error={catalogs.error} onRetry={catalogs.reload} /></div>}
        {catalogs.data && browsable.length === 0 && !modoGrade && (
          <div className="tela-vazio sem-lista">
            <h2>Nenhum catálogo para navegar</h2>
            <p>{veFontes() ? "Instale add-ons de catálogo para ver filmes e séries aqui." : "Ainda não há títulos nesta seção. Volte em instantes."}</p>
            {user?.superAdmin && <button type="button" className="sem-lista-acao" onClick={() => { location.href = "/admin#addons"; }}>Abrir o painel do super admin</button>}
          </div>
        )}
        {modoGrade && catalogs.data && !selected && (
          <p className="vod-aviso">{veFontes() ? "Esse catálogo não existe mais (o add-on pode ter sido removido)." : "Esta lista não está mais disponível."} <a href="#/discover">Ver os catálogos</a></p>
        )}

        {/* As fileiras do tipo */}
        {!modoGrade && (
          <div className="vod-conteudo-fileiras vs-fileiras">
            {board.loading && !board.rows && <EsqueletoFileiras quantas={3} deitado={!celular} rotulo="Carregando os catálogos" />}
            {board.error && <div className="vod-conteudo-grade"><ErrorBox error={board.error} onRetry={board.reload} /></div>}
            {rows.length > 0 && (
              <FileirasAosPoucos rows={rows} deitado={!celular} comTipo={!secao || secao === "anime"} cabem={celular ? 3 : 4}
                depoisDe={1} entre={tipoDoGosto && <FileirasDoGosto tipo={tipoDoGosto} deitado={!celular} />} />
            )}
            {!board.loading && board.rows && rows.length === 0 && browsable.length > 0 && (
              <p className="vod-aviso">Os catálogos de {nomeSecao.toLowerCase()} ainda estão respondendo. Escolha uma lista em Filtros, embaixo.</p>
            )}
          </div>
        )}

        {/* Um catálogo, em grade */}
        {selected && (
          <div className="vod-conteudo-grade">
            {selected.supportsGenre && selected.genres && selected.genres.length > 0 && !(comBarra && chaveCatalogo(selected) === chaveGenero) && (
              <div className="pilulas vs-generos" role="group" aria-label="Gêneros">
                {!genreRequired && <button type="button" className={effectiveGenre === "" ? "on" : ""} onClick={() => go({ genre: undefined, skip: undefined })}>Todos</button>}
                {selected.genres.map((g) => (
                  <button key={g} type="button" className={effectiveGenre === g ? "on" : ""} onClick={() => go({ genre: g, skip: undefined })}>{g}</button>
                ))}
              </div>
            )}
            {page.loading && <EsqueletoGrade quantos={18} rotulo="Carregando os títulos" formato={larga ? "deitado" : "capa"} />}
            {page.error && <ErrorBox error={page.error} onRetry={page.reload} />}
            {page.data?.row.error && <p className="vod-aviso">Este catálogo não respondeu agora. Escolha outro nas pílulas acima — o Vision tenta de novo sozinho.</p>}
            {!page.loading && (
              <Grade key={`${selectedKey}|${effectiveGenre}|${skip}`} itens={itens} larga={larga} />
            )}
            {page.data && itens.length === 0 && !page.data.row.error && <p className="vod-aviso">Nada aqui.</p>}
            {selected.supportsSkip && page.data && (skip > 0 || page.data.row.hasMore) && (
              <div className="vs-paginas">
                <button type="button" className="vod-sub-pill" disabled={skip === 0} onClick={() => go({ skip: Math.max(0, skip - passo) || undefined })}>‹ Anterior</button>
                <span>a partir do item {skip + 1}</span>
                <button type="button" className="vod-sub-pill" disabled={!page.data.row.hasMore} onClick={() => go({ skip: page.data?.row.nextSkip ?? skip + passo })}>Próxima ›</button>
              </div>
            )}
          </div>
        )}
        </>}
      </div>
      {comBarra && !catalogs.error && (!catalogs.data || browsable.length > 0) && (
        <BarraGeneros
          generos={catGenero?.genres ?? []}
          carregando={!catalogs.data}
          genero={generoAtivo}
          aoEscolherGenero={escolherGenero}
          atalho={atalho}
          filtros={catalogosDoTipo.map((c) => ({ chave: chaveCatalogo(c), nome: nomes.get(c) ?? c.name, ativa: chaveCatalogo(c) === selectedKey && !generoAtivo }))}
          aoEscolherFiltro={(chave) => navigate(withQuery("/discover", { section: secao || undefined, catalog: chave }))}
          aoSortear={() => setSorteando(true)}
        />
      )}
      {sorteando && <Sorteio titulos={poolSorteio} descricao={descricaoSorteio} aoFechar={() => setSorteando(false)} />}
    </Tela>
  );
}

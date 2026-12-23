/**
 * Filmes, Séries e Anime na TV: o destaque da seção, as fileiras dos catálogos
 * e os gêneros em cartões coloridos. Um gênero (ou um catálogo) abre em grade.
 * As rotas são as do Descobrir: /api/catalogs, /api/board e /api/catalog.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { enc, get } from "../api";
import { CuboCarregando } from "../components/Carregando";
import { nomeDoGenero } from "../components/BarraGeneros";
import { chaveCatalogo } from "../components/FileiraCatalogo";
import { secaoDoDescobrir } from "../components/shell/secao";
import { Sorteio } from "../components/Sorteio";
import { useLoad } from "../components/ui";
import { useBoard, visiveis } from "../lib/board";
import { useBiblioteca } from "../lib/biblioteca";
import { nomeCatalogo, nomesUnicos } from "../lib/nomes";
import { titulosDoGenero } from "../lib/porGenero";
import { generoDoNome, generoPorId, type Genero } from "../onboarding/generos";
import { useGostos } from "../perfis/gostos";
import { navigate, replaceRoute, withQuery, type Route } from "../router";
import type { CatalogInfo, CatalogRow, MetaPreview } from "../types";
import { Fileiras, type CartaoTv, type LinhaTv } from "./Fileiras";
import { useFicha } from "./ficha";
import { GradeTv } from "./GradeTv";
import { BotoesDoDestaque, cartaoDe, linhaDoCatalogo, useAquecerParado } from "./InicioTv";
import { guardarLugar } from "./lugares";
import { useOpcoes, type Opcoes } from "./OpcoesTv";
import { Pilulas } from "./Pilulas";
import { FundoTv, Vitrine } from "./Vitrine";

const NOME: Record<string, string> = { movie: "Filmes", series: "Séries", anime: "Anime" };
const CORES: readonly (readonly [string, string])[] = [["#4f46e5", "#1e1b4b"], ["#0f766e", "#042f2e"], ["#b45309", "#451a03"], ["#9d174d", "#500724"], ["#1d4ed8", "#172554"], ["#6d28d9", "#2e1065"]];

export function CatalogoTv({ route }: { route: Route }) {
  const secao = secaoDoDescobrir(route) || "movie";
  const catalogs = useLoad(() => get<{ catalogs: CatalogInfo[] }>(withQuery("/api/catalogs", { section: secao })), [secao]);
  const lista = useMemo(() => (catalogs.data?.catalogs ?? []).filter((c) => c.boardEligible || c.supportsGenre), [catalogs.data]);
  const escolhido = route.query.get("catalog") ?? "";
  if (escolhido) return <UmCatalogo key={`${secao}/${escolhido}`} secao={secao} chave={escolhido} genero={route.query.get("genre") ?? ""} lista={lista} carregando={catalogs.loading && !catalogs.data} />;
  return <Secao key={secao} secao={secao} lista={lista} />;
}

/** O catálogo da seção que filtra por gênero. */
function comGenero(lista: CatalogInfo[]): CatalogInfo | null {
  const cands = lista.filter((c) => c.supportsGenre && (c.genres?.length ?? 0) >= 3);
  return cands.find((c) => c.boardEligible) ?? cands[0] ?? null;
}

let sorteio = -1;

function Secao({ secao, lista }: { secao: string; lista: CatalogInfo[] }) {
  useBiblioteca();
  const board = useBoard({ section: secao, limit: 20 });
  const rows = useMemo(() => visiveis(board.rows ?? []), [board.rows]);
  const { abrir, painel } = useOpcoes();
  const [noAlto, setNoAlto] = useState(true);
  const [emFoco, setEmFoco] = useState<CartaoTv | null>(null);
  const [sorteando, setSorteando] = useState(false);

  const destaque = useMemo(() => {
    const com = rows.flatMap((r) => r.items.slice(0, 5)).filter((m) => m.background).slice(0, 10);
    if (!com.length) return rows.find((r) => r.items.length)?.items[0] ?? null;
    if (sorteio < 0) sorteio = Math.floor(Math.random() * 1000);
    return com[sorteio % com.length];
  }, [rows]);
  const doDestaque = useFicha(destaque, 0);
  const ficha = useFicha(noAlto ? null : emFoco?.meta ?? null);
  useAquecerParado(noAlto ? null : emFoco?.meta);

  const filas = useFilasDoGosto(secao);
  const linhas = useMemo<LinhaTv[]>(() => {
    const cat = rows.filter((r) => r.pending || r.items.length).map((r) => linhaDoCatalogo(r, abrir));
    const out = cat.slice(0, 1);
    const g = comGenero(lista);
    if (g) {
      out.push({
        chave: "generos", titulo: "Gêneros", formato: "genero",
        itens: (g.genres ?? []).map((nome, i) => ({
          chave: nome, nome: nomeDoGenero(nome), cores: generoDoNome(nome)?.cor ?? CORES[i % CORES.length],
          aoAbrir: () => navigate(withQuery("/discover", { section: secao, catalog: chaveCatalogo(g), genre: nome })),
        })),
      });
    }
    for (const f of filas) out.push({ chave: `g/${f.g.id}`, titulo: `Porque você curte ${f.g.nome}`, formato: "deitado", itens: f.itens.map((m) => cartaoDe(m, abrir)) });
    out.push(...cat.slice(1));
    const nomes = nomesUnicos(lista);
    if (lista.length > 1) {
      out.push({
        chave: "listas", titulo: "Todas as listas", formato: "genero",
        itens: lista.map((c, i) => ({ chave: chaveCatalogo(c), nome: nomes.get(c) ?? nomeCatalogo(c.name), cores: CORES[(i + 2) % CORES.length], aoAbrir: () => navigate(withQuery("/discover", { section: secao, catalog: chaveCatalogo(c) })) })),
      });
    }
    return out;
  }, [rows, lista, filas, secao, abrir]);
  const focou = useCallback((c: CartaoTv) => { setNoAlto(false); setEmFoco(c); }, []);
  const sortear = useMemo(() => rows.flatMap((r) => r.items), [rows]);

  if (board.error && !board.rows) {
    return <div className="tv-tela tv-vazia"><h1>Não deu para carregar {NOME[secao]?.toLowerCase()}</h1><p>{board.error}</p><button type="button" className="tv-botao principal" onClick={board.reload}>Tentar de novo</button></div>;
  }
  if (!linhas.some((l) => !l.pendente)) return <div className="tv-tela tv-vazia"><CuboCarregando texto={`Abrindo ${NOME[secao]?.toLowerCase() ?? "a seção"}`} /></div>;

  const meta = emFoco?.meta;
  const fundoDoDestaque = doDestaque?.backdrop || destaque?.background;
  return (
    <div className={`tv-tela tv-vitrines${noAlto ? " no-alto" : ""}`} onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}>
      <FundoTv src={noAlto || !meta ? fundoDoDestaque : ficha?.backdrop || meta.background} apagado={!noAlto && !meta} />
      <div className="tv-heroi" onFocus={() => { setNoAlto(true); guardarLugar(`secao/${secao}`, null); }}>
        {destaque && (
          <Vitrine grande item={{ meta: destaque }} ficha={doDestaque} selo={NOME[secao]}
            acoes={<><BotoesDoDestaque m={destaque} /><button type="button" className="tv-botao" onClick={() => setSorteando(true)}><IconeDado /> Surpreenda-me</button></>} />
        )}
      </div>
      {!noAlto && (meta
        ? <Vitrine item={{ meta }} ficha={ficha} />
        : <section className="tv-vitrine"><div key={emFoco?.chave} className="tv-vitrine-texto"><span className="tv-vitrine-selo">{NOME[secao]}</span><h1>{emFoco?.nome}</h1></div></section>)}
      <Fileiras lugar={`secao/${secao}`} linhas={linhas} base={548} baseAlto={destaque ? 760 : 548} noAlto={noAlto && !!destaque} acima={destaque ? ".tv-heroi .tv-vitrine-acoes" : undefined} aoFocar={focou} />
      {painel}
      {sorteando && <Sorteio titulos={sortear} descricao={NOME[secao]?.toLowerCase() ?? "títulos"} aoFechar={() => setSorteando(false)} />}
    </div>
  );
}

const IconeDado = () => (
  <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M8.5 8.5v.01M15.5 8.5v.01M12 12v.01M8.5 15.5v.01M15.5 15.5v.01" />
  </svg>
);

/** "Porque você curte ...": até 3 gêneros favoritos do perfil, só do tipo da seção. */
function useFilasDoGosto(secao: string) {
  const gostos = useGostos();
  const [filas, setFilas] = useState<{ g: Genero; itens: MetaPreview[] }[]>([]);
  const chave = gostos.join();
  useEffect(() => {
    if (secao !== "movie" && secao !== "series") return;
    let vivo = true;
    const gs = gostos.map(generoPorId).filter((g): g is Genero => !!g).slice(0, 3);
    void Promise.all(gs.map(async (g) => ({ g, itens: (await titulosDoGenero(g, [secao]).catch(() => [] as MetaPreview[])).slice(0, 20) })))
      .then((l) => { if (vivo) setFilas(l.filter((f) => f.itens.length >= 4)); });
    return () => { vivo = false; };
  }, [chave, secao]); // eslint-disable-line react-hooks/exhaustive-deps
  return filas;
}

/** Um catálogo inteiro (ou um gênero dele), em grade, pedindo as páginas conforme se desce. */
function UmCatalogo({ secao, chave, genero, lista, carregando }: { secao: string; chave: string; genero: string; lista: CatalogInfo[]; carregando: boolean }) {
  useBiblioteca();
  const c = lista.find((x) => chaveCatalogo(x) === chave) ?? null;
  const exige = c?.extra.some((e) => e.name === "genre" && e.isRequired);
  const g = genero || (exige ? c?.genres?.[0] ?? "" : "");
  const { abrir, painel } = useOpcoes();
  const { itens, buscando, erro, mais, tentar } = usePaginas(c, g);
  const cartoes = useMemo(() => itens.map((m) => cartaoDe(m, abrir as (o: Opcoes) => void)), [itens, abrir]);
  const nomes = nomesUnicos(lista);
  const titulo = c ? (g ? `${NOME[secao] ?? ""} · ${nomeDoGenero(g)}` : nomes.get(c) ?? nomeCatalogo(c.name)) : NOME[secao];
  const ir = (genre?: string) => replaceRoute(withQuery("/discover", { section: secao, catalog: chave, genre }));
  const pilulas = c && (c.genres?.length ?? 0) > 1 && c.supportsGenre
    ? [...(exige ? [] : [{ id: "", nome: "Todos", ativa: !g, aoEscolher: () => ir() }]), ...(c.genres ?? []).map((x) => ({ id: x, nome: nomeDoGenero(x), ativa: x === g, aoEscolher: () => ir(x) }))]
    : [];
  return (
    <>
      <GradeTv
        topo={<><h1>{titulo}</h1>{pilulas.length > 0 && <Pilulas rotulo="Gêneros" itens={pilulas} />}</>}
        base={pilulas.length ? 262 : 178}
        itens={cartoes} carregando={carregando || buscando} aoFim={mais}
        vazio={erro
          ? <><h2>Esta lista não respondeu agora</h2><p>{erro}</p><button type="button" className="tv-botao principal" onClick={tentar}>Tentar de novo</button></>
          : <><h2>Nada por aqui</h2><p>{c ? "Escolha outro gênero." : "Esta lista não está mais disponível."}</p></>}
      />
      {painel}
    </>
  );
}

function usePaginas(c: CatalogInfo | null, genero: string) {
  const [estado, setEstado] = useState<{ de: string; itens: MetaPreview[]; proxima: number | null; erro: string | null }>({ de: "", itens: [], proxima: 0, erro: null });
  const [vez, setVez] = useState(0);
  const pedindo = useRef("");
  const de = c ? `${chaveCatalogo(c)}|${genero}|${vez}` : "";
  const atual = estado.de === de ? estado : { de, itens: [] as MetaPreview[], proxima: 0 as number | null, erro: null as string | null };
  const buscar = useCallback((skip: number) => {
    if (!c) return;
    const k = `${de}|${skip}`;
    if (pedindo.current === k) return;
    pedindo.current = k;
    get<{ row: CatalogRow }>(withQuery(`/api/catalog/${enc(c.addon.key)}/${enc(c.type)}/${enc(c.id)}`, { genre: genero, skip: skip || undefined }))
      .then(({ row }) => setEstado((e) => {
        const antes = e.de === de ? e.itens : [];
        const vistos = new Set(antes.map((m) => `${m.type}/${m.id}`));
        const novos = row.items.filter((m) => { const x = `${m.type}/${m.id}`; if (vistos.has(x)) return false; vistos.add(x); return true; });
        const proxima = c.supportsSkip && row.hasMore && novos.length && row.nextSkip ? row.nextSkip : null;
        return { de, itens: [...antes, ...novos], proxima, erro: row.error && !antes.length ? "O catálogo está demorando." : null };
      }))
      .catch((e: unknown) => setEstado((x) => ({ de, itens: x.de === de ? x.itens : [], proxima: null, erro: e instanceof Error ? e.message : "Tente de novo em instantes." })));
  }, [de]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (de) buscar(0); }, [de, buscar]);
  const mais = useCallback(() => { if (atual.itens.length && atual.proxima) buscar(atual.proxima); }, [atual.itens.length, atual.proxima, buscar]);
  return { itens: atual.itens, erro: atual.erro, buscando: !!c && atual.proxima !== null && !atual.erro, mais, tentar: () => setVez((v) => v + 1) };
}

/**
 * Títulos de um gênero, pelos catálogos dos add-ons que filtram por gênero:
 * a lista vem do /api/catalogs (filmes e séries) e os títulos do
 * /api/catalog/{addon}/{tipo}/{id}?genre= — as mesmas rotas do Descobrir.
 * Usado pelas fileiras "Porque você curte ..." do Início e pelas capas dos
 * gêneros do onboarding.
 */
import { enc, get } from "../api";
import { GENEROS, generoDoNome, nomeNoCatalogo, type Genero } from "../onboarding/generos";
import { withQuery } from "../router";
import type { CatalogInfo, CatalogRow, MetaPreview, TmdbDetails } from "../types";

export type TipoVod = "movie" | "series";

let catalogos: Promise<CatalogInfo[]> | null = null;

/** Os catálogos de filme e de série que aceitam gênero (pedidos uma vez por visita). */
export function catalogosComGenero(): Promise<CatalogInfo[]> {
  catalogos ??= Promise.all((["movie", "series"] as const).map((section) =>
    get<{ catalogs: CatalogInfo[] }>(withQuery("/api/catalogs", { section })).then((r) => r.catalogs).catch(() => [] as CatalogInfo[])))
    .then((l) => {
      const out = l.flat().filter((c) => c.supportsGenre && (c.type === "movie" || c.type === "series") && (c.genres?.length ?? 0) > 0);
      if (!out.length) catalogos = null; // tenta de novo na próxima vez
      return out;
    });
  return catalogos;
}

const cache = new Map<string, Promise<MetaPreview[]>>();

/** Os títulos de um gênero num tipo: o primeiro catálogo que conhece o gênero. */
function doTipo(g: Genero, tipo: TipoVod): Promise<MetaPreview[]> {
  const k = `${g.id}/${tipo}`;
  let p = cache.get(k);
  if (!p) {
    p = catalogosComGenero().then(async (cats) => {
      for (const c of cats.filter((x) => x.type === tipo)) {
        const nome = nomeNoCatalogo(g, c.genres ?? []);
        if (!nome) continue;
        const r = await get<{ row: CatalogRow }>(withQuery(`/api/catalog/${enc(c.addon.key)}/${enc(c.type)}/${enc(c.id)}`, { genre: nome }));
        return r.row.items;
      }
      return [];
    });
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return p;
}

/** Os títulos de um gênero, filmes e séries intercalados, sem repetir. */
export async function titulosDoGenero(g: Genero, tipos: TipoVod[] = ["movie", "series"]): Promise<MetaPreview[]> {
  const listas = await Promise.all(tipos.map((t) => doTipo(g, t).catch(() => [] as MetaPreview[])));
  const out: MetaPreview[] = [];
  const vistos = new Set<string>();
  const maior = Math.max(0, ...listas.map((l) => l.length));
  for (let i = 0; i < maior; i++) {
    for (const l of listas) {
      const m = l[i];
      if (!m || vistos.has(`${m.type}/${m.id}`)) continue;
      vistos.add(`${m.type}/${m.id}`);
      out.push(m);
    }
  }
  return out;
}

export interface Parecidos { nome: string; itens: MetaPreview[]; /** Os gêneros do título (até 3), na ordem da ficha. */ generos: Genero[] }
const parecidos = new Map<string, Promise<Parecidos>>();

/**
 * Títulos parecidos com um filme ou série: os do gênero dele (pela ficha do
 * TMDB, /api/details), do mesmo tipo, sem ele mesmo. Os dois primeiros gêneros
 * que os catálogos conhecem, intercalados. Usado no "Porque você assistiu" do
 * Início e nas sugestões do player.
 */
export function parecidosCom(tipo: string, id: string): Promise<Parecidos> {
  const k = `${tipo}/${id}`;
  let p = parecidos.get(k);
  if (!p) {
    p = (async () => {
      const d = await get<{ details: TmdbDetails }>(`/api/details/${enc(tipo)}/${enc(id)}`).then((r) => r.details).catch(() => null);
      const todos = (d?.genres ?? []).map(generoDoNome).filter((x, i, a): x is Genero => !!x && a.indexOf(x) === i).slice(0, 3);
      const generos = todos.slice(0, 2);
      const tipos: TipoVod[] = tipo === "series" ? ["series"] : tipo === "movie" ? ["movie"] : ["movie", "series"];
      const listas = await Promise.all(generos.map((g) => titulosDoGenero(g, tipos).catch(() => [] as MetaPreview[])));
      const itens: MetaPreview[] = [];
      const vistos = new Set([id, d?.imdbId].filter(Boolean));
      for (let i = 0; i < Math.max(0, ...listas.map((l) => l.length)); i++) {
        for (const l of listas) {
          const m = l[i];
          if (!m || vistos.has(m.id)) continue;
          vistos.add(m.id);
          itens.push(m);
        }
      }
      return { nome: d?.title ?? "", itens: itens.slice(0, 24), generos: todos };
    })();
    p.catch(() => parecidos.delete(k));
    parecidos.set(k, p);
  }
  return p;
}

/* ───────────── a busca entende gênero ───────────── */

const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Outros jeitos de dizer cada gênero (sem acento, minúsculo). */
const APELIDOS: Record<string, string[]> = {
  acao: ["acao", "action", "luta", "tiroteio"],
  comedia: ["comedia", "comedy", "humor", "engracado", "engracados", "comedias", "besteirol"],
  drama: ["drama", "dramas"],
  terror: ["terror", "horror", "medo", "assustador", "assustadores", "sobrenatural"],
  suspense: ["suspense", "thriller", "misterio", "mistery", "mystery", "investigacao"],
  ficcao: ["ficcao", "ficcao cientifica", "sci fi", "scifi", "science fiction", "espaco", "espacial", "futurista"],
  romance: ["romance", "romantico", "romanticos", "romantica", "romanticas", "amor"],
  animacao: ["animacao", "animacoes", "animation", "desenho", "desenhos", "desenho animado", "desenhos animados"],
  crime: ["crime", "crimes", "policial", "policiais", "mafia", "gangster"],
  documentario: ["documentario", "documentarios", "documentary", "doc", "docs", "doc serie"],
  familia: ["familia", "family", "para a familia"],
  fantasia: ["fantasia", "fantasy", "magia", "fantasticos"],
  aventura: ["aventura", "aventuras", "adventure"],
  guerra: ["guerra", "guerras", "war", "militar"],
  reality: ["reality", "reality show", "realities", "reality tv"],
  kids: ["infantil", "infantis", "kids", "criancas", "crianca", "children"],
};

/** "filmes de terror", "séries de comédia", "terror", "anime de ação"… */
export interface GeneroBuscado { genero: Genero; tipos: TipoVod[]; rotulo: string }

/**
 * Se o que foi digitado é um gênero (sozinho ou com "filmes de"/"séries de"), qual.
 * Também aceita o começo do nome a partir de 4 letras ("comé", "documen").
 */
export function generoDaBusca(termo: string): GeneroBuscado | null {
  let t = sem(termo);
  if (t.length < 3) return null;
  let tipos: TipoVod[] = ["movie", "series"];
  const tipo = /^(filmes?|series?|seriados?|novelas?)\s+(de\s+|do\s+|da\s+)?/.exec(t);
  if (tipo) {
    tipos = tipo[1].startsWith("film") ? ["movie"] : ["series"];
    t = t.slice(tipo[0].length).trim();
  } else {
    const fim = /\s+(filmes?|series?)$/.exec(t);
    if (fim) { tipos = fim[1].startsWith("film") ? ["movie"] : ["series"]; t = t.slice(0, fim.index).trim(); }
  }
  if (t.length < 3) return null;
  const nomes = (g: Genero) => [...(APELIDOS[g.id] ?? []), ...[g.nome, ...g.pt, ...g.addon].map(sem)];
  let achou = GENEROS.find((g) => nomes(g).includes(t));
  if (!achou && t.length >= 4) achou = GENEROS.find((g) => nomes(g).some((n) => n.startsWith(t)));
  if (!achou) return null;
  const rotulo = tipos.length === 2 ? achou.nome : `${tipos[0] === "movie" ? "Filmes" : "Séries"} de ${achou.nome.toLowerCase()}`;
  return { genero: achou, tipos, rotulo };
}

/** Os gêneros cujo nome começa com o que foi digitado (para sugerir enquanto digita). */
export function generosQueComecamCom(termo: string): Genero[] {
  const t = sem(termo);
  if (t.length < 2) return [];
  return GENEROS.filter((g) => [g.nome, ...(APELIDOS[g.id] ?? [])].some((n) => sem(n).startsWith(t))).slice(0, 4);
}

/** A tela do Descobrir aberta neste gênero (o catálogo que o conhece), se algum conhece. */
export async function rotaDoGenero(g: Genero, tipo: TipoVod): Promise<string | null> {
  const cats = await catalogosComGenero();
  for (const c of cats.filter((x) => x.type === tipo)) {
    const nome = nomeNoCatalogo(g, c.genres ?? []);
    if (nome) return withQuery("/discover", { section: tipo, catalog: `${c.addon.key}/${c.type}/${c.id}`, genre: nome });
  }
  return null;
}

/**
 * Títulos de um gênero, pelos catálogos dos add-ons que filtram por gênero:
 * a lista vem do /api/catalogs (filmes e séries) e os títulos do
 * /api/catalog/{addon}/{tipo}/{id}?genre= — as mesmas rotas do Descobrir.
 * Usado pelas fileiras "Porque você curte ..." do Início e pelas capas dos
 * gêneros do onboarding.
 */
import { enc, get } from "../api";
import { generoDoNome, nomeNoCatalogo, type Genero } from "../onboarding/generos";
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

const parecidos = new Map<string, Promise<{ nome: string; itens: MetaPreview[] }>>();

/**
 * Títulos parecidos com um filme ou série: os do gênero dele (pela ficha do
 * TMDB, /api/details), do mesmo tipo, sem ele mesmo. Os dois primeiros gêneros
 * que os catálogos conhecem, intercalados. Usado no "Porque você assistiu" do
 * Início e nas sugestões do player.
 */
export function parecidosCom(tipo: string, id: string): Promise<{ nome: string; itens: MetaPreview[] }> {
  const k = `${tipo}/${id}`;
  let p = parecidos.get(k);
  if (!p) {
    p = (async () => {
      const d = await get<{ details: TmdbDetails }>(`/api/details/${enc(tipo)}/${enc(id)}`).then((r) => r.details).catch(() => null);
      const generos = (d?.genres ?? []).map(generoDoNome).filter((x, i, a): x is Genero => !!x && a.indexOf(x) === i).slice(0, 2);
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
      return { nome: d?.title ?? "", itens: itens.slice(0, 24) };
    })();
    p.catch(() => parecidos.delete(k));
    parecidos.set(k, p);
  }
  return p;
}

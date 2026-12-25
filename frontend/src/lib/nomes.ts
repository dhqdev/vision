/**
 * Nomes dos catálogos em português. Os add-ons mandam nomes em inglês
 * ("Popular", "Trending", "Latest Releases"…); os de marca (Netflix, Kitsu…)
 * ficam como estão.
 */
import { veFontes } from "../api";
const NOMES: Record<string, string> = {
  popular: "Populares",
  "most popular": "Mais populares",
  new: "Novidades",
  "new releases": "Lançamentos",
  "latest releases": "Lançamentos",
  latest: "Mais recentes",
  featured: "Em destaque",
  trending: "Em alta",
  "trending now": "Em alta",
  top: "Mais vistos",
  "top rated": "Mais bem avaliados",
  "highest rated": "Mais bem avaliados",
  "top airing": "No ar agora",
  airing: "No ar agora",
  upcoming: "Em breve",
  "coming soon": "Em breve",
  year: "Por ano",
  language: "Por idioma",
  genre: "Por gênero",
  genres: "Por gênero",
  search: "Busca",
  "last videos": "Vídeos recentes",
  channels: "Canais",
  "all channels": "Todos os canais",
};

/** "Popular" → "Populares"; "Kitsu Trending" → "Em alta no Kitsu"; "X - movie" → "X". */
export function nomeCatalogo(nome: string): string {
  const limpo = nome.replace(/\s+-\s+(movie|series|tv|channel)s?$/i, "").replace(/\s+/g, " ").trim();
  const chave = limpo.toLowerCase();
  if (NOMES[chave]) return NOMES[chave];
  // "<Marca> <genérico>": "Kitsu Trending", "Kitsu Most Popular"…
  for (const [en, pt] of Object.entries(NOMES)) {
    if (chave.endsWith(" " + en) && limpo.length > en.length + 1) {
      const marca = limpo.slice(0, limpo.length - en.length - 1);
      return `${pt} no ${marca}`;
    }
  }
  return limpo;
}

/** Nomes das pílulas: repetidos ganham o nome do add-on ("Populares · TMDB"). */
export function nomesUnicos<T extends { name: string; addon: { name: string } }>(lista: T[]): Map<T, string> {
  const vezes = new Map<string, number>();
  for (const c of lista) {
    const n = nomeCatalogo(c.name);
    vezes.set(n, (vezes.get(n) ?? 0) + 1);
  }
  const out = new Map<T, string>();
  const fontes = veFontes();
  const usados = new Map<string, number>();
  for (const c of lista) {
    const n = nomeCatalogo(c.name);
    const k = (usados.get(n) ?? 0) + 1;
    usados.set(n, k);
    // O cliente não vê nomes de add-on: os repetidos ganham um número ("Populares 2").
    out.set(c, (vezes.get(n) ?? 0) > 1 ? (fontes ? `${n} · ${nomeCurto(c.addon.name)}` : k > 1 ? `${n} ${k}` : n) : n);
  }
  return out;
}

/** "The Movie Database Addon" → "TMDB"; "Anime Kitsu" → "Kitsu". */
export function nomeCurto(addon: string): string {
  if (/movie database|tmdb/i.test(addon)) return "TMDB";
  return addon.replace(/\b(addon|add-on|catalogs?|official)\b/gi, "").replace(/\s+/g, " ").trim() || addon;
}

/** O gênero dos add-ons (em inglês, como o Cinemeta lista) em português. */
const TRADUCAO: Record<string, string> = {
  Action: "Ação", Adventure: "Aventura", Animation: "Animação", Biography: "Biografia", Comedy: "Comédia", Crime: "Crime",
  Documentary: "Documentário", Drama: "Drama", Family: "Família", Fantasy: "Fantasia", "Game-Show": "Game show", History: "História",
  Horror: "Terror", Mystery: "Mistério", Music: "Música", Musical: "Musical", News: "Notícias", "Reality-TV": "Reality", Reality: "Reality",
  Romance: "Romance", "Sci-Fi": "Ficção científica", "Science Fiction": "Ficção científica", Sport: "Esporte", Sports: "Esporte",
  "Talk-Show": "Talk show", Thriller: "Suspense", War: "Guerra", Western: "Faroeste", Short: "Curta", "Film-Noir": "Noir", Kids: "Infantil",
  Children: "Infantil", Soap: "Novela", Politics: "Política", "War & Politics": "Guerra e política", "Action & Adventure": "Ação e aventura",
  "Sci-Fi & Fantasy": "Ficção e fantasia", Adult: "Adulto", Ecchi: "Ecchi", Mecha: "Mecha", Slice: "Cotidiano", "Slice of Life": "Cotidiano",
  Supernatural: "Sobrenatural", Psychological: "Psicológico", School: "Escolar", Shounen: "Shounen", Shoujo: "Shoujo", Seinen: "Seinen",
  Isekai: "Isekai", Magic: "Magia", Martial: "Artes marciais", "Martial Arts": "Artes marciais", Space: "Espaço", Vampire: "Vampiro",
  Harem: "Harém", Historical: "Histórico", Military: "Militar", Parody: "Paródia", Samurai: "Samurai", Super: "Superpoder",
  "Super Power": "Superpoder", Demons: "Demônios", Game: "Jogos", Cars: "Carros", Police: "Policial", Dementia: "Demência", Racing: "Corrida",
};
export const nomeDoGenero = (g: string) => TRADUCAO[g] ?? g;

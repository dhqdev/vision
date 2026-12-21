/**
 * Os gêneros do onboarding (os mesmos do Ovion). Cada perfil guarda os que
 * escolheu (perfis/gostos.ts) e o Início monta as fileiras "Porque você curte
 * ..." com eles, pelos catálogos dos add-ons que filtram por gênero.
 *
 * `addon`: como os add-ons chamam o gênero (Cinemeta, Kitsu…); `pt`: como a
 * ficha do TMDB em português chama (para achar o gênero do que foi assistido).
 */
export interface Genero {
  id: string;
  nome: string;
  addon: readonly string[];
  pt: readonly string[];
  cor: readonly [string, string];
}

export const GENEROS: readonly Genero[] = [
  { id: 'acao', nome: 'Ação', addon: ['Action'], pt: ['Ação', 'Action & Adventure'], cor: ['#ff6a3d', '#9b1c1c'] },
  { id: 'comedia', nome: 'Comédia', addon: ['Comedy'], pt: ['Comédia'], cor: ['#ffd23f', '#e0701a'] },
  { id: 'drama', nome: 'Drama', addon: ['Drama'], pt: ['Drama'], cor: ['#8e7dff', '#3a2a8c'] },
  { id: 'terror', nome: 'Terror', addon: ['Horror'], pt: ['Terror'], cor: ['#5a0f1a', '#0d0d12'] },
  { id: 'suspense', nome: 'Suspense', addon: ['Thriller', 'Mystery'], pt: ['Thriller', 'Suspense', 'Mistério'], cor: ['#3d5a80', '#121b2e'] },
  { id: 'ficcao', nome: 'Ficção científica', addon: ['Sci-Fi', 'Science Fiction'], pt: ['Ficção científica', 'Sci-Fi & Fantasy'], cor: ['#34e0d0', '#1d3d8f'] },
  { id: 'romance', nome: 'Romance', addon: ['Romance'], pt: ['Romance'], cor: ['#ff7eb3', '#a3264f'] },
  { id: 'animacao', nome: 'Animação', addon: ['Animation'], pt: ['Animação'], cor: ['#6ee7a8', '#1f7a6b'] },
  { id: 'crime', nome: 'Crime', addon: ['Crime'], pt: ['Crime'], cor: ['#c9a227', '#3b2f0b'] },
  { id: 'documentario', nome: 'Documentário', addon: ['Documentary'], pt: ['Documentário'], cor: ['#9fb4c7', '#2d3e50'] },
  { id: 'familia', nome: 'Família', addon: ['Family'], pt: ['Família'], cor: ['#ffb26b', '#c2410c'] },
  { id: 'fantasia', nome: 'Fantasia', addon: ['Fantasy'], pt: ['Fantasia', 'Sci-Fi & Fantasy'], cor: ['#c084fc', '#4c1d95'] },
  { id: 'aventura', nome: 'Aventura', addon: ['Adventure'], pt: ['Aventura', 'Action & Adventure'], cor: ['#4ade80', '#14532d'] },
  { id: 'guerra', nome: 'Guerra', addon: ['War'], pt: ['Guerra', 'War & Politics'], cor: ['#a3a380', '#3f3f2a'] },
  { id: 'reality', nome: 'Reality', addon: ['Reality-TV', 'Reality'], pt: ['Reality'], cor: ['#f472b6', '#7e22ce'] },
  { id: 'kids', nome: 'Infantil', addon: ['Kids', 'Children', 'Family'], pt: ['Kids', 'Infantil'], cor: ['#60a5fa', '#f59e0b'] },
];

export const generoPorId = (id: string) => GENEROS.find((g) => g.id === id);

const base = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** O gênero daqui que bate com um nome de gênero (do add-on ou da ficha em português). */
export function generoDoNome(nome: string): Genero | undefined {
  const n = base(nome);
  return GENEROS.find((g) => g.pt.some((x) => base(x) === n) || g.addon.some((x) => base(x) === n));
}

/** Como um catálogo chama este gênero (o nome que ele lista), se tiver. */
export function nomeNoCatalogo(g: Genero, generosDoCatalogo: readonly string[]): string | undefined {
  const lista = new Map(generosDoCatalogo.map((x) => [base(x), x]));
  for (const nome of [...g.addon, ...g.pt]) {
    const achou = lista.get(base(nome));
    if (achou) return achou;
  }
  return undefined;
}

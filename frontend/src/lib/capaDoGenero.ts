/**
 * O título que representa cada gênero, para o cartão dele mostrar um filme e não só uma cor.
 * São escolhidos a dedo: o primeiro "em alta" de um gênero quase nunca diz nada dele, e
 * aqui a ideia é bater o olho e saber (Terror é o balão de It; Romance, o Titanic). Cada
 * tipo tem os seus: em Séries aparece uma série; em Anime, um anime.
 *
 * As imagens são as do metahub, de onde já vêm as dos catálogos do Cinemeta, pelo número do
 * IMDb. Gênero sem título aqui, ou imagem fora do ar: o cartão fica na cor do gênero.
 */
import type { MetaPreview } from "../types";
import { nomeDoGenero } from "./nomes";

type Titulo = readonly [tipo: "movie" | "series", imdb: string, nome: string];
const f = (imdb: string, nome: string): Titulo => ["movie", imdb, nome];
const s = (imdb: string, nome: string): Titulo => ["series", imdb, nome];

/** Pelo nome do gênero em português, sem acento. */
const FILMES: Record<string, Titulo> = {
  acao: f("tt2911666", "John Wick: De Volta ao Jogo"),
  "acao e aventura": f("tt1392190", "Mad Max: Estrada da Fúria"),
  animacao: f("tt0114709", "Toy Story"),
  aventura: f("tt0325980", "Piratas do Caribe"),
  biografia: f("tt1727824", "Bohemian Rhapsody"),
  "cinema tv": f("tt0109830", "Forrest Gump"),
  comedia: f("tt1119646", "Se Beber, Não Case!"),
  crime: f("tt0068646", "O Poderoso Chefão"),
  curta: f("tt0000417", "Viagem à Lua"),
  documentario: f("tt0428803", "A Marcha dos Pinguins"),
  drama: f("tt0120689", "À Espera de um Milagre"),
  esporte: f("tt0075148", "Rocky"),
  familia: f("tt0099785", "Esqueceram de Mim"),
  fantasia: f("tt0241527", "Harry Potter e a Pedra Filosofal"),
  faroeste: f("tt0064116", "Era uma Vez no Oeste"),
  "ficcao cientifica": f("tt0816692", "Interestelar"),
  "ficcao e fantasia": f("tt0499549", "Avatar"),
  guerra: f("tt8579674", "1917"),
  historia: f("tt0172495", "Gladiador"),
  infantil: f("tt0266543", "Procurando Nemo"),
  misterio: f("tt8946378", "Entre Facas e Segredos"),
  musica: f("tt1485796", "O Rei do Show"),
  musical: f("tt3783958", "La La Land"),
  noir: f("tt0033870", "O Falcão Maltês"),
  reality: s("tt0239195", "Survivor"),
  romance: f("tt0120338", "Titanic"),
  suspense: f("tt1130884", "Ilha do Medo"),
  terror: f("tt1396484", "It: A Coisa"),
};

const SERIES: Record<string, Titulo> = {
  acao: s("tt9288030", "Reacher"),
  "acao e aventura": s("tt11737520", "One Piece"),
  animacao: s("tt0096697", "Os Simpsons"),
  aventura: s("tt8111088", "O Mandaloriano"),
  biografia: s("tt4786824", "The Crown"),
  comedia: s("tt0108778", "Friends"),
  crime: s("tt2442560", "Peaky Blinders"),
  documentario: s("tt9253866", "Nosso Planeta"),
  drama: s("tt0903747", "Breaking Bad"),
  esporte: s("tt8289930", "Dirigir para Viver"),
  familia: s("tt13443470", "Wandinha"),
  fantasia: s("tt11198330", "A Casa do Dragão"),
  faroeste: s("tt4236770", "Yellowstone"),
  "ficcao cientifica": s("tt4574334", "Stranger Things"),
  "ficcao e fantasia": s("tt5180504", "The Witcher"),
  "game show": s("tt0159881", "Jeopardy!"),
  guerra: s("tt0185906", "Irmãos de Guerra"),
  "guerra e politica": s("tt0185906", "Irmãos de Guerra"),
  historia: s("tt2306299", "Vikings"),
  infantil: s("tt7678620", "Bluey"),
  misterio: s("tt5753856", "Dark"),
  musica: s("tt1327801", "Glee"),
  musical: s("tt1327801", "Glee"),
  noticias: s("tt3530232", "Last Week Tonight"),
  reality: s("tt0239195", "Survivor"),
  romance: s("tt8740790", "Bridgerton"),
  suspense: s("tt7335184", "Você"),
  "talk show": s("tt3444938", "The Tonight Show"),
  talk: s("tt3444938", "The Tonight Show"),
  terror: s("tt1520211", "The Walking Dead"),
};

const ANIMES: Record<string, Titulo> = {
  acao: s("tt2560140", "Ataque dos Titãs"),
  "artes marciais": s("tt0409591", "Naruto"),
  aventura: s("tt0388629", "One Piece"),
  carros: f("tt1483797", "Redline"),
  comedia: s("tt13706018", "Spy x Family"),
  corrida: f("tt1483797", "Redline"),
  cotidiano: f("tt0096283", "Meu Amigo Totoro"),
  demencia: f("tt0156887", "Perfect Blue"),
  demonios: s("tt9335498", "Demon Slayer"),
  drama: s("tt3895150", "Your Lie in April"),
  escolar: s("tt9522300", "Kaguya-sama"),
  espaco: s("tt0213338", "Cowboy Bebop"),
  esporte: s("tt15222080", "Blue Lock"),
  familia: f("tt0245429", "A Viagem de Chihiro"),
  fantasia: f("tt0119698", "Princesa Mononoke"),
  "ficcao cientifica": f("tt0094625", "Akira"),
  historico: s("tt10233448", "Vinland Saga"),
  infantil: s("tt0168366", "Pokémon"),
  isekai: s("tt9054364", "That Time I Got Reincarnated as a Slime"),
  jogos: s("tt2250192", "Sword Art Online"),
  magia: s("tt22248376", "Frieren"),
  mecha: s("tt0112159", "Neon Genesis Evangelion"),
  militar: s("tt1355642", "Fullmetal Alchemist: Brotherhood"),
  misterio: s("tt0877057", "Death Note"),
  musica: s("tt21030032", "Oshi no Ko"),
  parodia: s("tt0988818", "Gintama"),
  policial: s("tt2379308", "Psycho-Pass"),
  psicologico: s("tt1910272", "Steins;Gate"),
  romance: f("tt5311514", "Your Name"),
  samurai: s("tt0423731", "Samurai Champloo"),
  seinen: s("tt0318871", "Berserk"),
  shoujo: s("tt0103369", "Sailor Moon"),
  shounen: s("tt4644488", "Dragon Ball Super"),
  sobrenatural: s("tt12343534", "Jujutsu Kaisen"),
  superpoder: s("tt4508902", "One Punch Man"),
  suspense: s("tt0434706", "Monster"),
  terror: s("tt3741634", "Tokyo Ghoul"),
  vampiro: s("tt0495212", "Hellsing"),
};

const sem = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const imagem = (tamanho: "small" | "medium", imdb: string) => `https://images.metahub.space/background/${tamanho}/${imdb}/img`;

/** O título que representa um gênero (o nome pode vir em inglês, como os add-ons mandam). `secao`: movie, series ou anime. */
export function tituloDoGenero(nome: string, secao = "movie"): MetaPreview | null {
  const k = sem(nomeDoGenero(nome));
  const t = secao === "anime" ? ANIMES[k] : secao === "series" ? SERIES[k] ?? FILMES[k] : FILMES[k];
  return t ? { type: t[0], id: t[1], name: t[2], background: imagem("medium", t[1]) } : null;
}

/** A imagem larga dele em tamanho de cartão (480 × 270). */
export function capaDoGenero(nome: string, secao?: string): string | undefined {
  const t = tituloDoGenero(nome, secao);
  return t ? imagem("small", t.id) : undefined;
}

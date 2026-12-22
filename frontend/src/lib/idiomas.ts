/**
 * Idiomas de áudio e de legenda como a pessoa lê: o nome em português e a
 * bandeira que acompanha. Os códigos vêm de três lugares: o servidor ("pt-BR",
 * "original", "es"…), as faixas do arquivo (ISO 639-2 do ffprobe: "por",
 * "eng", "spa"…) e as legendas dos add-ons ("pob", "pt-br"…).
 */

/** Códigos de três letras (e variações) para o código curto. */
const CURTOS: Record<string, string> = {
  pob: "pt-BR", "pt-br": "pt-BR", ptbr: "pt-BR", "pt_br": "pt-BR", bra: "pt-BR",
  por: "pt", pt: "pt", "pt-pt": "pt-PT",
  eng: "en", en: "en", "en-us": "en", "en-gb": "en",
  spa: "es", es: "es", "es-419": "es-419", spl: "es-419", "es-mx": "es-419", lat: "es-419",
  fre: "fr", fra: "fr", fr: "fr", ger: "de", deu: "de", de: "de", ita: "it", it: "it",
  jpn: "ja", ja: "ja", kor: "ko", ko: "ko", chi: "zh", zho: "zh", zh: "zh", rus: "ru", ru: "ru",
  ara: "ar", ar: "ar", hin: "hi", hi: "hi", tur: "tr", tr: "tr", pol: "pl", pl: "pl",
  dut: "nl", nld: "nl", nl: "nl", swe: "sv", sv: "sv", dan: "da", da: "da", nor: "no", no: "no",
  fin: "fi", fi: "fi", gre: "el", ell: "el", el: "el", heb: "he", he: "he", tha: "th", th: "th",
  ukr: "uk", uk: "uk", cze: "cs", ces: "cs", cs: "cs", hun: "hu", hu: "hu", rum: "ro", ron: "ro", ro: "ro",
  ind: "id", id: "id", vie: "vi", vi: "vi", tam: "ta", ta: "ta", tel: "te", te: "te",
};

const NOMES: Record<string, string> = {
  "pt-BR": "Português (Brasil)", pt: "Português", "pt-PT": "Português (Portugal)", original: "Original", en: "Inglês", es: "Espanhol",
  "es-419": "Espanhol (América Latina)", fr: "Francês", de: "Alemão", it: "Italiano", ja: "Japonês",
  ko: "Coreano", zh: "Chinês", ru: "Russo", ar: "Árabe", hi: "Hindi", tr: "Turco", pl: "Polonês",
  nl: "Holandês", sv: "Sueco", da: "Dinamarquês", no: "Norueguês", fi: "Finlandês", el: "Grego",
  he: "Hebraico", th: "Tailandês", uk: "Ucraniano", cs: "Tcheco", hu: "Húngaro", ro: "Romeno",
  id: "Indonésio", vi: "Vietnamita", ta: "Tâmil", te: "Telugo", und: "Desconhecido",
};

/** O código curto de um idioma ("por" → "pt", "pob" → "pt-BR"); vazio se não houver. */
export function codigoIdioma(l?: string | null): string {
  if (!l) return "";
  const k = l.trim().toLowerCase();
  if (k === "original") return "original";
  if (k === "pt-br") return "pt-BR";
  return CURTOS[k] ?? CURTOS[k.split(/[-_]/)[0]] ?? k;
}

/** O nome do idioma em português ("eng" → "Inglês"). */
export function nomeIdioma(l?: string | null): string {
  const c = codigoIdioma(l);
  return NOMES[c] ?? nomePeloNavegador(c) ?? (l || "Áudio");
}

let nomesDoNavegador: Intl.DisplayNames | null | undefined;
/** Os idiomas que a lista não tem (tailandês, persa…), pelo nome que o navegador sabe. */
function nomePeloNavegador(c: string): string | undefined {
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(c)) return undefined;
  if (nomesDoNavegador === undefined) {
    try { nomesDoNavegador = new Intl.DisplayNames(["pt-BR"], { type: "language" }); } catch { nomesDoNavegador = null; }
  }
  try {
    const n = nomesDoNavegador?.of(c);
    return n && n !== c ? n.charAt(0).toUpperCase() + n.slice(1) : undefined;
  } catch {
    return undefined;
  }
}

/** É português (do Brasil ou de Portugal)? */
export const ehPortugues = (l: string) => /^(pob|por|pt|pt[-_]?br|portugu)/i.test(l);

/** Os idiomas que a pessoa pode escolher como áudio preferido (ajustes). */
export const IDIOMAS_DE_AUDIO: [string, string, string][] = [
  ["pt-BR", "Dublado", "Áudio em português"],
  ["original", "Legendado", "Áudio original com legenda em português"],
  ["en", "Inglês", "Áudio em inglês, quando houver"],
  ["es", "Espanhol", "Áudio em espanhol, quando houver"],
  ["fr", "Francês", "Áudio em francês, quando houver"],
  ["it", "Italiano", "Áudio em italiano, quando houver"],
  ["de", "Alemão", "Áudio em alemão, quando houver"],
  ["ja", "Japonês", "Áudio em japonês, quando houver"],
  ["ko", "Coreano", "Áudio em coreano, quando houver"],
  ["hi", "Hindi", "Áudio em hindi, quando houver"],
];

/** O valor guardado nos ajustes ("pt-BR", "original", "es"…) a partir do que veio do servidor. */
export function idiomaPreferido(v?: string | null): string {
  if (!v || /^(pt|dublado)/i.test(v)) return "pt-BR";
  if (/^(original|legendado)$/i.test(v)) return "original";
  const c = codigoIdioma(v);
  return IDIOMAS_DE_AUDIO.some(([k]) => k === c) ? c : "original";
}

/** Como uma versão aparece na escolha de idioma: "Português · Dublado", "Original · Legendado". */
export function rotuloDoIdioma(l: string): { titulo: string; detalhe: string } {
  if (l === "pt-BR") return { titulo: "Português", detalhe: "Dublado" };
  if (l === "pt") return { titulo: "Português", detalhe: "Áudio em português" };
  if (l === "original") return { titulo: "Original", detalhe: "Legendado em português" };
  return { titulo: nomeIdioma(l), detalhe: "Áudio" };
}

const SEM_IDIOMA = new Set(["", "und", "mul", "zxx", "mis"]);
const base = (c: string) => c.split("-")[0].toLowerCase();

/**
 * Uma faixa de áudio do arquivo é do idioma pedido ("pt-BR", "original", "es"…)?
 * null quando a faixa não diz o idioma: aí não dá para saber. "original" é a
 * língua do título quando se sabe (TMDB); senão, qualquer uma que não seja português.
 */
export function faixaEhDoIdioma(lingua: string | undefined, idioma: string, original?: string): boolean | null {
  const c = codigoIdioma(lingua);
  if (SEM_IDIOMA.has(c)) return null;
  if (idioma === "pt-BR" || idioma === "pt") return ehPortugues(c);
  if (idioma === "original") return original ? base(c) === base(original) : !ehPortugues(c);
  return base(c) === base(idioma);
}

/** O idioma de uma faixa do arquivo como a pessoa escolhe ("pt-BR", "original", "es"…); "" se ela não diz. */
export function idiomaDaFaixa(lingua: string | undefined, original?: string): string {
  const c = codigoIdioma(lingua);
  if (SEM_IDIOMA.has(c)) return "";
  if (ehPortugues(c)) return "pt-BR";
  if (original && base(c) === base(original)) return "original";
  return base(c);
}

/** Pelo nome da faixa, quando ela não traz a etiqueta de idioma. */
const PELO_NOME: [RegExp, string][] = [
  [/portugu|dublad|dublagem|\bpt[-_ ]?br\b|brasil/i, "por"],
  [/\b(english|ingl[eê]s|eng)\b/i, "eng"],
  [/espa[ñn]ol|spanish|castellano|latino|\bspa\b/i, "spa"],
  [/fran[cç]ais|french|franc[eê]s|\bvf[fqi]?\b/i, "fre"],
  [/italian|\bita\b/i, "ita"],
  [/deutsch|german|alem[aã]o/i, "ger"],
  [/japanese|japon[eê]s|\bjpn\b/i, "jpn"],
  [/korean|coreano/i, "kor"],
  [/russian|russo|русск/i, "rus"],
  [/hindi/i, "hin"],
];

/**
 * O idioma de uma faixa do arquivo: a etiqueta (ffprobe) e, quando ela falta ou
 * diz "und", o nome da faixa ("Português", "English 5.1", "Dublagem BR").
 */
export function linguaDaFaixa(lingua?: string | null, titulo?: string | null): string {
  const c = codigoIdioma(lingua);
  if (!SEM_IDIOMA.has(c)) return lingua ?? "";
  for (const [re, l] of PELO_NOME) if (titulo && re.test(titulo)) return l;
  return lingua ?? "";
}

/** Faixa de comentários do diretor (não é a do filme). */
export const ehComentario = (titulo?: string | null) => !!titulo && /coment[aá]rio|commentary|comentarios/i.test(titulo);

/** Canais de áudio como aparecem na tela (2 → "2.0", 6 → "5.1"). */
export function canais(n?: number): string {
  if (!n) return "";
  if (n === 1) return "Mono";
  if (n === 2) return "2.0";
  if (n === 6) return "5.1";
  if (n === 8) return "7.1";
  return `${n} canais`;
}

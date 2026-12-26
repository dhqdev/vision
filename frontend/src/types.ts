// Types mirroring the Vision API responses.

export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
  superAdmin?: boolean;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface TokenPair {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
  user: User;
}

export interface ExtraProp {
  name: string;
  isRequired?: boolean;
  options?: string[];
  optionsLimit?: number;
}

export interface Catalog {
  type: string;
  id: string;
  name?: string;
  extra?: ExtraProp[];
}

export interface Manifest {
  id: string;
  version: string;
  name: string;
  description?: string;
  logo?: string;
  background?: string;
  types: string[];
  catalogs: Catalog[];
  resources: (string | { name: string; types?: string[]; idPrefixes?: string[] })[];
  idPrefixes?: string[];
  behaviorHints?: { adult?: boolean; p2p?: boolean; configurable?: boolean; configurationRequired?: boolean };
}

export interface InstalledAddon {
  key: string;
  transportUrl: string;
  manifest: Manifest;
  registryId?: string;
  official: boolean;
  protected: boolean;
  enabled: boolean;
  position: number;
  configureUrl?: string;
  system?: boolean;
  installedAt: string;
  updatedAt: string;
}

export interface RegistryItem {
  id: string;
  name: string;
  description: string;
  transportUrl: string;
  homepage?: string;
  categories: string[];
  types: string[];
  resources: string[];
  languages?: string[];
  popularity: number;
  official: boolean;
  protected: boolean;
  default: boolean;
  p2p: boolean;
  configurable: boolean;
  configurationRequired: boolean;
  selfHosted: boolean;
  notes?: string;
  source: string;
  sourceUrl?: string;
  installed: boolean;
  system?: boolean;
  online?: boolean;
  installCount: number;
  key?: string;
  logo?: string;
}

export interface AddonRef {
  key: string;
  id: string;
  name: string;
  logo?: string;
}

export interface MetaPreview {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape?: string;
  background?: string;
  logo?: string;
  description?: string;
  releaseInfo?: string;
  imdbRating?: string;
  genres?: string[];
  runtime?: string;
}

export interface Video {
  id: string;
  title?: string;
  name?: string;
  released?: string;
  thumbnail?: string;
  season?: number;
  episode?: number;
  overview?: string;
}

export interface Meta extends MetaPreview {
  director?: string[];
  cast?: string[];
  videos?: Video[];
  trailers?: { source: string; type?: string }[];
  links?: { name: string; category: string; url: string }[];
  behaviorHints?: { defaultVideoId?: string };
}

export interface CatalogRow {
  addon: AddonRef;
  type: string;
  id: string;
  name: string;
  items: MetaPreview[];
  hasMore: boolean;
  /** O skip da próxima página: cada add-on tem o seu tamanho de página. */
  nextSkip?: number;
  error?: string;
  durationMs: number;
  section?: string;
  /** O add-on ainda não respondeu: a linha continua carregando no servidor (peça de novo). */
  pending?: boolean;
}

/** Uma seção do app (Filmes, Séries, Anime, TV ao vivo, Mais). */
export interface SectionInfo {
  id: string;
  name: string;
  live: boolean;
  catalogs: number;
  addons: number;
}

/** Ficha do TMDB em português (o servidor guarda a chave). */
export interface TmdbPerson { id: number; name: string; role?: string; photo?: string }
export interface TmdbDetails {
  tmdbId: number;
  imdbId?: string;
  type: string;
  title: string;
  originalTitle?: string;
  overview?: string;
  tagline?: string;
  runtime?: number;
  certification?: string;
  rating?: number;
  votes?: number;
  year?: string;
  released?: string;
  genres?: string[];
  signature?: string[];
  writers?: string[];
  studio?: string;
  cast?: TmdbPerson[];
  poster?: string;
  /** Pôster sem texto (para pôr o logo por cima). */
  posterClean?: string;
  backdrop?: string;
  /** Outras imagens dele, sem texto. */
  scenes?: string[];
  logo?: string;
  trailer?: string;
  seasons?: number;
  providers?: { name: string; logo?: string; kind?: string }[];
  providersLink?: string;
  /** Idioma original (ISO 639-1). */
  originalLanguage?: string;
  spokenLanguages?: string[];
  /** Em dólares. */
  budget?: number;
  revenue?: number;
  status?: string;
  collection?: { id: number; name: string; poster?: string; backdrop?: string };
  /** Estúdios (numa série, o canal primeiro), com logo quando há. */
  companies?: { name: string; logo?: string; country?: string }[];
  episodes?: number;
  lastAirDate?: string;
}

/** Um comentário embaixo de um título. */
export interface Comentario {
  id: number;
  author: string;
  avatar: string;
  text: string;
  spoiler: boolean;
  createdAt: number;
  mine: boolean;
  canDelete: boolean;
}
export interface ComentariosResponse { comments: Comentario[]; hasMore: boolean; total: number; disabled?: boolean }
export interface TmdbEpisode { season: number; episode: number; name?: string; overview?: string; still?: string; released?: string; runtime?: number; rating?: number }

export interface CatalogInfo {
  addon: AddonRef;
  type: string;
  id: string;
  name: string;
  extra: ExtraProp[];
  genres?: string[];
  supportsSearch: boolean;
  supportsSkip: boolean;
  supportsGenre: boolean;
  boardEligible: boolean;
  section?: string;
}

export interface Stream {
  url?: string;
  ytId?: string;
  infoHash?: string;
  fileIdx?: number;
  externalUrl?: string;
  name?: string;
  title?: string;
  description?: string;
  behaviorHints?: { notWebReady?: boolean; bingeGroup?: string; filename?: string; videoSize?: number; videoHash?: string };
}

export interface Playback {
  kind: "http" | "hls" | "torrent" | "youtube" | "external" | "unsupported";
  url?: string;
  directUrl?: string;
  proxyUrl?: string;
  transcodeUrl?: string;
  probeUrl?: string;
  /** Inicia uma sessão HLS no servidor (Safari/iPhone não tocam o MP4 progressivo do ffmpeg). */
  hlsUrl?: string;
  externalUrl?: string;
  embedUrl?: string;
  infoHash?: string;
  fileIdx?: number;
  trackers?: string[];
  webReady: boolean;
  reason?: string;
}

export interface StreamInfo {
  quality?: string;
  resolution?: number;
  hdr?: string[];
  codec?: string;
  audio?: string[];
  size?: number;
  seeders?: number;
  cached?: boolean;
  debrid?: string;
  languages?: string[];
  /** "Dual áudio": duas faixas (no Brasil, português e o original). */
  dual?: boolean;
  provider?: string;
  filename?: string;
}

export interface SubtitleItem {
  id?: string;
  url: string;
  vttUrl: string;
  lang: string;
  label?: string;
  addon?: AddonRef;
}

export interface StreamItem {
  addon: AddonRef;
  stream: Stream;
  playback: Playback;
  info: StreamInfo;
  p2p: boolean;
  playable?: boolean;
  score?: number;
  subtitles?: SubtitleItem[];
  /** O mesmo canal achado em outro add-on (troca automática da TV ao vivo). */
  fallback?: { type: string; id: string; name: string; score: number };
  /** Filmes e séries: "dublado" (áudio em português) ou "legendado" (áudio original + legenda em português). */
  audio?: Audio;
  /** Cliente: a fonte original, cifrada pelo servidor (o player devolve para o arquivo do Telegram). */
  ref?: string;
  /** O que o espectador vê desta fonte: "Full HD · Dublado · 2,1 GB". */
  label?: string;
  /** Idioma do áudio: "pt-BR" (dublado), "original" (legendado) ou outro ("es", "en"…). */
  lang?: string;
  /** Todos os idiomas de áudio que a fonte cita (uma multiáudio tem vários). */
  langs?: string[];
}

export type Audio = "dublado" | "legendado";

export interface StreamsResponse {
  type: string;
  id: string;
  sort: string;
  hideP2P: boolean;
  addons: {
    addon: AddonRef;
    count: number;
    error?: string;
    durationMs: number;
    system?: boolean;
    score?: number;
    rank?: number;
    best?: boolean;
    skipped?: boolean;
    pending?: boolean;
  }[];
  total: number;
  count: number;
  /** Quantas vieram em streams (com ?limit=, menos que count). */
  shown?: number;
  streams: StreamItem[];
  /** The automatic choice: best-scored stream that plays in the browser. */
  recommended?: StreamItem | null;
  recommendedIndex?: number;
  /** Indexes (in streams) of the next best playable streams, for automatic fallback. */
  alternatives?: number[];
  routing?: { kind: string; best?: { key: string; name: string; logo?: string } | null };
  noAddon: boolean;
  /** Índice da melhor fonte de cada versão (-1 = não tem) e a versão preferida. */
  audio?: { dublado: number; legendado: number; preferred?: Audio | "" };
  /** A melhor fonte de cada idioma de áudio (português, original, depois os outros). */
  languages?: { list: { lang: string; index: number; count: number }[]; preferred?: string };
  /** Só o super admin vê de onde vêm os vídeos (add-ons, P2P, contagens). */
  sources?: boolean;
}

export interface LibraryState {
  lastWatched?: string;
  timeWatched: number;
  timeOffset: number;
  overallTimeWatched: number;
  timesWatched: number;
  flaggedWatched: number;
  duration: number;
  videoId?: string;
  watchedVideos: string[];
}

export interface LibraryItem {
  id: string;
  type: string;
  name: string;
  poster?: string;
  posterShape: string;
  removed: boolean;
  temp: boolean;
  ctime: string;
  mtime: string;
  state: LibraryState;
}

export interface Settings {
  interfaceLanguage: string;
  subtitleLanguages: string[];
  audioLanguage: string;
  preferredQuality: string;
  streamSort: "auto" | "addon" | "quality" | "seeders" | "size";
  hideP2P: boolean;
  autoplayNextEpisode: boolean;
  preferTranscode: boolean;
  subtitleSize: number;
  subtitleOffsetMs: number;
  showAdult: boolean;
  /** Quantos minutos antes sai o aviso de um jogo ou programa. */
  tvReminderMinutes: number;
}

export interface ServerInfo {
  name: string;
  version: { version: string; commit: string; buildDate: string; goVersion: string; os: string; arch: string };
  registrationOpen: boolean;
  setupRequired: boolean;
  defaultAddons: string[];
  features: { torrent: boolean; torrentPort: number; transcode: boolean; transcodeVideo: boolean; ffmpeg: string };
}

export interface RegistryCategory {
  id: string;
  label: string;
  count: number;
}

// Super admin ---------------------------------------------------------------

export type HealthState = "online" | "degraded" | "offline" | "unknown";

export interface AddonHealth {
  state: HealthState;
  checkedAt?: string;
  status: number;
  latencyMs: number;
  error?: string;
  streamTested: boolean;
  streamStatus: number;
  streamCount: number;
  streamLatencyMs: number;
  lastOkAt?: string;
  checksTotal: number;
  checksOk: number;
  uptime: number;
}

export interface SystemAddon {
  key: string;
  transportUrl: string;
  configureUrl?: string;
  registryId?: string;
  note: string;
  name: string;
  version?: string;
  description?: string;
  logo?: string;
  types: string[];
  resources: string[];
  protected: boolean;
  enabled: boolean;
  position: number;
  /** Seção do app fixada pelo super admin ("" = automática). */
  section?: string;
  addedAt: string;
  updatedAt: string;
  health: AddonHealth;
}

export interface SystemSummary {
  total: number;
  enabled: number;
  online: number;
  degraded: number;
  offline: number;
  unknown: number;
  lastCheckAt?: string;
  checkIntervalSecs: number;
}

export interface PublicSystemAddon {
  key: string;
  name: string;
  version?: string;
  description?: string;
  logo?: string;
  types: string[];
  resources: string[];
  online: boolean;
}

export interface RegistryHealth {
  id: string;
  name: string;
  transportUrl?: string;
  homepage?: string;
  categories: string[];
  source: string;
  status: number;
  latencyMs: number;
  error?: string;
  version?: string;
  types: string[];
  resources: string[];
  online: boolean;
  inSystem: boolean;
  configurable: boolean;
  configurationRequired: boolean;
  selfHosted: boolean;
  /** O teste real do stremio-addons.net (manifesto, itens do catálogo, streams tocáveis). */
  site?: {
    health: "up" | "down" | "unknown";
    uptimeDay?: number;
    uptimeWeek?: number;
    uptimeMonth?: number;
    responseTimeMs?: number;
    checkedAt?: string;
    checks?: { condition: string; ok: boolean }[];
    page?: string;
  };
  stars?: number;
}

export interface RegistryCheck {
  running: boolean;
  startedAt?: string;
  checkedAt?: string;
  done?: number;
  total: number;
  online?: number;
  byCategory?: Record<string, [number, number]>;
  items: RegistryHealth[];
}

// Automatic routing ---------------------------------------------------------

export interface RoutingEntry {
  addon: { key: string; name: string; logo?: string };
  kind: string;
  samples: number;
  ok: number;
  fails: number;
  latencyMs: number;
  reliability: number;
  results: number;
  quality: number;
  playback: number;
  playbackSamples: number;
  consecutiveFails: number;
  openUntil: string;
  lastAt: string;
  lastOkAt: string;
  lastSource: string;
  score: number;
  speedScore: number;
  circuitOpen: boolean;
  leader: boolean;
}

export interface RoutingChange {
  at: string;
  kind: string;
  from?: { key: string; name: string };
  to: { key: string; name: string };
  fromScore: number;
  toScore: number;
  reason: string;
}

export interface RoutingView {
  kinds: { kind: string; label: string; best: RoutingEntry | null; ranking: RoutingEntry[] }[];
  changes: RoutingChange[];
  settings: { softTimeoutMs: number; hysteresis: number; failThreshold: number; checkIntervalSecs: number };
}

/** Um programa do guia de programação da TV. */
export interface TvProgram {
  title: string;
  start: string;
  end: string;
  category?: string;
  description?: string;
}

/** Um canal da TV ao vivo, já na categoria certa, com o que passa agora e a seguir. */
export interface TvChannel extends MetaPreview {
  category: string;
  brazil?: boolean;
  now?: TvProgram;
  next?: TvProgram;
}

export interface TvCategory {
  id: string;
  name: string;
  count: number;
  channels: TvChannel[];
}

/** Um país com canais (código ISO em minúsculas). */
export interface TvCountry { code: string; name: string; count: number }

export interface TvChannelsResponse {
  categories: TvCategory[];
  /** Vazio com a lista por país desligada; não vem nos pedidos de uma categoria só. */
  countries?: TvCountry[];
  total: number;
  pending: number;
  guide?: { channels: number; updatedAt: string } | null;
  now: string;
}

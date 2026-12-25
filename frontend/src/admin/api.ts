/** Chamadas do painel do super admin (/api/superadmin/*) e os tipos das respostas. */
import { del, enc, get, patch, post, put } from "../api";
import type { Assinatura, Pagamento, Plano } from "../assinatura/estado";
import type { TokenPair, User } from "../types";

export type { Assinatura, Pagamento, Plano };

/** A cobrança pelo Mercado Pago (o Access Token nunca volta inteiro para o navegador). */
export interface Cobranca {
  enabled: boolean;
  tokenStart: string;
  tokenEnd: string;
  test: boolean;
  secretSaved: boolean;
  account: string;
  checkedAt?: number;
  error: string;
  trialDays: number;
  webhookUrl: string;
}

/* ───────────── verificação em duas etapas ───────────── */

const CHAVE_2FA = "vision.2fa";

export function guardarPasse2fa(token?: string | null) {
  try {
    if (token) localStorage.setItem(CHAVE_2FA, token);
    else localStorage.removeItem(CHAVE_2FA);
  } catch {
    /* modo privado */
  }
}

export interface AparelhoLembrado {
  id: number;
  name: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface Estado2fa {
  required: boolean;
  active: boolean;
  verified: boolean;
  passHours: number;
  rememberDays: number;
  recoveryLeft: number;
  devices: AparelhoLembrado[];
  token?: string;
  tokenExpires?: string;
  recoveryCodes?: string[];
}

/** Guarda o passe que vier na resposta. */
function comPasse(e: Estado2fa): Estado2fa {
  if (e.token) guardarPasse2fa(e.token);
  return e;
}

/* ───────────── tipos ───────────── */

export interface Reproducao {
  id: string;
  userId: string;
  email: string;
  userName: string;
  profileId?: string;
  type: string;
  itemId: string;
  videoId?: string;
  name: string;
  poster?: string;
  source?: string;
  device?: string;
  ip?: string;
  position: number;
  duration: number;
  seconds: number;
  startedAt: string;
  lastSeenAt: string;
}

export interface TituloTop {
  type: string;
  itemId: string;
  name: string;
  poster?: string;
  seconds: number;
  viewers: number;
}

export interface Resumo {
  users: { total: number; admins: number; disabled: number; new7d: number; active30d: number; watchedToday: number };
  watchingNow: { sessions: number; users: number; list: Reproducao[] };
  sessions15m: number;
  logins24h: number;
  failedLogins24h: number;
  /** Erros nas últimas 24 h, por tipo (servidor, app, reproducao). */
  errors24h: Record<string, number> | null;
  watchedWeek: number;
  watchedPrevWeek: number;
  topTitles: TituloTop[];
  unreadMessages: number;
  addons: { total: number; ok: number; down: number };
  telegram: { configured: boolean; enabled: boolean; done: number; pending: number; failed: number; bytes: number } | null;
  version: Versao;
  uptimeSeconds: number;
}

export interface Versao {
  version: string;
  commit: string;
  buildDate?: string;
  arch?: string;
}

export interface DiaGrafico {
  day: string;
  signups: number;
  logins: number;
  failed: number;
  seconds: number;
  viewers: number;
  errors: number;
}

export interface Contagem {
  name: string;
  value: number;
}

export interface Graficos {
  days: number;
  series: DiaGrafico[];
  previous: DiaGrafico;
  /** Segundos assistidos por hora do dia (UTC, 0 a 23). */
  hours: number[];
  devices: Contagem[];
  sources: Contagem[];
  topTitles: TituloTop[];
}

export interface Monitoramento {
  version: Versao;
  uptimeSeconds: number;
  database: { ok: boolean; latencyMs: number; rows: Record<string, number>; sizeBytes: number };
  runtime: { go: string; os: string; arch: string; cpus: number; goroutines: number; heapBytes: number; sysBytes: number; gcRuns: number };
  load: number[] | null;
  memory: { total?: number; available?: number; swapTotal?: number; swapFree?: number } | null;
  disk: { total: number; free: number; used: number } | null;
  cache: { entries: number; max: number; hits: number; misses: number };
  torrents: {
    enabled: boolean;
    active?: number;
    downloadSpeed?: number;
    uploaded?: number;
    peers?: number;
    list?: { infoHash: string; name: string; progress: number; downloadSpeed: number; peers: number; length: number }[];
    /** O pedaço dos filmes que está na memória agora (nada vai para o disco). */
    memory?: { used: number; limit: number };
  };
  transcoder: { enabled: boolean; version?: string; hlsSessions?: number };
  watching: Reproducao[];
  sessions15m: number;
  failedLogins1h: number;
}

export interface UsuarioPainel extends User {
  sessions: number;
  seconds30d: number;
  watching: boolean;
  profiles: number;
}

export interface Sessao {
  id: string;
  userId: string;
  email: string;
  name: string;
  userAgent: string;
  ip: string;
  byAdmin: boolean;
  startedAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

export interface Acesso {
  id: number;
  userId?: string;
  email: string;
  name?: string;
  ok: boolean;
  reason?: string;
  ip: string;
  userAgent: string;
  createdAt: string;
}

export interface PerfilDoUsuario {
  id: string;
  name: string;
  avatar: string;
  kids: boolean;
  maxAge: number;
  position: number;
  createdAt: string;
}

export interface DetalheUsuario {
  user: User;
  profiles: PerfilDoUsuario[];
  sessions: Sessao[];
  logins: Acesso[];
  playback: Reproducao[];
  usage: { seconds30d: number; secondsTotal: number; titles: number; lastWatched?: string };
  perDay: { day: string; seconds: number }[];
  library: { items: number; inProgress: number; watched: number };
  failedLogins: number;
  watching: boolean;
  twoFA: boolean;
}

export interface ErroApp {
  id: number;
  kind: "servidor" | "app" | "reproducao" | string;
  userId?: string;
  email?: string;
  message: string;
  detail?: string;
  path?: string;
  platform?: string;
  userAgent?: string;
  ip?: string;
  createdAt: string;
}

export interface Atualizacao {
  current: Versao;
  /** Última versão publicada nos pacotes do GitHub (ghcr.io), com o texto da release. */
  latest: { version: string; tag: string; image: string; name?: string; body?: string; url?: string; publishedAt?: string } | null;
  error: string;
  available: boolean;
  dev?: boolean;
  checkedAt?: string;
  image?: string;
  /** Como aplicar: serviço vision-updater da stack, webhook ou nenhum. */
  mode?: "atualizador" | "webhook" | "";
  canUpdate: boolean;
  auto?: boolean;
  updater?: {
    alive: boolean; pending: boolean; last: { phase: string; at: string; message: string } | null;
    /** Versão do script do vision-updater; `outdated`: ele é antigo (atualiza, mas não limpa o Docker). */
    version?: number; outdated?: boolean;
  };
  repo: string;
  /** Versões mais novas que a rodando (da mais nova para a mais velha), com o que mudou em cada uma. */
  releases?: VersaoPublicada[];
  /** A release da versão rodando. */
  installed?: VersaoPublicada | null;
  /** O serviço vision-updater atual, para colar na stack. */
  updaterService?: string;
}

export interface VersaoPublicada {
  version: string;
  name?: string;
  url?: string;
  publishedAt?: string;
  sections: { title: string; items: { text: string; commit?: string }[] }[];
}

export interface AjustesTelegram {
  enabled: boolean;
  limitMbps: number;
  watchLimitMbps: number;
  auto: boolean;
  bot: boolean;
  /** Converte para H.264 o vídeo que não é H.264/HEVC (pesa na CPU por horas). */
  convert: boolean;
}

export interface ArquivoTelegram {
  id: number;
  contentId: string;
  type: string;
  itemId: string;
  videoId: string;
  title: string;
  category: string;
  season?: number;
  episode?: number;
  poster?: string;
  status: "pendente" | "enviando" | "concluido" | "falhou";
  error?: string;
  sizeBytes: number;
  messageId?: number;
  /** Os idiomas do áudio que o vídeo leva, na ordem ("pt", "en"…, ou "original"). */
  audio?: string[];
  /** Partes no canal; com duration, cada uma é um vídeo que toca sozinho. */
  parts?: { messageId: number; size: number; duration?: number }[];
  width?: number;
  height?: number;
  duration?: number;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  phase?: string;
  sentBytes: number;
  /** Lugar na fila (só os que esperam): um vídeo vai por vez. */
  position?: number;
}

/** Conexão do Telegram como o painel vê: os segredos nunca voltam, só uma pista. */
export interface ConexaoTelegram {
  source: "painel" | "stack" | "";
  botTokenHint?: string;
  botName?: string;
  channelId?: string;
  channelTitle?: string;
  apiId?: number;
  apiHashSet: boolean;
  savedAt?: string;
}

export interface CredenciaisTelegram {
  botToken?: string;
  channelId?: string;
  apiId?: number;
  apiHash?: string;
  clear?: boolean;
}

export interface PainelTelegram {
  configured: boolean;
  missing: string[];
  credentials: ConexaoTelegram;
  settings: AjustesTelegram;
  watching: boolean;
  done: number;
  pending: number;
  sending: number;
  failed: number;
  bytesStored: number;
  bot?: string;
  inProgress: ArquivoTelegram[];
  archived: ArquivoTelegram[];
  failedList: ArquivoTelegram[];
}

export interface PedidoArquivo {
  type: string;
  id: string;
  videoId: string;
  title: string;
  category?: string;
  poster?: string;
  stream: unknown;
}

/* ───────────── chamadas ───────────── */

const q = (o: Record<string, string | number | boolean | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "" && v !== false) s.set(k, String(v));
  const t = s.toString();
  return t ? `?${t}` : "";
};

export const adminApi = {
  estado2fa: () => get<Estado2fa>("/api/superadmin/2fa"),
  iniciar2fa: () => post<{ secret: string; uri: string }>("/api/superadmin/2fa/setup"),
  ativar2fa: (code: string, remember: boolean) => post<Estado2fa>("/api/superadmin/2fa/enable", { code, remember }).then(comPasse),
  verificar2fa: (code: string, remember: boolean) => post<Estado2fa>("/api/superadmin/2fa/verify", { code, remember }).then(comPasse),
  novosCodigos2fa: () => post<{ recoveryCodes: string[] }>("/api/superadmin/2fa/recovery-codes"),
  desligar2fa: (code: string) =>
    post<Estado2fa>("/api/superadmin/2fa/disable", { code }).then((e) => {
      guardarPasse2fa(null);
      return e;
    }),
  esquecerAparelho2fa: (id: number) => del<Estado2fa>(`/api/superadmin/2fa/devices/${id}`),
  esquecerAparelhos2fa: () => del<Estado2fa>("/api/superadmin/2fa/devices"),

  resumo: () => get<Resumo>("/api/superadmin/overview"),
  graficos: (days: number) => get<Graficos>(`/api/superadmin/charts?days=${days}`),
  monitoramento: () => get<Monitoramento>("/api/superadmin/monitor"),

  usuarios: (busca: string, filtro: string) => get<{ users: UsuarioPainel[]; total: number }>(`/api/superadmin/users${q({ q: busca, filter: filtro })}`),
  usuario: (id: string) => get<DetalheUsuario>(`/api/superadmin/users/${enc(id)}`),
  criarUsuario: (u: { email: string; name: string; password: string; role: string }) => post<User>("/api/superadmin/users", u),
  editarUsuario: (id: string, corpo: Partial<{ name: string; email: string; role: string; disabled: boolean; password: string }>) =>
    patch<User>(`/api/superadmin/users/${enc(id)}`, corpo),
  apagarUsuario: (id: string) => del<void>(`/api/superadmin/users/${enc(id)}`),
  entrarComo: (id: string) => post<TokenPair>(`/api/superadmin/users/${enc(id)}/impersonate`),
  encerrarSessoes: (id: string) => post<void>(`/api/superadmin/users/${enc(id)}/sessions/revoke`),

  sessoes: () => get<{ sessions: Sessao[] }>("/api/superadmin/sessions"),
  encerrarSessao: (id: string) => del<void>(`/api/superadmin/sessions/${enc(id)}`),
  acessos: (falhas: boolean, busca = "") =>
    get<{ logins: Acesso[]; failuresByIP: Contagem[] }>(`/api/superadmin/logins${q({ failed: falhas, q: busca, limit: 300 })}`),
  reproducoes: (agora = false) => get<{ playback: Reproducao[] }>(`/api/superadmin/playback${q({ now: agora, limit: 200 })}`),
  erros: (tipo = "") => get<{ errors: ErroApp[]; last24h: Record<string, number> | null }>(`/api/superadmin/errors${q({ kind: tipo, limit: 300 })}`),
  limparErros: () => del<void>("/api/superadmin/errors"),
  apagarErro: (id: number) => del<void>(`/api/superadmin/errors/${id}`),

  atualizacao: (forcar = false) => get<Atualizacao>(`/api/superadmin/update${q({ refresh: forcar })}`),
  aplicarAtualizacao: () => post<{ ok: boolean }>("/api/superadmin/update"),
  atualizarSozinho: (auto: boolean) => patch<Atualizacao>("/api/superadmin/update", { auto }),

  planos: () => get<{ plans: Plano[] }>("/api/superadmin/plans").then((r) => r.plans),
  salvarPlano: (id: number | null, p: Partial<Plano>) => (id ? patch<Plano>(`/api/superadmin/plans/${id}`, p) : post<Plano>("/api/superadmin/plans", p)),
  apagarPlano: (id: number) => del<{ deactivated: boolean }>(`/api/superadmin/plans/${id}`),
  assinaturas: (userId = "") => get<{ subscriptions: Assinatura[] }>(`/api/superadmin/subscriptions${q({ userId })}`).then((r) => r.subscriptions),
  criarAssinatura: (corpo: Record<string, unknown>) => post<Assinatura>("/api/superadmin/subscriptions", corpo),
  editarAssinatura: (id: number, corpo: Record<string, unknown>) => patch<Assinatura>(`/api/superadmin/subscriptions/${id}`, corpo),
  renovarAssinatura: (id: number, days: number) => post<Assinatura>(`/api/superadmin/subscriptions/${id}/renew`, { days }),
  pagamentos: (userId = "") => get<{ payments: Pagamento[] }>(`/api/superadmin/payments${q({ userId })}`).then((r) => r.payments),
  cobranca: () => get<Cobranca>("/api/superadmin/billing"),
  salvarCobranca: (corpo: { token?: string; secret?: string; trialDays?: number }) => patch<Cobranca>("/api/superadmin/billing", corpo),
  testarCobranca: () => post<Cobranca>("/api/superadmin/billing/check"),
  pixDeTeste: () => post<{ id: string; code: string; expiresAt: number }>("/api/superadmin/billing/test-pix"),
  situacaoPixDeTeste: (id: string) => get<{ status: string }>(`/api/superadmin/billing/test-pix/${enc(id)}`),

  telegram: () => get<PainelTelegram>("/api/superadmin/telegram"),
  ajustarTelegram: (m: Partial<AjustesTelegram>) => patch<PainelTelegram>("/api/superadmin/telegram", m),
  conectarTelegram: (c: CredenciaisTelegram) => put<PainelTelegram>("/api/superadmin/telegram/credentials", c),
  testarTelegram: () => post<{ ok: boolean }>("/api/superadmin/telegram/check"),
  arquivarNoTelegram: (p: PedidoArquivo) => post<{ file: ArquivoTelegram; queued: boolean }>("/api/superadmin/telegram/files", p),
  repetirTelegram: (id: number) => post<ArquivoTelegram>(`/api/superadmin/telegram/files/${id}/retry`),
  apagarTelegram: (id: number) => del<void>(`/api/superadmin/telegram/files/${id}`),
};

/* ───────────── formatos ───────────── */

/** Soma das contagens por tipo. */
export const somar = (m?: Record<string, number> | null) => Object.values(m ?? {}).reduce((t, n) => t + n, 0);

const fmtData = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
const fmtDataHora = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const quando = (v?: string | number | null) => (v === undefined || v === null || v === "" ? null : new Date(v));

export function data(v?: string | number | null): string {
  const d = quando(v);
  return d && !isNaN(d.getTime()) && d.getFullYear() > 1971 ? fmtData.format(d) : "—";
}

export function dataHora(v?: string | number | null): string {
  const d = quando(v);
  return d && !isNaN(d.getTime()) && d.getFullYear() > 1971 ? fmtDataHora.format(d) : "—";
}

/** "agora", "há 5 min", "há 3 h", "há 2 dias". */
export function haQuanto(v?: string | number | null): string {
  const d = quando(v);
  if (!d || isNaN(d.getTime()) || d.getFullYear() < 1971) return "nunca";
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const dias = Math.round(s / 86400);
  return dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/** Segundos em "2 h 15 min" / "12 min" / "40 s". */
export function duracao(seg: number): string {
  const s = Math.max(0, Math.round(seg || 0));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d} d ${h % 24} h`;
  }
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

export function tamanho(bytes?: number | null): string {
  const b = Math.max(0, bytes || 0);
  if (b < 1024) return `${b} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${u[i]}`;
}

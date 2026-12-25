// Minimal client for the Vision API: token storage, automatic refresh and
// helpers for signed media URLs.
import { avisarAssinatura } from "./assinatura/evento";
import { semRede } from "./lib/rede";
import type { TokenPair, User } from "./types";

export const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

const STORAGE_KEY = "vision.session";
const CHAVE_VOLTAR = "vision.voltarAdmin";

interface Session {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export class ApiError extends Error {
  status: number;
  code: string;
  body: unknown;
  constructor(status: number, code: string, message: string, body: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

let session: Session | null = load();
const listeners = new Set<(u: User | null) => void>();

function load(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function save(s: Session | null) {
  session = s;
  if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  else {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(CHAVE_VOLTAR);
  }
  listeners.forEach((l) => l(s?.user ?? null));
}

/** Só o super admin vê de onde vem o conteúdo (add-ons, fontes); o cliente vê só o conteúdo. */
export const veFontes = () => !!currentUser()?.superAdmin;

export function currentUser(): User | null {
  return session?.user ?? null;
}

export function onAuthChange(fn: (u: User | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSession(p: TokenPair) {
  save({ accessToken: p.accessToken, refreshToken: p.refreshToken, user: p.user });
}

/* "Entrar como" do painel: a sessão do super admin fica guardada e volta quando ele sai da conta do usuário. */

export function entrarComoConta(p: TokenPair) {
  if (session && !localStorage.getItem(CHAVE_VOLTAR)) localStorage.setItem(CHAVE_VOLTAR, JSON.stringify(session));
  setSession(p);
}

/** Quem está na conta de outra pessoa pelo painel (o e-mail do super admin), ou null. */
export function contaDoAdmin(): string | null {
  try {
    const raw = localStorage.getItem(CHAVE_VOLTAR);
    return raw ? ((JSON.parse(raw) as Session).user?.email ?? null) : null;
  } catch {
    return null;
  }
}

/** Sai da conta do usuário e volta para a do super admin. */
export async function voltarParaAdmin(): Promise<boolean> {
  const raw = localStorage.getItem(CHAVE_VOLTAR);
  if (!raw) return false;
  localStorage.removeItem(CHAVE_VOLTAR);
  const rt = session?.refreshToken;
  try {
    save(JSON.parse(raw) as Session);
  } catch {
    save(null);
    return false;
  }
  if (rt) {
    await fetch(API_BASE + "/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    }).catch(() => undefined);
  }
  return true;
}

export function updateUser(u: User) {
  if (session) save({ ...session, user: u });
}

export function accessToken(): string | null {
  return session?.accessToken ?? null;
}

export async function logout() {
  // Na conta de alguém pelo painel: sair devolve a conta do super admin.
  if (localStorage.getItem(CHAVE_VOLTAR) && (await voltarParaAdmin())) return;
  const rt = session?.refreshToken;
  save(null);
  // O passe de 12 h sai junto; o aparelho lembrado (d.…) continua lembrado.
  try {
    if (lerPasse2fa()?.startsWith("p.")) localStorage.removeItem("vision.2fa");
  } catch {
    /* modo privado */
  }
  if (rt) {
    await fetch(API_BASE + "/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    }).catch(() => undefined);
  }
}

// Outra aba deste navegador renovou a sessão, entrou ou saiu: acompanha. Sem
// isso esta aba usaria a chave antiga, que o servidor trata como roubada e
// responde encerrando a conta em todos os aparelhos.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    const antes = session?.user;
    session = load();
    if (JSON.stringify(antes) !== JSON.stringify(session?.user)) listeners.forEach((l) => l(session?.user ?? null));
  });
}

/** A renovação deu certo, a sessão acabou de verdade ou o servidor não atendeu agora. */
type Renovacao = "renovada" | "encerrada" | "sem resposta";

// Only one refresh at a time: concurrent 401s wait for the same promise.
let refreshing: Promise<Renovacao> | null = null;

/** Uma aba de cada vez, onde o navegador sabe (nas TVs só existe uma). */
function umaAbaPorVez<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  return locks ? (locks.request("vision.renovar", fn) as Promise<T>) : fn();
}

async function renovar(usado: string): Promise<Renovacao> {
  // Outra aba chegou primeiro: usa a chave nova que ela guardou.
  const guardada = load();
  if (guardada?.accessToken && guardada.accessToken !== usado) {
    session = guardada;
    return "renovada";
  }
  if (!session?.refreshToken) return "encerrada";
  try {
    const { res, texto } = await fetchComPrazo(
      API_BASE + "/api/auth/refresh",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: session.refreshToken }) },
      45_000,
    );
    if (res.ok) {
      setSession(JSON.parse(texto) as TokenPair);
      return "renovada";
    }
    // Só estas respostas dizem que a sessão acabou. Servidor reiniciando (502,
    // 503) ou tentativas demais (429) passam: a pessoa continua na conta.
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      save(null);
      return "encerrada";
    }
  } catch {
    /* sem rede agora: a sessão continua guardada */
  }
  return "sem resposta";
}

/** Renova a sessão recusada com a chave `usado`. */
function refresh(usado: string): Promise<Renovacao> {
  refreshing ??= umaAbaPorVez(() => renovar(usado)).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export interface RawResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  body: unknown;
  durationMs: number;
}

function lerPasse2fa(): string | null {
  try {
    return localStorage.getItem("vision.2fa");
  } catch {
    return null;
  }
}

/** O perfil escolhido neste aparelho (lib/perfis.ts), enviado em todas as chamadas. */
let perfilDaChamada: () => string | null = () => null;
export function definirPerfilDasChamadas(f: () => string | null) {
  perfilDaChamada = f;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Quanto esperar por uma resposta: as fontes e a busca consultam vários add-ons. */
function prazoDe(path: string): number {
  if (path.startsWith("/api/remote/")) return 40_000; // o servidor segura a resposta até haver novidade
  if (/^\/api\/(streams|search|board|catalog|meta|subtitles)/.test(path)) return 45_000;
  return 25_000;
}

/**
 * fetch com tempo limite e erros que dizem o que houve: sem internet
 * ("offline"), servidor que não respondeu a tempo ("timeout") ou rede que
 * caiu no meio ("network"). O prazo vale até o fim do corpo: uma resposta que
 * para no meio não deixa a tela carregando para sempre.
 */
async function fetchComPrazo(url: string, init: RequestInit, ms: number): Promise<{ res: Response; texto: string }> {
  if (semRede()) {
    throw new ApiError(0, "offline", "Você está sem internet. Confira o Wi-Fi ou os dados móveis.", null);
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    return { res, texto: await res.text() };
  } catch {
    if (ctrl.signal.aborted) throw new ApiError(0, "timeout", "O servidor demorou demais para responder. Sua internet pode estar lenta.", null);
    if (semRede()) {
      throw new ApiError(0, "offline", "Você está sem internet. Confira o Wi-Fi ou os dados móveis.", null);
    }
    throw new ApiError(0, "network", "Não deu para falar com o servidor. Confira sua internet e tente de novo.", null);
  } finally {
    clearTimeout(t);
  }
}

function lerJson(texto: string): unknown {
  try {
    return texto ? JSON.parse(texto) : null;
  } catch {
    return texto; // not JSON
  }
}

const codigoDe = (body: unknown) => (body as { error?: { code?: string } } | null)?.error?.code;

/** Low level request used by the API console: never throws on HTTP errors. */
export async function rawRequest(method: string, path: string, body?: string, auth = true): Promise<RawResponse> {
  const start = performance.now();
  let usado = "";
  const doFetch = () => {
    const headers: Record<string, string> = {};
    if (body) headers["Content-Type"] = "application/json";
    if (auth && session) {
      usado = session.accessToken;
      headers["Authorization"] = "Bearer " + usado;
    }
    const perfil = auth && session ? perfilDaChamada() : null;
    if (perfil) headers["X-Vision-Profile"] = perfil;
    // Painel do super admin: o passe da verificação em duas etapas (admin/api.ts).
    if (auth && session && path.startsWith("/api/superadmin")) {
      const passe = lerPasse2fa();
      if (passe) headers["X-Vision-2FA"] = passe;
    }
    return fetchComPrazo(API_BASE + path, { method, headers, body: body || undefined }, prazoDe(path));
  };
  // Leituras (GET) tentam de novo sozinhas quando a rede pisca ou o servidor
  // está reiniciando: Wi-Fi fraco, 4G trocando de antena, atualização no ar.
  const tentativas = method === "GET" ? 3 : 1;
  let r: { res: Response; texto: string };
  for (let i = 0; ; i++) {
    try {
      r = await doFetch();
      const { status } = r.res;
      if (i + 1 < tentativas && (status === 502 || status === 503 || status === 504)) {
        await esperar(700 * (i + 1) ** 2);
        continue;
      }
      break;
    } catch (e) {
      if (i + 1 >= tentativas || (e instanceof ApiError && e.code === "offline")) throw e;
      await esperar(700 * (i + 1) ** 2);
    }
  }
  // Senha digitada errada também vem como 401, mas a sessão está boa.
  if (r.res.status === 401 && auth && session && codigoDe(lerJson(r.texto)) !== "invalid_password") {
    const como = await refresh(usado);
    if (como === "renovada") r = await doFetch();
    else if (como === "sem resposta") {
      throw new ApiError(0, "network", "Não deu para falar com o servidor. Confira sua internet e tente de novo.", null);
    }
  }
  const { res, texto } = r;
  const parsed = lerJson(texto);
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => (headers[k] = v));
  return { status: res.status, ok: res.ok, headers, body: parsed, durationMs: Math.round(performance.now() - start) };
}

/** JSON request with automatic token refresh; throws ApiError on failure. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await rawRequest(method, path, body === undefined ? undefined : JSON.stringify(body));
  if (!r.ok) {
    const err = (r.body as { error?: { code?: string; message?: string } } | null)?.error;
    if (r.status === 402) avisarAssinatura(); // a assinatura acabou com o app aberto
    if (r.status === 401 && err?.code !== "invalid_password" && !path.startsWith("/api/auth/")) save(null);
    throw new ApiError(r.status, err?.code ?? "http_" + r.status, err?.message ?? "HTTP " + r.status, r.body);
  }
  return r.body as T;
}

export const get = <T>(path: string) => api<T>("GET", path);
export const post = <T>(path: string, body?: unknown) => api<T>("POST", path, body ?? {});
export const put = <T>(path: string, body?: unknown) => api<T>("PUT", path, body ?? {});
export const patch = <T>(path: string, body?: unknown) => api<T>("PATCH", path, body ?? {});
export const del = <T>(path: string, body?: unknown) => api<T>("DELETE", path, body);

/** Signed media paths are relative to the API: make them absolute. */
export function mediaUrl(u?: string): string {
  if (!u) return "";
  return u.startsWith("/") ? API_BASE + u : u;
}

/** Absolute URL (for copying to VLC/mpv). */
export function absoluteUrl(u?: string): string {
  const m = mediaUrl(u);
  if (!m) return "";
  return new URL(m, window.location.href).toString();
}

export const enc = encodeURIComponent;

/** Os erros que o cliente pode ver e que o servidor escreve em inglês (pelo código ou pela mensagem). */
const EM_PORTUGUES: Record<string, string> = {
  invalid_password: "Senha atual incorreta.",
  email_taken: "Já existe uma conta com este e-mail.",
  registration_closed: "Este servidor não está aceitando contas novas.",
  account_disabled: "Esta conta está bloqueada. Fale com o suporte.",
  no_addon: "Este título não está disponível agora.",
  "invalid email or password": "E-mail ou senha incorretos.",
  "invalid email address": "Confira o e-mail: ele parece incompleto.",
  "password must have at least 8 characters": "A senha precisa de pelo menos 8 caracteres.",
  "password must have at most 72 bytes": "A senha é longa demais.",
  "name is too long": "O nome é longo demais.",
  "invalid or expired token": "Sua sessão acabou. Entre de novo.",
};

/**
 * A mensagem de um erro como a pessoa entende: sem internet, internet lenta,
 * servidor fora do ar... Os códigos técnicos só aparecem para o super admin.
 */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return e.message;
    if (e.status === 429) return "Muitas tentativas seguidas. Aguarde um minutinho e tente de novo.";
    if (e.status === 502 || e.status === 503 || e.status === 504) return "O servidor está se recuperando agora. Tente de novo em instantes.";
    if (e.status >= 500) return currentUser()?.superAdmin ? `${e.message} (${e.code})` : "Algo deu errado do nosso lado. Tente de novo em instantes.";
    return currentUser()?.superAdmin ? `${e.message} (${e.code})` : (EM_PORTUGUES[e.code] ?? EM_PORTUGUES[e.message] ?? e.message);
  }
  if (e instanceof TypeError) return "Não deu para falar com o servidor. Confira sua internet e tente de novo.";
  if (e instanceof Error) return e.message;
  return String(e);
}

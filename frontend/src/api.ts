// Minimal client for the Vision API: token storage, automatic refresh and
// helpers for signed media URLs.
import type { TokenPair, User } from "./types";

export const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

const STORAGE_KEY = "vision.session";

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
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((l) => l(s?.user ?? null));
}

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

export function updateUser(u: User) {
  if (session) save({ ...session, user: u });
}

export function accessToken(): string | null {
  return session?.accessToken ?? null;
}

export async function logout() {
  const rt = session?.refreshToken;
  save(null);
  if (rt) {
    await fetch(API_BASE + "/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    }).catch(() => undefined);
  }
}

// Only one refresh at a time: concurrent 401s wait for the same promise.
let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  if (!session?.refreshToken) return false;
  if (!refreshing) {
    const rt = session.refreshToken;
    refreshing = (async () => {
      try {
        const res = await fetch(API_BASE + "/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: rt }),
        });
        if (!res.ok) {
          save(null);
          return false;
        }
        setSession((await res.json()) as TokenPair);
        return true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

export interface RawResponse {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  body: unknown;
  durationMs: number;
}

/** O perfil escolhido neste aparelho (lib/perfis.ts), enviado em todas as chamadas. */
let perfilDaChamada: () => string | null = () => null;
export function definirPerfilDasChamadas(f: () => string | null) {
  perfilDaChamada = f;
}

/** Low level request used by the API console: never throws on HTTP errors. */
export async function rawRequest(method: string, path: string, body?: string, auth = true): Promise<RawResponse> {
  const start = performance.now();
  const doFetch = () => {
    const headers: Record<string, string> = {};
    if (body) headers["Content-Type"] = "application/json";
    if (auth && session) headers["Authorization"] = "Bearer " + session.accessToken;
    const perfil = auth && session ? perfilDaChamada() : null;
    if (perfil) headers["X-Vision-Profile"] = perfil;
    return fetch(API_BASE + path, { method, headers, body: body || undefined });
  };
  let res = await doFetch();
  if (res.status === 401 && auth && session && (await refresh())) res = await doFetch();
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => (headers[k] = v));
  return { status: res.status, ok: res.ok, headers, body: parsed, durationMs: Math.round(performance.now() - start) };
}

/** JSON request with automatic token refresh; throws ApiError on failure. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await rawRequest(method, path, body === undefined ? undefined : JSON.stringify(body));
  if (!r.ok) {
    const err = (r.body as { error?: { code?: string; message?: string } } | null)?.error;
    if (r.status === 401 && !path.startsWith("/api/auth/")) save(null);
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

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return `${e.message} (${e.code})`;
  if (e instanceof Error) return e.message;
  return String(e);
}

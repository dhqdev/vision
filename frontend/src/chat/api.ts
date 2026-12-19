/**
 * Chat com o suporte: tipos e chamadas comuns ao usuário (/api/chat) e ao
 * suporte (/api/admin/chat). A API do Vision fala em inglês; aqui as respostas
 * viram os nomes usados pelas telas. Os arquivos sobem crus (sem base64) com
 * XMLHttpRequest para mostrar o progresso, e descem com o token.
 */
import { API_BASE, ApiError, accessToken, api } from "../api";

export type Lado = "cliente" | "admin";

export interface Anexo {
  id: number; tipo: string; nome: string; tamanho: number; duracaoMs: number; largura: number; altura: number;
}

export interface Mensagem {
  id: number; usuarioId: string; de: "cliente" | "admin" | "sistema"; texto: string; anexo: Anexo | null;
  idLocal: string; apagada: boolean; criadoEm: number;
}

/** Mensagem que ainda está saindo deste aparelho (bolha otimista). */
export interface Pendente {
  idLocal: string; texto: string; criadoEm: number;
  arquivo?: { blob: Blob; tipo: string; nome: string; url: string; duracaoMs: number; largura: number; altura: number };
  progresso: number; erro: string | null;
}

/* ───────────── o formato da API ───────────── */

export interface AnexoApi { id: number; mime: string; name: string; size: number; durationMs: number; width: number; height: number }
export interface MensagemApi {
  id: number; userId: string; from: "user" | "support" | "system"; text: string; attachment: AnexoApi | null;
  localId?: string; deleted: boolean; createdAt: number;
}

export const anexoDaApi = (a: AnexoApi): Anexo => ({
  id: a.id, tipo: a.mime || "application/octet-stream", nome: a.name || "arquivo", tamanho: a.size || 0,
  duracaoMs: a.durationMs || 0, largura: a.width || 0, altura: a.height || 0,
});

const DE: Record<MensagemApi["from"], Mensagem["de"]> = { user: "cliente", support: "admin", system: "sistema" };

export const mensagemDaApi = (m: MensagemApi): Mensagem => ({
  id: m.id, usuarioId: m.userId, de: DE[m.from] ?? "sistema", texto: m.text || "",
  anexo: m.attachment ? anexoDaApi(m.attachment) : null, idLocal: m.localId || "", apagada: !!m.deleted, criadoEm: m.createdAt,
});

export const MAX_ANEXO = 15 * 1024 * 1024;

export function novoIdLocal(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class ErroChat extends Error {}

function mensagemDeErro(e: unknown, padrao: string): string {
  if (e instanceof ApiError) {
    if (e.status === 413) return "Arquivo grande demais (máximo 15 MB)";
    return e.message || padrao;
  }
  if (e instanceof Error && e.message) return e.message;
  return padrao;
}

async function chamar<T>(metodo: string, rota: string, corpo?: unknown): Promise<T> {
  try {
    return await api<T>(metodo, rota, corpo);
  } catch (e) {
    if (e instanceof TypeError) throw new ErroChat("Sem conexão. Toque para tentar de novo.");
    throw new ErroChat(mensagemDeErro(e, "Não foi possível agora"));
  }
}

/** Sobe o arquivo cru, com o progresso (0 a 1). */
export function subirArquivo(rota: string, blob: Blob, meta: { tipo: string; nome: string; duracaoMs?: number; largura?: number; altura?: number },
  aoProgredir?: (p: number) => void): Promise<Anexo> {
  const tentar = () => new Promise<{ status: number; corpo: { attachment?: AnexoApi; error?: { message?: string } } }>((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open("POST", API_BASE + rota);
    x.setRequestHeader("Authorization", `Bearer ${accessToken() ?? ""}`);
    x.setRequestHeader("Content-Type", meta.tipo || "application/octet-stream");
    x.setRequestHeader("X-File-Name", encodeURIComponent(meta.nome || "arquivo"));
    if (meta.duracaoMs) x.setRequestHeader("X-Duration-Ms", String(Math.round(meta.duracaoMs)));
    if (meta.largura) x.setRequestHeader("X-Width", String(meta.largura));
    if (meta.altura) x.setRequestHeader("X-Height", String(meta.altura));
    x.upload.onprogress = (e) => { if (e.lengthComputable) aoProgredir?.(e.loaded / e.total); };
    x.onload = () => {
      let corpo = {};
      try { corpo = JSON.parse(x.responseText); } catch { /* resposta vazia */ }
      ok({ status: x.status, corpo });
    };
    x.onerror = () => falha(new ErroChat("Sem conexão. Toque para tentar de novo."));
    x.send(blob);
  });
  return (async () => {
    let r = await tentar();
    // Token vencido: uma chamada comum renova a sessão e tenta de novo.
    if (r.status === 401) {
      await api("GET", "/api/me").catch(() => undefined);
      r = await tentar();
    }
    if (r.status >= 200 && r.status < 300 && r.corpo.attachment) return anexoDaApi(r.corpo.attachment);
    throw new ErroChat(r.corpo.error?.message || (r.status === 413 ? "Arquivo grande demais (máximo 15 MB)" : "Não consegui enviar o arquivo"));
  })();
}

const baixados = new Map<string, Promise<string>>();

/** URL local (blob:) de um anexo, baixado uma vez com o token. */
export function urlDoAnexo(rota: string): Promise<string> {
  let p = baixados.get(rota);
  if (!p) {
    const baixar = () => fetch(API_BASE + rota, { headers: { Authorization: `Bearer ${accessToken() ?? ""}` } });
    p = (async () => {
      let r = await baixar();
      if (r.status === 401) {
        await api("GET", "/api/me").catch(() => undefined);
        r = await baixar();
      }
      if (!r.ok) throw new ErroChat("Arquivo indisponível");
      return URL.createObjectURL(await r.blob());
    })();
    p.catch(() => baixados.delete(rota));
    baixados.set(rota, p);
  }
  return p;
}

/** Guarda a URL local de um arquivo que acabou de subir: a foto não baixa de novo. */
export function lembrarAnexo(rota: string, url: string): void {
  if (!baixados.has(rota)) baixados.set(rota, Promise.resolve(url));
}

/** Rotas de cada lado do chat. */
export function rotasDo(lado: Lado, usuarioId?: string) {
  if (lado === "cliente") {
    return {
      ver: "/api/chat", mandar: "/api/chat/messages", anexos: "/api/chat/attachments", lida: "/api/chat/read",
      digitando: "/api/chat/typing", anexo: (id: number) => `/api/chat/attachments/${id}`,
      apagar: (id: number) => `/api/chat/messages/${id}`,
    };
  }
  const base = `/api/admin/chat/${encodeURIComponent(usuarioId ?? "")}`;
  return {
    ver: base, mandar: `${base}/messages`, anexos: `${base}/attachments`, lida: `${base}/read`, digitando: `${base}/typing`,
    anexo: (id: number) => `/api/admin/chat/attachments/${id}`, apagar: (id: number) => `/api/admin/chat/messages/${id}`,
  };
}

export interface PessoaDoChat {
  id: string; name: string; email: string; role: string; disabled: boolean; createdAt: string; lastLoginAt?: string; online: boolean;
}

export interface PaginaChat {
  mensagens: Mensagem[]; temMais: boolean; lidaAdminAte: number; lidaClienteAte: number;
  naoLidas?: number; suporteOnline?: boolean; pessoa?: PessoaDoChat;
}

interface PaginaApi {
  messages: MensagemApi[]; hasMore: boolean; readByUserUntil: number; readBySupportUntil: number;
  unread?: number; supportOnline?: boolean; user?: PessoaDoChat;
}

const q = (p: Record<string, number | undefined>) => {
  const s = Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("&");
  return s ? `?${s}` : "";
};

export async function verPagina(rota: string, o: { antes?: number; depois?: number } = {}): Promise<PaginaChat> {
  const p = await chamar<PaginaApi>("GET", rota + q({ before: o.antes, after: o.depois }));
  return {
    mensagens: (p.messages ?? []).map(mensagemDaApi), temMais: !!p.hasMore,
    lidaAdminAte: p.readBySupportUntil || 0, lidaClienteAte: p.readByUserUntil || 0,
    naoLidas: p.unread, suporteOnline: p.supportOnline, pessoa: p.user,
  };
}

export async function mandarMensagem(rota: string, d: { texto?: string; anexoId?: number; idLocal: string }): Promise<{ mensagem: Mensagem }> {
  const r = await chamar<{ message: MensagemApi }>("POST", rota, { text: d.texto ?? "", attachmentId: d.anexoId ?? 0, localId: d.idLocal });
  return { mensagem: mensagemDaApi(r.message) };
}

export function marcarLida(rota: string, ate: number): Promise<unknown> {
  return chamar("POST", rota, { until: ate });
}

export async function apagarMensagem(rota: string): Promise<{ mensagem: Mensagem }> {
  const r = await chamar<{ message: MensagemApi }>("DELETE", rota);
  return { mensagem: mensagemDaApi(r.message) };
}

let ultimoDigitando = 0;
/** Avisa o outro lado que está digitando (no máximo a cada 3 s). */
export function avisarDigitando(rota: string): void {
  if (Date.now() - ultimoDigitando < 3000) return;
  ultimoDigitando = Date.now();
  void chamar("POST", rota).catch(() => { /* só um enfeite */ });
}

/* ───────────── caixa de entrada do suporte ───────────── */

export interface ItemCaixa {
  usuarioId: string; nome: string; email: string; ultimaEm: number; previa: string; ultimaDe: Mensagem["de"];
  ultimaId: number; naoLidas: number; lidaClienteAte: number; online: boolean;
}

interface ItemCaixaApi {
  userId: string; name: string; email: string; lastAt: number; preview: string; lastFrom: MensagemApi["from"];
  lastId: number; unread: number; readByUserUntil: number; online: boolean;
}

export async function verCaixa(busca = ""): Promise<{ conversas: ItemCaixa[]; naoLidas: number }> {
  const r = await chamar<{ conversations: ItemCaixaApi[]; unread: number }>("GET", `/api/admin/chat/conversations${busca ? `?q=${encodeURIComponent(busca)}` : ""}`);
  return {
    naoLidas: r.unread || 0,
    conversas: (r.conversations ?? []).map((c) => ({
      usuarioId: c.userId, nome: c.name, email: c.email, ultimaEm: c.lastAt, previa: c.preview, ultimaDe: DE[c.lastFrom] ?? "sistema",
      ultimaId: c.lastId, naoLidas: c.unread, lidaClienteAte: c.readByUserUntil, online: c.online,
    })),
  };
}

export function verResumo(): Promise<{ unread: number; supportOnline: boolean; support: boolean }> {
  return chamar("GET", "/api/chat/summary");
}

/* ───────────── arquivos ───────────── */

export function tamanhoLegivel(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function duracaoLegivel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const MAX_LADO = 2048;

/** Foto: reduz (no máximo 2048 px, JPEG) e mede. GIF e foto pequena vão como estão. */
export async function prepararFoto(f: File): Promise<{ blob: Blob; tipo: string; nome: string; largura: number; altura: number }> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new ErroChat("Não consegui abrir esta foto"));
      i.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    const pequena = Math.max(w, h) <= MAX_LADO && f.size <= 1.5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(f.type);
    if (f.type === "image/gif" || pequena) return { blob: f, tipo: f.type, nome: f.name || "foto", largura: w, altura: h };
    const escala = Math.min(1, MAX_LADO / Math.max(w, h));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * escala));
    c.height = Math.max(1, Math.round(h * escala));
    const ctx = c.getContext("2d");
    if (!ctx) throw new ErroChat("Não consegui preparar a foto");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.86));
    if (!blob) throw new ErroChat("Não consegui preparar a foto");
    return { blob, tipo: "image/jpeg", nome: (f.name || "foto").replace(/\.[^.]+$/, "") + ".jpg", largura: c.width, altura: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Mede um vídeo (largura, altura, duração) para a bolha já nascer do tamanho certo. */
export function medirVideo(f: Blob): Promise<{ largura: number; altura: number; duracaoMs: number }> {
  return new Promise((ok) => {
    const url = URL.createObjectURL(f);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    let feito = false;
    const fim = (r: { largura: number; altura: number; duracaoMs: number }) => {
      if (feito) return;
      feito = true;
      URL.revokeObjectURL(url);
      ok(r);
    };
    v.onloadedmetadata = () => fim({ largura: v.videoWidth, altura: v.videoHeight, duracaoMs: isFinite(v.duration) ? v.duration * 1000 : 0 });
    v.onerror = () => fim({ largura: 0, altura: 0, duracaoMs: 0 });
    setTimeout(() => fim({ largura: 0, altura: 0, duracaoMs: 0 }), 4000);
    v.src = url;
  });
}

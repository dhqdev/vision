/**
 * Avisos de jogos e programas da TV: o que o perfil marcou (no servidor) e as
 * notificações deste aparelho (Web Push, que chegam com o app fechado).
 *
 * O servidor manda a notificação alguns minutos antes; o toque nela abre o
 * canal (public/sw.js → #/tv?canal=…). No iPhone e no iPad a Apple só libera
 * com o Vision instalado na Tela de Início.
 */
import { useSyncExternalStore } from "react";
import { contaDoAdmin, currentUser, del, get, onAuthChange, post } from "../api";
import { idAtivo } from "../perfis/perfis";
import { ehIos, jaInstalado } from "./instalar";

export interface Aviso {
  id: number;
  channelType: string;
  channelId: string;
  channelName: string;
  channelLogo?: string;
  title: string;
  start: string;
  end: string;
  minutesBefore: number;
  sent: boolean;
}

export interface CanalDoAviso { type: string; id: string; name: string; logo?: string; poster?: string }
export interface ProgramaDoAviso { title: string; start: string; end: string }

/* ───────────── o que está marcado ───────────── */

let lista: Aviso[] | null = null;
let pedido: Promise<void> | null = null;
let versao = 0;
const ouvintes = new Set<() => void>();
const mudou = () => { versao++; ouvintes.forEach((f) => f()); };

export function carregarAvisos(): Promise<void> {
  pedido ??= get<{ reminders: Aviso[] }>("/api/tv/reminders")
    .then((r) => { lista = r.reminders; mudou(); })
    .catch(() => undefined)
    .finally(() => { pedido = null; });
  return pedido;
}
onAuthChange((u) => { if (!u) { lista = null; mudou(); } });

const assinar = (f: () => void) => {
  ouvintes.add(f);
  if (!lista) void carregarAvisos();
  return () => { ouvintes.delete(f); };
};
const VAZIA: Aviso[] = [];

/** Os avisos marcados por este perfil (que ainda não acabaram). */
export function useAvisos(): Aviso[] {
  useSyncExternalStore(assinar, () => versao);
  return lista ?? VAZIA;
}

const mesmo = (a: Aviso, c: CanalDoAviso, p: ProgramaDoAviso) =>
  a.channelType === c.type && a.channelId === c.id && Date.parse(a.start) === Date.parse(p.start);

export const avisoDe = (avisos: Aviso[], c: CanalDoAviso, p: ProgramaDoAviso) => avisos.find((a) => mesmo(a, c, p));

export async function tirarAviso(id: number): Promise<void> {
  const antes = lista;
  lista = (lista ?? []).filter((a) => a.id !== id);
  mudou();
  try {
    await del(`/api/tv/reminders/${id}`);
  } catch (e) {
    lista = antes;
    mudou();
    throw e;
  }
}

/**
 * Marca o aviso e, na primeira vez, liga as notificações deste aparelho.
 * Chame direto do toque: o navegador só pergunta dentro dele.
 * Devolve o que dizer na tela.
 */
export async function marcarAviso(c: CanalDoAviso, p: ProgramaDoAviso): Promise<string> {
  const ligou = estado() === "pode" || estado() === "ligado" ? ligarNotificacoes().catch(() => false) : Promise.resolve(false);
  const logo = c.logo || c.poster;
  const r = await post<{ reminder: Aviso }>("/api/tv/reminders", {
    channelType: c.type, channelId: c.id, channelName: c.name, channelLogo: logo, title: p.title, start: p.start, end: p.end,
  });
  lista = [...(lista ?? []).filter((a) => a.id !== r.reminder.id), r.reminder].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  mudou();
  await ligou;
  const min = r.reminder.minutesBefore;
  switch (estado()) {
    case "ligado":
      if (Date.parse(p.start) - Date.now() < min * 60_000) return "Marcado! Já está quase na hora: o aviso chega em instantes.";
      return min > 0 ? `Marcado! Você recebe o aviso ${min} min antes.` : "Marcado! Você recebe o aviso na hora de começar.";
    case "instalar": return "Marcado. Para o aviso chegar no iPhone, instale o Vision: Compartilhar → Adicionar à Tela de Início.";
    case "bloqueado": return "Marcado, mas as notificações estão bloqueadas neste aparelho. Libere nas configurações do navegador.";
    case "sem-suporte": return "Marcado. Este navegador não recebe notificações: ligue os avisos no celular, em Ajustes.";
    default: return "Marcado. Ligue as notificações em Ajustes para receber o aviso.";
  }
}

/* ───────────── as notificações deste aparelho ───────────── */

export type EstadoDasNotificacoes = "ligado" | "pode" | "bloqueado" | "instalar" | "sem-suporte";

const PREFIXO = "vision.avisos.aparelho.";
const chave = () => PREFIXO + idAtivo();
/** Os perfis que recebem avisos neste aparelho. */
const chavesLigadas = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIXO)); } catch { return []; } };
const lerLigado = () => { try { return localStorage.getItem(chave()) === "1"; } catch { return false; } };
function gravarLigado(v: boolean) {
  try { if (v) localStorage.setItem(chave(), "1"); else localStorage.removeItem(chave()); } catch { /* modo privado */ }
}

const temPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function estado(): EstadoDasNotificacoes {
  if (!temPush()) return ehIos() && !jaInstalado() ? "instalar" : "sem-suporte";
  if (Notification.permission === "denied") return "bloqueado";
  return Notification.permission === "granted" && lerLigado() ? "ligado" : "pode";
}

export function useEstadoDasNotificacoes(): EstadoDasNotificacoes {
  return useSyncExternalStore(assinar, estado);
}

const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const igual = (a: ArrayBuffer | null | undefined, b: Uint8Array) => {
  if (!a) return true; // o navegador não conta: vale a que está
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

async function registro(): Promise<ServiceWorkerRegistration> {
  const r = await navigator.serviceWorker.getRegistration();
  if (!r) await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  return navigator.serviceWorker.ready;
}

/** Inscreve o aparelho no serviço do navegador e conta para o servidor. */
async function inscrever(): Promise<void> {
  const [reg, info] = await Promise.all([registro(), get<{ enabled: boolean; publicKey?: string }>("/api/push")]);
  if (!info.enabled || !info.publicKey) throw new Error("As notificações estão desligadas neste servidor.");
  const k = bytes(info.publicKey);
  let s = await reg.pushManager.getSubscription();
  // O servidor foi reinstalado (outra chave): a inscrição antiga não serve mais.
  if (s && !igual(s.options.applicationServerKey, k)) { await s.unsubscribe(); s = null; }
  s ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  await post("/api/push/subscribe", s.toJSON());
}

/** Pede a permissão (dentro do toque) e liga os avisos neste aparelho. */
export async function ligarNotificacoes(): Promise<boolean> {
  if (!temPush()) return false;
  if (contaDoAdmin()) throw new Error("Você está na conta de outra pessoa pelo painel: os avisos dela não vêm para este aparelho.");
  const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (p !== "granted") { mudou(); return false; }
  await inscrever();
  gravarLigado(true);
  mudou();
  return true;
}

/** Este perfil para de receber avisos aqui; os outros que usam o mesmo aparelho continuam. */
export async function desligarNotificacoes(): Promise<void> {
  gravarLigado(false);
  mudou();
  if (!temPush()) return;
  const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!s) return;
  await post("/api/push/unsubscribe", { endpoint: s.endpoint }).catch(() => undefined);
  if (!chavesLigadas().length) await s.unsubscribe().catch(() => undefined);
}

export const testarNotificacao = () => post<{ sent: number }>("/api/push/test", {});

/**
 * Ao abrir o app: o navegador troca a inscrição de tempos em tempos, então ela
 * é confirmada com o servidor. Pelo painel ("entrar como"), nunca: os avisos
 * do cliente não vão para o aparelho de quem administra.
 */
export async function confirmarNotificacoes(): Promise<void> {
  if (!currentUser() || contaDoAdmin() || estado() !== "ligado") return;
  await inscrever().catch(() => undefined);
}

/** Saiu da conta: este aparelho para de receber os avisos dela. */
onAuthChange((u) => {
  if (u || !temPush()) return;
  try {
    for (const k of chavesLigadas()) localStorage.removeItem(k);
  } catch { /* modo privado */ }
  void navigator.serviceWorker.getRegistration()
    .then((r) => r?.pushManager.getSubscription())
    .then((s) => s?.unsubscribe())
    .catch(() => undefined);
});

/** O toque na notificação com o app já aberto: o service worker manda o endereço para cá. */
export function ouvirToqueNaNotificacao() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (e) => {
    const d = e.data as { tipo?: string; url?: string } | null;
    if (d?.tipo !== "abrir" || typeof d.url !== "string") return;
    const i = d.url.indexOf("#/");
    if (i >= 0) window.location.hash = d.url.slice(i);
  });
  navigator.serviceWorker.startMessages?.();
}

/** Aberto pelo toque na notificação (o endereço traz o canal). */
export const veioDoAviso = () => /^#\/tv\?(.*&)?canal=/.test(window.location.hash);

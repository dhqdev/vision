/**
 * Estado leve do chat no app (sem a tela): o canal ao vivo (SSE em
 * /api/chat/events, lido com fetch para mandar o token), aberto/fechado,
 * mensagens não lidas e o aviso de mensagem nova. A barra do topo, a barra de
 * baixo e Ajustes leem daqui; a tela da conversa só baixa quando abre.
 */
import { avisarAssinatura } from "../assinatura/evento";
import { useSyncExternalStore } from "react";
import { API_BASE, accessToken, api, currentUser, onAuthChange } from "../api";
import { navigate } from "../router";
import { mensagemDaApi, verResumo, type Mensagem, type MensagemApi } from "./api";

/** Avisos do chat, já com os nomes das telas. `{t: 'religou'}` quando a ligação volta (buscar o que perdeu). */
export const EVENTO_CHAT = "vision-chat";

export type EventoChat =
  | { t: "religou" }
  | { t: "chat"; m: Mensagem }
  | { t: "chat-lida"; ate: number }
  | { t: "chat-digitando" }
  | { t: "presenca"; suporteOnline: boolean }
  | { t: "chat-adm"; usuarioId: string; m: Mensagem }
  | { t: "chat-adm-lida"; usuarioId: string; quem: "cliente" | "admin"; ate: number }
  | { t: "chat-adm-digitando"; usuarioId: string }
  | { t: "chat-adm-presenca"; usuarioId: string; online: boolean };

export function aoEventoChat(f: (ev: EventoChat) => void): () => void {
  const ouvir = (e: Event) => { const d = (e as CustomEvent<EventoChat>).detail; if (d) f(d); };
  window.addEventListener(EVENTO_CHAT, ouvir);
  return () => window.removeEventListener(EVENTO_CHAT, ouvir);
}

function emitir(ev: EventoChat) {
  window.dispatchEvent(new CustomEvent(EVENTO_CHAT, { detail: ev }));
}

export interface EstadoChat {
  aberto: boolean;
  naoLidas: number;
  /** Quem está logado é do suporte (admin): o balão leva à caixa de entrada. */
  suporte: boolean;
  suporteOnline: boolean;
  /** Última mensagem que chegou com o chat fechado (o aviso flutuante). */
  chegou: Mensagem | null;
}

let estado: EstadoChat = { aberto: false, naoLidas: 0, suporte: currentUser()?.role === "admin", suporteOnline: false, chegou: null };
const ouvintes = new Set<() => void>();
function mudar(p: Partial<EstadoChat>) { estado = { ...estado, ...p }; ouvintes.forEach((f) => f()); }

export const ROTA_CAIXA = "/messages";

export function abrirChat(): void {
  if (!accessToken()) return;
  if (estado.suporte) { mudar({ chegou: null }); navigate(ROTA_CAIXA); return; }
  mudar({ aberto: true, chegou: null });
}
export function fecharChat(): void { mudar({ aberto: false }); }
export function dispensarAviso(): void { mudar({ chegou: null }); }
/** A tela da conversa marcou tudo como lido. */
export function zerarNaoLidas(): void { if (estado.naoLidas) mudar({ naoLidas: 0 }); }
/** A caixa de entrada do suporte sabe o total de não lidas. */
export function definirNaoLidas(n: number): void { if (estado.naoLidas !== n) mudar({ naoLidas: n }); }

export function useChat(): EstadoChat {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado);
}

let conferindo = false;
async function conferir(): Promise<void> {
  if (!accessToken() || conferindo) return;
  conferindo = true;
  try {
    const r = await verResumo();
    mudar({ naoLidas: estado.aberto && !r.support ? 0 : r.unread, suporte: r.support, suporteOnline: r.supportOnline });
  } catch { /* sem rede: fica o que tinha */ } finally { conferindo = false; }
}

/* ───────────── canal ao vivo ───────────── */

let ligacao: AbortController | null = null;
let tokenLigado: string | null = null;
let espera = 2000;
let religar: ReturnType<typeof setTimeout> | null = null;

function receber(texto: string): void {
  let ev: Record<string, unknown>;
  try { ev = JSON.parse(texto); } catch { return; }
  const m = ev.message ? mensagemDaApi(ev.message as MensagemApi) : null;
  const uid = String(ev.userId ?? "");
  switch (ev.type) {
    case "hello":
      mudar({ suporteOnline: !!ev.supportOnline, suporte: !!ev.support });
      break;
    case "presence":
      mudar({ suporteOnline: !!ev.supportOnline });
      emitir({ t: "presenca", suporteOnline: !!ev.supportOnline });
      break;
    case "message":
      if (m) emitir({ t: "chat", m });
      break;
    case "read":
      emitir({ t: "chat-lida", ate: Number(ev.until) || 0 });
      break;
    case "typing":
      emitir({ t: "chat-digitando" });
      break;
    case "billing": // o Pix caiu ou o painel mexeu na assinatura
      avisarAssinatura();
      break;
    case "admin-message":
      if (m) emitir({ t: "chat-adm", usuarioId: uid, m });
      break;
    case "admin-read":
      emitir({ t: "chat-adm-lida", usuarioId: uid, quem: ev.who === "user" ? "cliente" : "admin", ate: Number(ev.until) || 0 });
      break;
    case "admin-typing":
      emitir({ t: "chat-adm-digitando", usuarioId: uid });
      break;
    case "admin-presence":
      emitir({ t: "chat-adm-presenca", usuarioId: uid, online: !!ev.online });
      break;
  }
}

function desligar(): void {
  if (religar) { clearTimeout(religar); religar = null; }
  ligacao?.abort();
  ligacao = null;
  tokenLigado = null;
}

function ligar(): void {
  const token = accessToken();
  if (token !== tokenLigado) desligar();
  if (ligacao || religar || !token || document.visibilityState === "hidden") return;
  // Sem leitura em pedaços (aparelho antigo): fica só a conferência ao voltar para o app.
  if (typeof ReadableStream === "undefined" || typeof TextDecoder === "undefined" || typeof AbortController === "undefined") return;
  const ctl = new AbortController();
  ligacao = ctl;
  tokenLigado = token;
  void (async () => {
    let durou = 0;
    try {
      const r = await fetch(API_BASE + "/api/chat/events", {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" }, signal: ctl.signal, cache: "no-store",
      });
      // Token vencido: uma chamada comum renova a sessão (e o canal liga com o novo).
      if (r.status === 401) { await api("GET", "/api/me").catch(() => undefined); return; }
      if (!r.ok || !r.body) return;
      espera = 2000;
      emitir({ t: "religou" });
      const desde = Date.now();
      const leitor = r.body.getReader();
      const dec = new TextDecoder();
      let resto = "";
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        resto += dec.decode(value, { stream: true }).replace(/\r/g, "");
        let i: number;
        while ((i = resto.indexOf("\n\n")) >= 0) {
          const bloco = resto.slice(0, i);
          resto = resto.slice(i + 2);
          const dados = bloco.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
          if (dados) receber(dados);
        }
      }
      durou = Date.now() - desde;
    } catch { /* caiu a rede ou foi desligado */ } finally {
      if (ligacao === ctl) ligacao = null;
      if (!ctl.signal.aborted && accessToken()) {
        // Ligação que durou volta logo; falha seguida espera mais.
        espera = durou > 60_000 ? 1000 : Math.min(espera * 2, 60_000);
        religar = setTimeout(() => {
          religar = null;
          ligar();
          void conferir();
        }, espera);
      }
    }
  })();
}

let iniciado = false;
export function iniciarEstadoChat(): void {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  void conferir();
  ligar();
  let token = accessToken();
  onAuthChange((u) => {
    const novo = accessToken();
    if (novo === token) return;
    const trocouDeConta = !u || !token;
    token = novo;
    if (trocouDeConta) mudar({ naoLidas: 0, suporte: u?.role === "admin", aberto: u ? estado.aberto : false, chegou: null });
    if (!novo) { desligar(); return; }
    // Token renovado: a ligação atual segue até cair; a próxima usa o novo.
    if (trocouDeConta) { desligar(); ligar(); void conferir(); }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { ligar(); void conferir(); }
  });
  window.addEventListener("online", () => { if (religar) { clearTimeout(religar); religar = null; } ligar(); });
  aoEventoChat((ev) => {
    if (ev.t === "religou") { void conferir(); return; }
    if (estado.suporte) {
      if (ev.t === "chat-adm" && ev.m.de === "cliente" && !ev.m.apagada) mudar({ naoLidas: estado.naoLidas + 1 });
      else if (ev.t === "chat-adm-lida" && ev.quem === "admin") void conferir();
      return;
    }
    // O suporte respondeu ou está digitando: está online agora.
    if ((ev.t === "chat" && ev.m.de === "admin") || ev.t === "chat-digitando") { if (!estado.suporteOnline) mudar({ suporteOnline: true }); }
    if (ev.t !== "chat" || ev.m.de === "cliente" || ev.m.apagada) return;
    const vendo = estado.aberto && document.visibilityState === "visible";
    if (vendo) return;
    mudar({ naoLidas: estado.naoLidas + 1, chegou: ev.m });
  });
}

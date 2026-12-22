/**
 * Mensagens (suporte, só para admins): a caixa de entrada com a conversa de
 * cada usuário. Notebook e tablet: lista à esquerda e conversa à direita.
 * Celular: lista e, ao tocar, a conversa em tela cheia. Chega na hora pelo
 * canal ao vivo; com a aba em segundo plano, toca um aviso e (se liberado)
 * mostra uma notificação.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get } from "../api";
import { navigate, withQuery } from "../router";
import type { User } from "../types";
import { ConversaChat } from "../chat/Conversa";
import { useConversa } from "../chat/useConversa";
import { useAcompanharTeclado } from "../chat/teclado";
import { verCaixa, type ItemCaixa, type Mensagem } from "../chat/api";
import { aoEventoChat, definirNaoLidas } from "../chat/estado";
import { EsqueletoLinhas } from "../components/Carregando";
import "../styles/chat.css";
import "../styles/adm-chat.css";

function quando(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (d.toDateString() === ontem.toDateString()) return "Ontem";
  if (hoje.getTime() - ms < 6 * 86_400_000) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

const inicial = (nome: string, email: string) => (nome || email || "?").trim().charAt(0).toUpperCase();
const nomeDe = (nome: string, email: string) => nome || email.split("@")[0];

function previaDe(m: Mensagem): string {
  if (m.apagada) return "Mensagem apagada";
  if (m.texto) return m.texto;
  const t = m.anexo?.tipo ?? "";
  if (t.startsWith("image/")) return "📷 Foto";
  if (t.startsWith("audio/")) return "🎤 Áudio";
  if (t.startsWith("video/")) return "🎬 Vídeo";
  return m.anexo ? `📎 ${m.anexo.nome}` : "";
}

/** Um "plim" curto, sintetizado (sem arquivo de som). */
function tocarAviso(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const c = new AC();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(880, c.currentTime);
    o.frequency.exponentialRampToValueAtTime(1320, c.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.18, c.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.35);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 0.36);
    setTimeout(() => void c.close(), 600);
  } catch { /* sem som */ }
}

const abrirNoApp = (id: string) => navigate(withQuery("/messages", { user: id }));
const fecharNoApp = () => navigate("/messages");
/* O painel do super admin (/admin) tem rotas próprias: ele troca como abrir e fechar uma conversa. */
let rotas = { abrir: abrirNoApp, fechar: fecharNoApp };
const abrir = (id: string) => rotas.abrir(id);
const fechar = () => rotas.fechar();

export default function Mensagens({ usuario, eu, aoAbrir, aoFechar }: { usuario: string | null; eu: User; aoAbrir?: (id: string) => void; aoFechar?: () => void }) {
  rotas = { abrir: aoAbrir ?? abrirNoApp, fechar: aoFechar ?? fecharNoApp };
  const [lista, setLista] = useState<ItemCaixa[] | null>(null);
  const [busca, setBusca] = useState("");
  const [nova, setNova] = useState(false);
  const [notificar, setNotificar] = useState(() => typeof Notification !== "undefined" && Notification.permission === "granted");
  const abertaRef = useRef(usuario);
  useEffect(() => { abertaRef.current = usuario; }, [usuario]);

  const carregar = useCallback(() => {
    void verCaixa(busca.trim()).then((r) => { setLista(r.conversas); definirNaoLidas(r.naoLidas); }).catch(() => setLista((l) => l ?? []));
  }, [busca]);
  useEffect(() => { const t = setTimeout(carregar, busca ? 250 : 0); return () => clearTimeout(t); }, [carregar, busca]);

  // Ao vivo: sobe a conversa que recebeu mensagem, conta as não lidas, avisa.
  useEffect(() => aoEventoChat((ev) => {
    if (ev.t === "religou") { carregar(); return; }
    if (ev.t === "chat-adm") {
      const m = ev.m;
      const uid = ev.usuarioId;
      const vendo = abertaRef.current === uid && document.visibilityState === "visible";
      let conhecida = false;
      setLista((l) => {
        if (!l) return l;
        const atual = l.find((c) => c.usuarioId === uid);
        conhecida = !!atual;
        if (!atual) return l;
        const nova: ItemCaixa = {
          ...atual, previa: previaDe(m), ultimaDe: m.de,
          ultimaEm: Math.max(atual.ultimaEm, m.criadoEm), ultimaId: Math.max(atual.ultimaId, m.id),
          naoLidas: atual.naoLidas + (m.de === "cliente" && !vendo && m.id > atual.ultimaId && !m.apagada ? 1 : 0),
        };
        return [nova, ...l.filter((c) => c.usuarioId !== uid)].sort((a, b) => b.ultimaEm - a.ultimaEm);
      });
      // Conversa nova (primeira mensagem do usuário): busca a lista de novo.
      setTimeout(() => { if (!conhecida) carregar(); }, 0);
      if (m.de === "cliente" && !m.apagada && !vendo) {
        tocarAviso();
        if (document.visibilityState !== "visible" && typeof Notification !== "undefined" && Notification.permission === "granted") {
          try {
            const n = new Notification("Mensagem nova no Vision", { body: previaDe(m), tag: `vision-chat-${uid}`, icon: "/icons/icon-192.png" });
            n.onclick = () => { window.focus(); abrir(uid); n.close(); };
          } catch { /* navegador sem notificação aqui */ }
        }
      }
    } else if (ev.t === "chat-adm-lida") {
      const uid = ev.usuarioId;
      if (ev.quem === "admin") setLista((l) => l?.map((c) => (c.usuarioId === uid ? { ...c, naoLidas: 0 } : c)) ?? l);
      else setLista((l) => l?.map((c) => (c.usuarioId === uid ? { ...c, lidaClienteAte: Math.max(c.lidaClienteAte, ev.ate) } : c)) ?? l);
    } else if (ev.t === "chat-adm-presenca") {
      setLista((l) => l?.map((c) => (c.usuarioId === ev.usuarioId ? { ...c, online: ev.online } : c)) ?? l);
    }
  }), [carregar]);

  useEffect(() => { if (lista && !busca) definirNaoLidas(lista.reduce((s, c) => s + c.naoLidas, 0)); }, [lista, busca]);

  // Abriu a conversa: zera as não lidas dela na lista.
  useEffect(() => {
    if (usuario) setLista((l) => l?.map((c) => (c.usuarioId === usuario ? { ...c, naoLidas: 0 } : c)) ?? l);
  }, [usuario]);

  const pedirNotificacao = async () => {
    if (typeof Notification === "undefined") return;
    const r = await Notification.requestPermission();
    setNotificar(r === "granted");
  };

  return (
    <div className="adm-chat-raiz adm-chat-pagina">
      <div className={`adm-chat${usuario ? " com-conversa" : ""}`}>
        <section className="adm-chat-lista">
          <div className="adm-chat-cabeca">
            <h2>Mensagens</h2>
            <button type="button" className="adm-chat-nova" onClick={() => setNova(true)} title="Nova conversa" aria-label="Nova conversa">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          </div>
          <label className="adm-chat-busca">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" placeholder="Buscar usuário" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar conversa" />
          </label>
          {!notificar && typeof Notification !== "undefined" && Notification.permission !== "denied" && (
            <button type="button" className="adm-chat-notif" onClick={() => void pedirNotificacao()}>
              Avisar no computador quando chegar mensagem
            </button>
          )}
          <div className="adm-chat-itens">
            {lista === null ? <EsqueletoLinhas linhas={6} />
              : lista.length === 0 ? (
                <div className="adm-chat-vazio">
                  <strong>{busca ? "Nenhuma conversa encontrada" : "Nenhuma mensagem ainda"}</strong>
                  <span>{busca ? "Tente outro nome ou e-mail." : "Quando um usuário escrever pelo app, a conversa aparece aqui na hora."}</span>
                </div>
              ) : lista.map((c) => (
                <button key={c.usuarioId} type="button" className={`adm-chat-item${usuario === c.usuarioId ? " ativo" : ""}${c.naoLidas ? " nao-lida" : ""}`}
                  onClick={() => abrir(c.usuarioId)}>
                  <span className="adm-avatar">{inicial(c.nome, c.email)}{c.online && <i className="adm-chat-online" />}</span>
                  <span className="adm-chat-item-texto">
                    <span className="adm-chat-item-linha">
                      <strong>{nomeDe(c.nome, c.email)}</strong>
                      <time>{quando(c.ultimaEm)}</time>
                    </span>
                    <span className="adm-chat-item-linha">
                      <small>
                        {c.ultimaDe === "admin" && <span className={`adm-chat-tique${c.lidaClienteAte >= c.ultimaId ? " lida" : ""}`}>{c.lidaClienteAte >= c.ultimaId ? "✓✓" : "✓"}</span>}
                        {c.previa}
                      </small>
                      {c.naoLidas > 0 && <b className="adm-chat-conta">{c.naoLidas}</b>}
                    </span>
                  </span>
                </button>
              ))}
          </div>
        </section>
        <section className="adm-chat-conversa">
          {usuario ? <ConversaAberta key={usuario} usuarioId={usuario} />
            : <div className="adm-chat-nenhuma"><strong>Escolha uma conversa</strong><span>As mensagens dos usuários chegam aqui na hora, com fotos, vídeos e áudios.</span></div>}
        </section>
        {nova && <NovaConversa eu={eu} aoFechar={() => setNova(false)} aoEscolher={(id) => { setNova(false); abrir(id); }} />}
      </div>
    </div>
  );
}

function ConversaAberta({ usuarioId }: { usuarioId: string }) {
  const caixa = useRef<HTMLDivElement>(null);
  useAcompanharTeclado(caixa);
  const [visivel, setVisivel] = useState(document.visibilityState === "visible");
  const [aviso, setAviso] = useState<string | null>(null);
  const conversa = useConversa("admin", usuarioId, visivel);
  const p = conversa.pessoa;

  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  const status = conversa.digitando ? "digitando…" : p?.online ? "online agora" : p?.email ?? "";

  return (
    <div className="adm-chat-aberta" ref={caixa}>
      <header className="adm-chat-topo">
        <button type="button" className="adm-chat-voltar" onClick={fechar} aria-label="Voltar para as conversas">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <span className="adm-avatar">{p ? inicial(p.name, p.email) : ""}{p?.online && <i className="adm-chat-online" />}</span>
        <span className="adm-chat-quem">
          <strong>{p ? nomeDe(p.name, p.email) : conversa.erro ? "Conversa" : "…"}</strong>
          <small className={conversa.digitando ? "digitando" : ""}>{status}</small>
        </span>
        {p && (
          <span className="adm-chat-plano">
            {p.role === "admin" && <span className="adm-chat-papel">Admin</span>}
            {p.disabled && <span className="adm-chat-papel bloqueado">Bloqueado</span>}
          </span>
        )}
      </header>
      <ConversaChat conversa={conversa} lado="admin" usuarioId={usuarioId} visivel={visivel} focar aviso={aviso} aoAviso={setAviso}
        vazio={<div className="ch-vazio"><h2>Nenhuma mensagem</h2><p>Escreva abaixo para começar a conversa com este usuário. Ele recebe no app na hora.</p></div>} />
    </div>
  );
}

function NovaConversa({ eu, aoFechar, aoEscolher }: { eu: User; aoFechar: () => void; aoEscolher: (id: string) => void }) {
  const [busca, setBusca] = useState("");
  const [todos, setTodos] = useState<User[] | null>(null);
  useEffect(() => {
    void get<{ users: User[] }>("/api/admin/users").then((r) => setTodos(r.users.filter((u) => u.id !== eu.id))).catch(() => setTodos([]));
  }, [eu.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); aoFechar(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [aoFechar]);
  const mostrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (todos ?? []).filter((u) => !t || u.name.toLowerCase().includes(t) || u.email.toLowerCase().includes(t)).slice(0, 40);
  }, [todos, busca]);
  return (
    <div className="adm-chat-modal-fundo" onClick={aoFechar}>
      <div className="adm-chat-modal" role="dialog" aria-label="Nova conversa" onClick={(e) => e.stopPropagation()}>
        <h3>Nova conversa</h3>
        <input type="search" autoFocus placeholder="Nome ou e-mail do usuário" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-chat-modal-lista">
          {todos === null ? <EsqueletoLinhas linhas={6} />
            : mostrados.length === 0 ? <div className="adm-chat-vazio"><span>Nenhum usuário encontrado.</span></div>
              : mostrados.map((u) => (
                <button key={u.id} type="button" className="adm-chat-item" onClick={() => aoEscolher(u.id)}>
                  <span className="adm-avatar">{inicial(u.name, u.email)}</span>
                  <span className="adm-chat-item-texto"><strong>{nomeDe(u.name, u.email)}</strong><small>{u.email}</small></span>
                </button>
              ))}
        </div>
      </div>
    </div>
  );
}

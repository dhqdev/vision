/**
 * Os comentários embaixo de um filme ou série: escrever (com aviso de
 * spoiler), ler os mais novos primeiro, ver mais e apagar os próprios.
 * Perfis Kids não veem a seção (o servidor responde disabled).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { currentUser, del, enc, errorMessage, get, post } from "../api";
import { confirmar } from "./Dialogo";
import { withQuery } from "../router";
import { assinar as assinarPerfis, ativo, avatarUrl, versaoAtual as versaoDosPerfis } from "../perfis/perfis";
import type { Comentario, ComentariosResponse } from "../types";
import "../styles/comentarios.css";

const LIMITE = 1000;

const relativo = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });
/** "agora", "há 5 minutos", "ontem", "há 3 semanas"… */
export function haQuanto(ms: number, agora = Date.now()): string {
  const s = Math.round((ms - agora) / 1000);
  const a = Math.abs(s);
  if (a < 45) return "agora";
  if (a < 3600) return relativo.format(Math.round(s / 60), "minute");
  if (a < 86400) return relativo.format(Math.round(s / 3600), "hour");
  if (a < 7 * 86400) return relativo.format(Math.round(s / 86400), "day");
  if (a < 30 * 86400) return relativo.format(Math.round(s / (7 * 86400)), "week");
  if (a < 365 * 86400) return relativo.format(Math.round(s / (30 * 86400)), "month");
  return relativo.format(Math.round(s / (365 * 86400)), "year");
}

function Rosto({ nome, avatar }: { nome: string; avatar: string }) {
  const url = avatarUrl(avatar);
  return (
    <span className={`cm-rosto${url ? " com-desenho" : ""}`} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : (nome || "?").trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Comentarios({ type, id, titulo }: { type: string; id: string; titulo?: string }) {
  useSyncExternalStore(assinarPerfis, versaoDosPerfis);
  const eu = ativo();
  const [lista, setLista] = useState<Comentario[]>([]);
  const [total, setTotal] = useState(0);
  const [mais, setMais] = useState(false);
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro" | "fechado">("carregando");
  const [texto, setTexto] = useState("");
  const [spoiler, setSpoiler] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [abertos, setAbertos] = useState<Set<number>>(() => new Set());
  const campo = useRef<HTMLTextAreaElement>(null);
  const base = `/api/comments/${enc(type)}/${enc(id)}`;

  useEffect(() => {
    let vivo = true;
    setEstado("carregando");
    setLista([]);
    setAbertos(new Set());
    get<ComentariosResponse>(base)
      .then((r) => {
        if (!vivo) return;
        if (r.disabled) { setEstado("fechado"); return; }
        setLista(r.comments);
        setTotal(r.total);
        setMais(r.hasMore);
        setEstado("pronto");
      })
      .catch(() => vivo && setEstado("erro"));
    return () => { vivo = false; };
  }, [base]);

  // O campo cresce com o texto (até um limite; depois rola).
  useEffect(() => {
    const c = campo.current;
    if (!c) return;
    c.style.height = "auto";
    c.style.height = `${Math.min(c.scrollHeight, 220)}px`;
  }, [texto]);

  const verMais = async () => {
    const ultimo = lista[lista.length - 1];
    if (!ultimo) return;
    try {
      const r = await get<ComentariosResponse>(withQuery(base, { before: ultimo.id }));
      setLista((l) => [...l, ...r.comments.filter((c) => !l.some((x) => x.id === c.id))]);
      setMais(r.hasMore);
      setTotal(r.total);
    } catch (e) {
      setAviso(errorMessage(e));
    }
  };

  const publicar = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = texto.trim();
    if (!t || enviando) return;
    setEnviando(true);
    setAviso(null);
    try {
      const r = await post<{ comment: Comentario }>(base, { text: t, spoiler });
      setLista((l) => [r.comment, ...l]);
      setTotal((n) => n + 1);
      setTexto("");
      setSpoiler(false);
    } catch (err) {
      setAviso(errorMessage(err));
    } finally {
      setEnviando(false);
    }
  };

  const apagar = async (c: Comentario) => {
    if (!(await confirmar({ titulo: "Apagar este comentário?", ok: "Apagar", perigo: true }))) return;
    try {
      await del(`/api/comments/${c.id}`);
      setLista((l) => l.filter((x) => x.id !== c.id));
      setTotal((n) => Math.max(0, n - 1));
    } catch (err) {
      setAviso(errorMessage(err));
    }
  };

  if (estado === "fechado" || !currentUser()) return null;
  const restam = LIMITE - texto.length;

  return (
    <section className="cm-secao" aria-label="Comentários">
      <header className="cm-topo">
        <h3>Comentários</h3>
        {total > 0 && <span className="cm-total">{total}</span>}
      </header>

      <form className={`cm-escrever${texto ? " com-texto" : ""}`} onSubmit={publicar}>
        <Rosto nome={eu.name || currentUser()?.name || ""} avatar={eu.avatar} />
        <div className="cm-escrever-caixa">
          <textarea ref={campo} rows={1} maxLength={LIMITE} value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder={titulo ? `O que você achou de ${titulo}?` : "Escreva um comentário…"} aria-label="Escreva um comentário"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void publicar(e); }} />
          <div className="cm-escrever-acoes">
            <label className="cm-spoiler-chave">
              <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />
              <span className="cm-chave" aria-hidden="true"><i /></span>
              Tem spoiler
            </label>
            {restam < 150 && <small className={`cm-restam${restam < 0 ? " estourou" : ""}`}>{restam}</small>}
            <button type="submit" className="cm-publicar" disabled={!texto.trim() || enviando}>{enviando ? "Publicando…" : "Publicar"}</button>
          </div>
        </div>
      </form>
      {aviso && <p className="cm-aviso" role="alert">{aviso}</p>}

      {estado === "carregando" && (
        <ul className="cm-lista" aria-busy="true">
          {[0, 1].map((i) => <li key={i} className="cm-item cm-esqueleto"><span className="cm-rosto" /><div><i /><i /></div></li>)}
        </ul>
      )}
      {estado === "erro" && <p className="cm-vazio">Não deu para carregar os comentários agora.</p>}
      {estado === "pronto" && lista.length === 0 && <p className="cm-vazio">Ninguém comentou ainda. Seja o primeiro!</p>}
      {lista.length > 0 && (
        <ul className="cm-lista">
          {lista.map((c) => {
            const escondido = c.spoiler && !abertos.has(c.id);
            return (
              <li key={c.id} className={`cm-item${c.mine ? " meu" : ""}`}>
                <Rosto nome={c.author} avatar={c.avatar} />
                <div className="cm-corpo">
                  <div className="cm-cabeca">
                    <strong>{c.author}</strong>
                    {c.mine && <span className="cm-voce">você</span>}
                    <time dateTime={new Date(c.createdAt).toISOString()} title={new Date(c.createdAt).toLocaleString("pt-BR")}>{haQuanto(c.createdAt)}</time>
                    {c.canDelete && (
                      <button type="button" className="cm-apagar" onClick={() => void apagar(c)} aria-label="Apagar comentário" title="Apagar">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
                      </button>
                    )}
                  </div>
                  {escondido ? (
                    <button type="button" className="cm-texto cm-spoiler" onClick={() => setAbertos((s) => new Set(s).add(c.id))}>
                      <span aria-hidden="true">{c.text}</span>
                      <em>Contém spoiler · mostrar</em>
                    </button>
                  ) : (
                    <p className="cm-texto">{c.text}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {mais && <button type="button" className="cm-ver-mais" onClick={() => void verMais()}>Ver mais comentários</button>}
    </section>
  );
}

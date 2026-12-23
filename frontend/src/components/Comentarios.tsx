/**
 * Os comentários embaixo de um filme ou série: escrever (com aviso de
 * spoiler), ler os mais novos primeiro, ver mais e apagar os próprios.
 * Perfis Kids não veem a seção (o servidor responde disabled).
 *
 * Quem escreve só mexe no campo: o texto fica no Escrever, e cada comentário
 * da lista só é refeito quando ele muda. O que foi publicado aparece na hora e
 * vai para o servidor por trás.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, currentUser, del, enc, errorMessage, get, post } from "../api";
import { NO_DEDO } from "./tela";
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

/** O campo cresce sozinho com o texto (CSS); onde o navegador não sabe, medimos. */
const CRESCE_SOZINHO = typeof CSS !== "undefined" && !!CSS.supports?.("field-sizing", "content");

/** Onde se escreve. Digitar aqui não refaz a lista nem a ficha. */
const Escrever = memo(function Escrever({ titulo, nome, avatar, aoPublicar }: {
  titulo?: string; nome: string; avatar: string; aoPublicar: (texto: string, spoiler: boolean) => void;
}) {
  const [texto, setTexto] = useState("");
  const [spoiler, setSpoiler] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const c = campo.current;
    if (!c || CRESCE_SOZINHO) return;
    c.style.height = "auto";
    c.style.height = `${Math.min(c.scrollHeight, 220)}px`;
  }, [texto]);
  const restam = LIMITE - texto.length;
  const publicar = () => {
    const t = texto.trim();
    if (!t) return;
    aoPublicar(t, spoiler);
    setTexto("");
    setSpoiler(false);
    if (NO_DEDO) campo.current?.blur(); // guarda o teclado, para ver o que foi publicado
  };
  return (
    <form className={`cm-escrever${texto ? " com-texto" : ""}`} onSubmit={(e) => { e.preventDefault(); publicar(); }}>
      <Rosto nome={nome} avatar={avatar} />
      <div className="cm-escrever-caixa">
        <textarea ref={campo} rows={1} maxLength={LIMITE} value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder={titulo ? `O que você achou de ${titulo}?` : "Escreva um comentário…"} aria-label="Escreva um comentário"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); publicar(); } }} />
        <div className="cm-escrever-acoes">
          <label className="cm-spoiler-chave">
            <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />
            <span className="cm-chave" aria-hidden="true"><i /></span>
            Tem spoiler
          </label>
          {restam < 150 && <small className={`cm-restam${restam < 0 ? " estourou" : ""}`}>{restam}</small>}
          <button type="submit" className="cm-publicar" disabled={!texto.trim()}>Publicar</button>
        </div>
      </div>
    </form>
  );
});

/** Publicado aqui e ainda a caminho do servidor (id negativo). */
type NaLista = Comentario & { situacao?: "enviando" | "falhou"; motivo?: string; /** Para a linha não ser refeita quando o servidor dá o id. */ chave?: number };

const Item = memo(function Item({ c, aoApagar, aoTentar }: { c: NaLista; aoApagar: (c: NaLista) => void; aoTentar: (c: NaLista) => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <li className={`cm-item${c.mine ? " meu" : ""}${c.situacao ? ` ${c.situacao}` : ""}`}>
      <Rosto nome={c.author} avatar={c.avatar} />
      <div className="cm-corpo">
        <div className="cm-cabeca">
          <strong>{c.author}</strong>
          {c.mine && <span className="cm-voce">você</span>}
          {c.situacao === "enviando" ? <time>enviando…</time>
            : <time dateTime={new Date(c.createdAt).toISOString()} title={new Date(c.createdAt).toLocaleString("pt-BR")}>{haQuanto(c.createdAt)}</time>}
          {c.canDelete && c.situacao !== "enviando" && (
            <button type="button" className="cm-apagar" onClick={() => aoApagar(c)} aria-label="Apagar comentário" title="Apagar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
            </button>
          )}
        </div>
        {c.spoiler && !aberto ? (
          <button type="button" className="cm-texto cm-spoiler" onClick={() => setAberto(true)}>
            <span aria-hidden="true">{c.text}</span>
            <em>Contém spoiler · mostrar</em>
          </button>
        ) : (
          <p className="cm-texto">{c.text}</p>
        )}
        {c.situacao === "falhou" && (
          <p className="cm-falhou" role="alert">{c.motivo || "Não foi publicado."} <button type="button" onClick={() => aoTentar(c)}>Tentar de novo</button></p>
        )}
      </div>
    </li>
  );
});

let provisorio = 0;

export function Comentarios({ type, id, titulo }: { type: string; id: string; titulo?: string }) {
  useSyncExternalStore(assinarPerfis, versaoDosPerfis);
  const eu = ativo();
  const nome = eu.name || currentUser()?.name || "";
  const [lista, setLista] = useState<NaLista[]>([]);
  const [total, setTotal] = useState(0);
  const [mais, setMais] = useState(false);
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro" | "fechado">("carregando");
  const [aviso, setAviso] = useState<string | null>(null);
  /** O que acabou de ser publicado: vem para dentro da tela, se ficou embaixo dela. */
  const [novo, setNovo] = useState(0);
  const itens = useRef<HTMLUListElement>(null);
  useEffect(() => { if (novo) itens.current?.firstElementChild?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [novo]);
  const base = `/api/comments/${enc(type)}/${enc(id)}`;
  /** O título que está na tela: a resposta de outro não entra nesta lista. */
  const atual = useRef(base);
  atual.current = base;

  useEffect(() => {
    let vivo = true;
    setEstado("carregando");
    setLista([]);
    get<ComentariosResponse>(base)
      .then((r) => {
        if (!vivo) return;
        if (r.disabled) { setEstado("fechado"); return; }
        // Publicou antes de a lista chegar: o comentário continua no alto.
        setLista((l) => [...l.filter((x) => !r.comments.some((c) => c.id === x.id)), ...r.comments]);
        setTotal(r.total);
        setMais(r.hasMore);
        setEstado("pronto");
      })
      .catch(() => vivo && setEstado("erro"));
    return () => { vivo = false; };
  }, [base]);

  const verMais = async () => {
    const ultimo = lista.filter((c) => c.id > 0).pop();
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

  // Um de cada vez, na ordem em que foram escritos. O servidor pede uns segundos
  // entre um comentário e outro: quem espera somos nós, não a pessoa.
  const fila = useRef<Promise<void>>(Promise.resolve());
  const enviar = useCallback((c: NaLista) => {
    const trocar = (f: (x: NaLista) => NaLista) => { if (atual.current === base) setLista((l) => l.map((x) => (x.id === c.id ? f(x) : x))); };
    fila.current = fila.current.then(async () => {
      for (let vez = 0; ; vez++) {
        try {
          const r = await post<{ comment: Comentario }>(base, { text: c.text, spoiler: c.spoiler });
          trocar(() => ({ ...r.comment, chave: c.id }));
          if (atual.current === base) setTotal((n) => n + 1);
          return;
        } catch (e) {
          if (e instanceof ApiError && e.status === 429 && vez < 4) {
            await new Promise((ok) => window.setTimeout(ok, 2000));
            continue;
          }
          trocar((x) => ({ ...x, situacao: "falhou", motivo: errorMessage(e) }));
          return;
        }
      }
    });
  }, [base]);

  const publicar = useCallback((text: string, spoiler: boolean) => {
    const c: NaLista = { id: --provisorio, author: nome || "Você", avatar: eu.avatar, text, spoiler, createdAt: Date.now(), mine: true, canDelete: true, situacao: "enviando" };
    setAviso(null);
    setLista((l) => [c, ...l]);
    setNovo(c.id);
    enviar(c);
  }, [enviar, nome, eu.avatar]);

  const tentar = useCallback((c: NaLista) => {
    setLista((l) => l.map((x) => (x.id === c.id ? { ...x, situacao: "enviando" } : x)));
    enviar(c);
  }, [enviar]);

  const apagar = useCallback(async (c: NaLista) => {
    if (c.id < 0) { setLista((l) => l.filter((x) => x.id !== c.id)); return; } // nem chegou ao servidor
    if (!(await confirmar({ titulo: "Apagar este comentário?", ok: "Apagar", perigo: true }))) return;
    try {
      await del(`/api/comments/${c.id}`);
      setLista((l) => l.filter((x) => x.id !== c.id));
      setTotal((n) => Math.max(0, n - 1));
    } catch (err) {
      setAviso(errorMessage(err));
    }
  }, []);
  const apagarItem = useCallback((c: NaLista) => void apagar(c), [apagar]);

  if (estado === "fechado" || !currentUser()) return null;

  return (
    <section className="cm-secao" aria-label="Comentários">
      <header className="cm-topo">
        <h3>Comentários</h3>
        {total > 0 && <span className="cm-total">{total}</span>}
      </header>

      <Escrever key={base} titulo={titulo} nome={nome} avatar={eu.avatar} aoPublicar={publicar} />
      {aviso && <p className="cm-aviso" role="alert">{aviso}</p>}

      {estado === "carregando" && (
        <ul className="cm-lista" aria-busy="true">
          {[0, 1].map((i) => <li key={i} className="cm-item cm-esqueleto"><span className="cm-rosto" /><div><i /><i /></div></li>)}
        </ul>
      )}
      {estado === "erro" && <p className="cm-vazio">Não deu para carregar os comentários agora.</p>}
      {estado === "pronto" && lista.length === 0 && <p className="cm-vazio">Ninguém comentou ainda. Seja o primeiro!</p>}
      {lista.length > 0 && (
        <ul ref={itens} className="cm-lista">
          {lista.map((c) => <Item key={c.chave ?? c.id} c={c} aoApagar={apagarItem} aoTentar={tentar} />)}
        </ul>
      )}
      {mais && <button type="button" className="cm-ver-mais" onClick={() => void verMais()}>Ver mais comentários</button>}
    </section>
  );
}

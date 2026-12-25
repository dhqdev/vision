/** Peças do painel do super admin (trazidas do Ovion): ícones, avisos, perguntas, janelas e tabelas. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ApiError } from "../api";
import { UA_OUTRAS } from "../tv/tv";

const IC = {
  width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9,
  strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
};
export const Icone = {
  painel: <svg {...IC}><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></svg>,
  monitoramento: <svg {...IC}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>,
  telegram: <svg {...IC}><path d="m21 3-7.2 18-4.1-7.1L3 10.1 21 3Z" /><path d="m9.7 13.9 4.4-4.4" /></svg>,
  mensagens: <svg {...IC}><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.3 9.3 0 0 1-3.9-.8L3 20.5l1.4-4.3A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" /></svg>,
  usuarios: <svg {...IC}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></svg>,
  pagamentos: <svg {...IC}><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6.5 15h4" /></svg>,
  planos: <svg {...IC}><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.5" /></svg>,
  assistindo: <svg {...IC}><rect x="2" y="4" width="20" height="14" rx="2.5" /><path d="m10 8.5 4.5 2.5-4.5 2.5z" /><path d="M8 21h8" /></svg>,
  acessos: <svg {...IC}><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>,
  erros: <svg {...IC}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></svg>,
  addons: <svg {...IC}><path d="M9 4.5a2 2 0 1 1 4 0V6h3.5A1.5 1.5 0 0 1 18 7.5V11h1.5a2 2 0 1 1 0 4H18v3.5a1.5 1.5 0 0 1-1.5 1.5H13v-1.5a2 2 0 1 0-4 0V20H5.5A1.5 1.5 0 0 1 4 18.5V15h1.5a2 2 0 1 0 0-4H4V7.5A1.5 1.5 0 0 1 5.5 6H9Z" /></svg>,
  mais: <svg {...IC}><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>,
  app: <svg {...IC}><rect x="2" y="4" width="20" height="14" rx="2.5" /><path d="m10 8.5 4.5 2.5-4.5 2.5z" /><path d="M8 21h8" /></svg>,
  recolher: <svg {...IC}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16M15.5 10 13.5 12l2 2" /></svg>,
  sair: <svg {...IC}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="m10 17-5-5 5-5M5 12h11" /></svg>,
  voltar: <svg {...IC}><path d="m15 18-6-6 6-6" /></svg>,
  seta: <svg {...IC}><path d="m9 18 6-6-6-6" /></svg>,
  entrarComo: <svg {...IC}><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="m9 17 5-5-5-5M14 12H3" /></svg>,
  pausar: <svg {...IC}><circle cx="12" cy="12" r="9" /><path d="M10 9v6M14 9v6" /></svg>,
  reativar: <svg {...IC}><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5z" /></svg>,
  atualizacoes: <svg {...IC}><path d="M12 3.5v11m0 0-4.2-4.2M12 14.5l4.2-4.2" /><path d="M4.5 15.5v2.5A2 2 0 0 0 6.5 20h11a2 2 0 0 0 2-2v-2.5" /></svg>,
  apagar: <svg {...IC}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>,
};

/**
 * Caixa das tabelas: mostra a tabela só quando ela cabe inteira na largura (sem rolar para o lado).
 * Quando não cabe (iPad, notebook pequeno, celular, coluna estreita do resumo), cada linha vira uma ficha.
 */
export function Rolagem({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const largura = useRef(-1);
  const medir = useCallback((forcar?: boolean) => {
    const el = ref.current;
    const t = el?.querySelector("table");
    if (!el || !t) return;
    const w = el.clientWidth;
    if (!forcar && w === largura.current) return;
    largura.current = w;
    el.classList.remove("empilhada");
    el.classList.add("medindo");
    const precisa = t.offsetWidth;
    el.classList.remove("medindo");
    el.classList.toggle("empilhada", precisa > w + 1);
  }, []);
  // A cada mudança dos dados confere de novo (uma linha nova pode ser mais larga).
  useLayoutEffect(() => {
    medir(true);
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => medir());
    ro.observe(el);
    void document.fonts?.ready.then(() => medir(true));
    return () => ro.disconnect();
  }, [medir]);
  return <div ref={ref} className="adm-rolagem">{children}</div>;
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : "Não deu certo");

/* ───────────── avisos ───────────── */

export let avisar: (texto: string, erro?: boolean) => void = () => undefined;

export function Avisos() {
  const [lista, setLista] = useState<{ id: number; texto: string; erro: boolean }[]>([]);
  useEffect(() => {
    avisar = (texto, erro = false) => {
      const id = Date.now() + Math.random();
      setLista((l) => [...l, { id, texto, erro }]);
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== id)), 3800);
    };
    return () => {
      avisar = () => undefined;
    };
  }, []);
  return (
    <div className="adm-avisos" role="status" aria-live="polite">
      {lista.map((a) => (
        <div key={a.id} className={`adm-aviso ${a.erro ? "erro" : ""}`}>{a.texto}</div>
      ))}
    </div>
  );
}

/** O passe da verificação em duas etapas venceu no meio do uso: o portão pede o código de novo. */
export const EVENTO_2FA = "vision-adm-2fa";

export async function tentar<T>(f: () => Promise<T>, ok?: string): Promise<T | undefined> {
  try {
    const r = await f();
    if (ok) avisar(ok);
    return r;
  } catch (e) {
    if (e instanceof ApiError && e.status === 403 && (e.code === "2fa" || e.code === "2fa_setup")) {
      window.dispatchEvent(new Event(EVENTO_2FA));
      return undefined;
    }
    avisar(msg(e), true);
    return undefined;
  }
}

/* ───────────── perguntas (no lugar do confirm/prompt do navegador) ─────────────
 * O confirm() e o prompt() nativos somem no app instalado na tela de início e em
 * alguns navegadores de celular: o botão parecia não fazer nada. Aqui a pergunta
 * é uma janela do próprio painel. */

interface Pergunta { titulo: string; texto?: string; ok?: string; perigo?: boolean; campo?: { rotulo: string; valor: string; numero?: boolean; senha?: boolean } }
let perguntar: (p: Pergunta) => Promise<string | null> = async (p) => {
  if (p.campo) return window.prompt(p.texto || p.titulo, p.campo.valor);
  return window.confirm(p.texto ? `${p.titulo}\n\n${p.texto}` : p.titulo) ? "" : null;
};
/** Sim ou não (true = confirmou). */
export const confirmar = async (titulo: string, texto?: string, o: { ok?: string; perigo?: boolean } = {}) =>
  (await perguntar({ titulo, texto, ...o })) !== null;
/** Pede um valor (null = desistiu). */
export const pedir = (titulo: string, campo: Pergunta["campo"], o: { texto?: string; ok?: string; perigo?: boolean } = {}) =>
  perguntar({ titulo, campo, ...o });

export function Perguntas() {
  const [atual, setAtual] = useState<(Pergunta & { responder: (v: string | null) => void }) | null>(null);
  const [valor, setValor] = useState("");
  useEffect(() => {
    const antes = perguntar;
    perguntar = (p) =>
      new Promise((responder) => {
        setValor(p.campo?.valor ?? "");
        setAtual({ ...p, responder });
      });
    return () => {
      perguntar = antes;
    };
  }, []);
  if (!atual) return null;
  const fim = (v: string | null) => {
    atual.responder(v);
    setAtual(null);
  };
  return (
    <Modal titulo={atual.titulo} aoFechar={() => fim(null)} pequeno>
      <form className="adm-form" onSubmit={(e) => { e.preventDefault(); fim(atual.campo ? valor : ""); }}>
        {atual.texto && <p className="adm-pergunta-texto">{atual.texto}</p>}
        {atual.campo && (
          <Campo rotulo={atual.campo.rotulo}>
            <input autoFocus required inputMode={atual.campo.numero ? "numeric" : undefined}
              type={atual.campo.senha ? "password" : atual.campo.numero ? "number" : "text"}
              autoComplete={atual.campo.senha ? "new-password" : "off"}
              value={valor} onChange={(e) => setValor(e.target.value)} />
          </Campo>
        )}
        <div className="adm-acoes">
          <button type="button" className="adm-secundario" onClick={() => fim(null)}>Voltar</button>
          <button className={`adm-primario ${atual.perigo ? "perigo" : ""}`} autoFocus={!atual.campo}>{atual.ok ?? "Confirmar"}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ───────────── janelas ───────────── */

/* Janelas abertas, da de baixo para a de cima: o Esc fecha só a de cima e a
 * página atrás fica parada enquanto houver alguma aberta. */
const pilha: number[] = [];
let travaY = 0;

/** Trava a rolagem da página atrás da janela (no iPhone o overflow sozinho não segura). */
function travarRolagem(travar: boolean) {
  const b = document.body, h = document.documentElement;
  if (travar) {
    travaY = window.scrollY;
    h.classList.add("adm-travado");
    Object.assign(b.style, { position: "fixed", top: `-${travaY}px`, left: "0", right: "0", width: "100%" });
  } else {
    h.classList.remove("adm-travado");
    Object.assign(b.style, { position: "", top: "", left: "", right: "", width: "" });
    window.scrollTo(0, travaY);
  }
}

export function Modal({ titulo, aoFechar, children, largo, pequeno }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean; pequeno?: boolean }) {
  const [id] = useState(() => Date.now() + Math.random());
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    pilha.push(id);
    if (pilha.length === 1) travarRolagem(true);
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pilha[pilha.length - 1] === id) fechar.current();
    };
    window.addEventListener("keydown", tecla);
    return () => {
      window.removeEventListener("keydown", tecla);
      const i = pilha.indexOf(id);
      if (i >= 0) pilha.splice(i, 1);
      if (pilha.length === 0) travarRolagem(false);
    };
  }, [id]);
  // Vai direto para a raiz do painel: dentro de um bloco animado a janela
  // ficaria presa a ele (cortada e fora do lugar no celular).
  const destino = document.querySelector(".adm") ?? document.body;
  return createPortal(
    <div className="adm-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div className={`adm-modal ${largo ? "largo" : ""} ${pequeno ? "pequeno" : ""}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <header>
          <h2>{titulo}</h2>
          <button type="button" className="adm-x" onClick={aoFechar} aria-label="Fechar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="adm-modal-corpo">{children}</div>
      </div>
    </div>,
    destino,
  );
}

/** Rótulo + campo. `grupo`: vários botões dentro (um <label> mandaria o toque no rótulo para o primeiro botão). */
export function Campo({ rotulo, children, grupo }: { rotulo: string; children: ReactNode; grupo?: boolean }) {
  if (grupo) return <div className="adm-campo" role="group" aria-label={rotulo}><span>{rotulo}</span>{children}</div>;
  return <label className="adm-campo"><span>{rotulo}</span>{children}</label>;
}

export function Vazio({ texto }: { texto: string }) {
  return <div className="adm-vazio">{texto}</div>;
}

export function CabecaBloco({ titulo, sub, children }: { titulo: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="adm-bloco-cabeca">
      <div>
        <h3>{titulo}</h3>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

/** Esqueleto de linhas enquanto carrega. */
export function Carregando({ linhas = 6 }: { linhas?: number }) {
  return (
    <div className="adm-esqueleto" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: linhas }, (_, i) => <i key={i} style={{ animationDelay: `${i * 60}ms` }} />)}
    </div>
  );
}

/** Esqueleto de um bloco (gráfico) enquanto carrega. */
export function CarregandoBloco() {
  return <div className="adm-bloco adm-esqueleto-bloco" aria-busy="true" />;
}

/* ───────────── aparelhos e motivos ───────────── */

/** "Chrome no Windows", "Safari no iPhone"... a partir do User-Agent. */
export function aparelho(ua: string): string {
  if (!ua) return "—";
  const so = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android" : "Android TV/tablet")
    : /Tizen/i.test(ua) ? "TV Samsung" : /Web0S|webOS|NetCast/i.test(ua) ? "TV LG" : UA_OUTRAS.test(ua) ? "Smart TV" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac"
    : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : "";
  const nav = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox"
    : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : /curl|Go-http|python/i.test(ua) ? "Programa" : "";
  if (/VisionTV/.test(ua)) return `Vision na ${/^Android/.test(so) ? "Android TV" : so || "TV"}`; // o app instalado na TV
  if (/TV/.test(so) && so !== "Android TV/tablet") return so;
  if (nav && so) return `${nav} no ${so}`;
  return nav || so || ua.slice(0, 40);
}

const MOTIVOS: Record<string, string> = {
  codigo_tv: "Código da TV", senha_errada: "Senha errada", conta_inexistente: "Sem conta", conta_bloqueada: "Conta suspensa", email_invalido: "E-mail inválido",
  "2fa_errado": "Código 2FA errado", cadastro: "Cadastro",
};

export function motivo(reason?: string, ok?: boolean): string {
  if (!reason) return ok ? "Entrou" : "Recusado";
  if (reason.startsWith("entrou_como:")) return `Super admin entrou (${reason.slice(12)})`;
  return MOTIVOS[reason] ?? reason;
}

export const inteiro = (v: number) => Math.round(v).toLocaleString("pt-BR");
export const horasCurto = (s: number) => (s >= 3600 ? `${(s / 3600).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h` : `${Math.round(s / 60)} min`);

const NOME_FONTE: Record<string, string> = { torrent: "Torrent", http: "Link direto", hls: "HLS", telegram: "Telegram", transcode: "Convertido", proxy: "Proxy", outro: "Outro" };
export const nomeFonte = (s: string) => NOME_FONTE[s] ?? s;

const NOME_TIPO: Record<string, string> = { movie: "Filme", series: "Série", tv: "TV", channel: "Canal", anime: "Anime" };
export const nomeTipo = (t: string) => NOME_TIPO[t] ?? t;

/** Temporada e episódio de um id "tt123:2:5". */
export function episodio(videoId?: string): string {
  const p = (videoId ?? "").split(":");
  if (p.length >= 3 && /^\d+$/.test(p[p.length - 2]) && /^\d+$/.test(p[p.length - 1])) return `T${p[p.length - 2]}E${p[p.length - 1]}`;
  return "";
}

/** Botão de recarregar os dados da tela (o ícone gira enquanto busca). "Atualizar" fica só para a versão do Vision. */
export function Recarregar({ aoClicar }: { aoClicar: () => unknown }) {
  const [girando, setGirando] = useState(false);
  return (
    <button type="button" className="adm-secundario adm-recarregar" aria-busy={girando} disabled={girando}
      onClick={async () => {
        setGirando(true);
        try {
          await aoClicar();
        } finally {
          window.setTimeout(() => setGirando(false), 450);
        }
      }}>
      <svg {...IC} width={16} height={16} className={girando ? "girando" : undefined}><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
      Recarregar
    </button>
  );
}

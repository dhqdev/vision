/**
 * A barra de busca de todas as abas (trazida do Ovion): um campo de verdade,
 * que busca no lugar. Ao tocar, ela cresce e ocupa a linha inteira em que
 * está; os resultados aparecem num painel logo abaixo. Tocar fora, Esc ou o ×
 * fecham. A busca é a mesma do Vision: GET /api/search em todos os add-ons.
 *
 * `topo`: compacta, na barra do topo do notebook e do tablet.
 * `tela`: larga, no alto das abas do celular.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { del, enc, get, post } from "../../api";
import { navigate, withQuery } from "../../router";
import type { CatalogRow, MetaPreview } from "../../types";
import { abrirTitulo } from "../../lib/abrir";
import { generoDaBusca, generosQueComecamCom, rotaDoGenero, titulosDoGenero } from "../../lib/porGenero";
import { ordenarPorRelevancia } from "../../lib/relevancia";
import { GENEROS, type Genero } from "../../onboarding/generos";
import { CartaoCapa, Fileira } from "../Cartoes";
import { EsqueletoFileiras } from "../Carregando";
import { poucoMovimento } from "../tela";
import "../../styles/busca.css";

/** O que some quando a busca abre: a linha (ou o topo) em que a barra está. */
const CONTEINER = ".barra-topo, .inicio-topo, .tela-miolo, .tela";

function animarCampo(el: HTMLElement, antes: DOMRect, duracao: number): Animation | null {
  if (poucoMovimento() || typeof el.animate !== "function") return null;
  el.getAnimations().forEach((a) => a.cancel());
  const agora = el.getBoundingClientRect();
  if (Math.abs(agora.width - antes.width) < 4 || agora.height === 0) return null;
  return el.animate([
    { width: `${antes.width}px`, transform: `translateX(${antes.left - agora.left}px)` },
    { width: `${agora.width}px`, transform: "translateX(0)" },
  ], { duration: duracao, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
}

export function BuscaUniversal({ variante = "tela", texto = "Buscar filmes, séries, animes…" }: {
  variante?: "topo" | "tela"; texto?: string;
}) {
  const [aberta, setAberta] = useState(false);
  const [termo, setTermo] = useState("");
  const [topoPainel, setTopoPainel] = useState(0);
  const lugar = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const painel = useRef<HTMLDivElement>(null);

  const fechar = useCallback(() => {
    setAberta(false);
    setTermo("");
    campo.current?.blur();
  }, []);

  useLayoutEffect(() => {
    if (!aberta) return;
    const el = lugar.current;
    const pai = el?.closest(CONTEINER) ?? null;
    const antes = el?.getBoundingClientRect();
    pai?.classList.remove("busca-fechando");
    pai?.classList.add("buscando");
    document.documentElement.classList.add("busca-aberta");
    if (el && antes) animarCampo(el, antes, 520);
    const caixa = lugar.current?.closest<HTMLElement>(".barra-topo, .inicio-topo") ?? lugar.current;
    const folga = caixa === lugar.current ? 10 : caixa?.classList.contains("barra-topo") ? 8 : 0;
    const medir = () => {
      const r = caixa?.getBoundingClientRect();
      if (r) setTopoPainel(Math.max(0, Math.round(r.bottom + folga)));
    };
    medir();
    window.addEventListener("resize", medir);
    return () => {
      const largo = el?.getBoundingClientRect();
      pai?.classList.remove("buscando");
      document.documentElement.classList.remove("busca-aberta");
      window.removeEventListener("resize", medir);
      const volta = el && largo && pai ? animarCampo(el, largo, 380) : null;
      if (volta && pai) {
        pai.classList.add("busca-fechando");
        volta.finished.catch(() => undefined).finally(() => {
          pai.classList.remove("busca-fechando");
          window.dispatchEvent(new Event("resize"));
        });
      } else {
        window.dispatchEvent(new Event("resize"));
      }
    };
  }, [aberta]);

  useEffect(() => {
    if (!aberta) return;
    const fora = (e: PointerEvent) => {
      const alvo = e.target as Node | null;
      if (!alvo || lugar.current?.contains(alvo) || painel.current?.contains(alvo)) return;
      fechar();
    };
    const noFundo = (e: MouseEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && painel.current?.contains(alvo) && alvo.closest(".busca-painel, .busca-painel-miolo, .busca-miolo") === alvo) fechar();
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); fechar(); } };
    document.addEventListener("pointerdown", fora, true);
    document.addEventListener("click", noFundo, true);
    window.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fora, true);
      document.removeEventListener("click", noFundo, true);
      window.removeEventListener("keydown", tecla);
    };
  }, [aberta, fechar]);

  // iPad/celular: com a busca aberta, só o painel de resultados rola.
  useEffect(() => {
    if (!aberta) return;
    const x0 = window.scrollX;
    const y0 = window.scrollY;
    let xDedo = 0;
    let yDedo = 0;
    const aoTocar = (e: TouchEvent) => { xDedo = e.touches[0]?.clientX ?? 0; yDedo = e.touches[0]?.clientY ?? 0; };
    const aoArrastar = (e: TouchEvent) => {
      if (!e.cancelable || e.touches.length > 1) return;
      const caixa = painel.current;
      const alvo = e.target as Node | null;
      const x = e.touches[0]?.clientX ?? xDedo;
      const y = e.touches[0]?.clientY ?? yDedo;
      const deLado = Math.abs(x - xDedo) > Math.abs(y - yDedo);
      const descendo = y > yDedo;
      xDedo = x;
      yDedo = y;
      if (caixa && alvo && caixa.contains(alvo)) {
        if (deLado) return;
        const max = caixa.scrollHeight - caixa.clientHeight;
        if (max > 1 && !(descendo && caixa.scrollTop <= 0) && !(!descendo && caixa.scrollTop >= max - 1)) return;
      }
      e.preventDefault();
    };
    const aoRolar = () => { if (window.scrollY !== y0 || window.scrollX !== x0) window.scrollTo(x0, y0); };
    document.addEventListener("touchstart", aoTocar, { passive: true });
    document.addEventListener("touchmove", aoArrastar, { passive: false });
    window.addEventListener("scroll", aoRolar, { passive: true });
    return () => {
      document.removeEventListener("touchstart", aoTocar);
      document.removeEventListener("touchmove", aoArrastar);
      window.removeEventListener("scroll", aoRolar);
    };
  }, [aberta]);

  // Trocou de tela (escolheu um resultado, voltou): fecha.
  useEffect(() => {
    if (!aberta) return;
    window.addEventListener("hashchange", fechar);
    return () => window.removeEventListener("hashchange", fechar);
  }, [aberta, fechar]);

  // No notebook, "/" abre a busca de qualquer aba (fora de campos de texto).
  useEffect(() => {
    if (variante !== "topo") return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
      e.preventDefault();
      campo.current?.focus();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [variante]);

  return (
    <div ref={lugar} className={`busca-universal-lugar bu-${variante}${aberta ? " aberta" : ""}`}>
      <label className={`busca-universal bu-${variante}${aberta ? " aberta" : ""}`} title={variante === "topo" && !aberta ? "Buscar (atalho: /)" : undefined}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <input
          ref={campo}
          type="search"
          className="busca-universal-campo"
          value={termo}
          placeholder={texto}
          aria-label="Buscar em todos os add-ons"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onFocus={() => setAberta(true)}
          onChange={(e) => { setTermo(e.target.value); if (!aberta) setAberta(true); }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const t = termo.trim();
            (e.currentTarget as HTMLInputElement).blur();
            // Enter: a tela de busca completa, com todas as fileiras de cada add-on.
            if (t) { fechar(); navigate(withQuery("/search", { q: t })); }
          }}
        />
        {variante === "topo" && !aberta && <kbd aria-hidden="true">/</kbd>}
        {aberta && (
          <button
            type="button"
            className="busca-universal-fechar"
            aria-label="Fechar a busca"
            onPointerDown={(e) => e.preventDefault()}
            onClick={(e) => { e.preventDefault(); fechar(); }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </label>

      {aberta && createPortal(
        <div ref={painel} className={`busca-painel bp-${variante}`} style={{ top: topoPainel }} role="region" aria-label="Resultados da busca">
          <div className="busca-painel-miolo">
            <ResultadosBusca termo={termo} aoTrocarTermo={setTermo} aoEscolher={fechar} />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/* ───────────── resultados ───────────── */

const ABERTOS = "vision.busca.abertos";
type Aberto = Pick<MetaPreview, "id" | "type" | "name" | "poster" | "posterShape" | "releaseInfo">;
const lerAbertos = (): Aberto[] => {
  try { const l = JSON.parse(localStorage.getItem(ABERTOS) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
};

const PLURAL: Record<string, string> = { movie: "Filmes", series: "Séries", anime: "Animes", channel: "Canais", tv: "TV" };
const tituloDoTipo = (t: string) => PLURAL[t] ?? t.charAt(0).toUpperCase() + t.slice(1);

interface Resposta { rows: CatalogRow[]; merged: MetaPreview[] }

/** Os resultados enquanto se digita (sem gravar no histórico); sem termo, o que foi buscado e aberto por último. */
export function ResultadosBusca({ termo, aoTrocarTermo, aoEscolher }: {
  termo: string; aoTrocarTermo: (t: string) => void; aoEscolher?: () => void;
}) {
  const t = termo.trim();
  const [recentes, setRecentes] = useState<string[]>([]);
  const [abertos, setAbertos] = useState<Aberto[]>(lerAbertos);
  const [resposta, setResposta] = useState<{ q: string; r: Resposta } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const salvo = useRef("");

  useEffect(() => {
    void get<{ history: string[] }>("/api/search/history").then((r) => setRecentes(r.history ?? [])).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (t.length < 2) return;
    let vivo = true;
    setErro(null);
    const espera = window.setTimeout(() => {
      get<Resposta>(`/api/search?q=${enc(t)}&save=false`)
        .then((r) => { if (vivo) setResposta({ q: t, r }); })
        .catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : "Não consegui buscar agora"); });
    }, 380);
    return () => { vivo = false; window.clearTimeout(espera); };
  }, [t]);

  const guardar = useCallback((q: string) => {
    if (q.length < 2 || salvo.current === q.toLowerCase()) return;
    salvo.current = q.toLowerCase();
    void post("/api/search/history", { q }).catch(() => undefined);
    setRecentes((l) => [q, ...l.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 20));
  }, []);

  // Digitou um gênero ("terror", "filmes de comédia"): os títulos dele vêm primeiro.
  const generoBuscado = useMemo(() => generoDaBusca(t), [t]);
  const chaveGenero = generoBuscado ? `${generoBuscado.genero.id}:${generoBuscado.tipos.join(",")}` : "";
  const [doGenero, setDoGenero] = useState<{ chave: string; itens: MetaPreview[] } | null>(null);
  useEffect(() => {
    if (!generoBuscado) return;
    let vivo = true;
    void titulosDoGenero(generoBuscado.genero, generoBuscado.tipos)
      .then((itens) => { if (vivo) setDoGenero({ chave: chaveGenero, itens }); })
      .catch(() => { if (vivo) setDoGenero({ chave: chaveGenero, itens: [] }); });
    return () => { vivo = false; };
  }, [chaveGenero]); // eslint-disable-line react-hooks/exhaustive-deps
  const itensDoGenero = generoBuscado && doGenero?.chave === chaveGenero ? doGenero.itens : null;
  const sugeridos = useMemo(() => (generoBuscado ? [] : generosQueComecamCom(t)), [t, generoBuscado]);

  const atual = resposta && resposta.q === t ? resposta.r : null;
  const buscando = t.length >= 2 && !atual && !erro && !(itensDoGenero && itensDoGenero.length);
  const grupos = useMemo(() => {
    if (!atual) return [] as [string, MetaPreview[]][];
    const porTipo = new Map<string, MetaPreview[]>();
    for (const m of ordenarPorRelevancia(atual.merged ?? [], t)) {
      const l = porTipo.get(m.type) ?? [];
      l.push(m);
      porTipo.set(m.type, l);
    }
    const ordem = ["movie", "series", "anime"];
    return [...porTipo.entries()].sort((a, b) => {
      const ia = ordem.indexOf(a[0]), ib = ordem.indexOf(b[0]);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }, [atual, t]);
  const semBusca = !!atual && atual.rows.length === 0 && !itensDoGenero?.length;
  const nada = !!atual && !semBusca && grupos.length === 0 && !itensDoGenero?.length;

  // Parou de digitar e achou alguma coisa: o termo entra nas buscas recentes.
  useEffect(() => {
    if (!atual || !grupos.length || t.length < 3) return;
    const espera = window.setTimeout(() => guardar(t), 1800);
    return () => window.clearTimeout(espera);
  }, [atual, grupos.length, t, guardar]);

  const abrir = (m: MetaPreview | Aberto) => {
    if (t) guardar(t);
    const item: Aberto = { id: m.id, type: m.type, name: m.name, poster: m.poster, posterShape: m.posterShape, releaseInfo: m.releaseInfo };
    const nova = [item, ...lerAbertos().filter((x) => !(x.id === m.id && x.type === m.type))].slice(0, 12);
    try { localStorage.setItem(ABERTOS, JSON.stringify(nova)); } catch { /* armazenamento cheio */ }
    setAbertos(nova);
    aoEscolher?.();
    abrirTitulo(m);
  };

  const cartao = (m: MetaPreview | Aberto) => (
    <CartaoCapa key={`${m.type}:${m.id}`} titulo={m.name} capa={m.poster} formato={m.posterShape}
      rotulo={m.releaseInfo || tituloDoTipo(m.type).replace(/s$/, "")} aoAbrir={() => abrir(m)} />
  );

  return (
    <>
      <div className="tela-miolo busca-miolo">
        {!t && recentes.length > 0 && (
          <>
            <h2 className="grade-titulo">Buscas recentes</h2>
            <div className="pilulas">
              {recentes.slice(0, 10).map((r) => <button key={r} type="button" onClick={() => aoTrocarTermo(r)}>{r}</button>)}
              <button type="button" onClick={() => {
                void del("/api/search/history").catch(() => undefined);
                localStorage.removeItem(ABERTOS);
                setRecentes([]); setAbertos([]);
              }}>Limpar</button>
            </div>
          </>
        )}
        {!t && !recentes.length && !abertos.length && <p className="busca-dica">Busque pelo nome ou por um gênero: “terror”, “filmes de comédia”, “séries de crime”…</p>}
        {sugeridos.length > 0 && (
          <div className="busca-generos" role="group" aria-label="Gêneros">
            {sugeridos.map((g) => <ChipGenero key={g.id} g={g} aoEscolher={() => aoTrocarTermo(g.nome)} />)}
          </div>
        )}
        {t.length === 1 && <p className="busca-dica">Continue digitando…</p>}
        {erro && <div className="tela-vazio"><h2>Não deu para buscar</h2><p>{erro}</p></div>}
        {semBusca && <div className="tela-vazio"><h2>Sem busca disponível</h2><p>Nenhum add-on instalado oferece busca. Instale um em Add-ons.</p></div>}
        {nada && <div className="tela-vazio"><h2>Nada encontrado</h2><p>Nada para “{t}”. Tente outro nome.</p></div>}
      </div>
      {!t && abertos.length > 0 && <Fileira titulo="Vistos na busca">{abertos.map(cartao)}</Fileira>}
      {!t && (
        <div className="tela-miolo busca-miolo">
          <h2 className="grade-titulo">Explorar por gênero</h2>
          <GradeDeGeneros aoEscolher={(g) => aoTrocarTermo(g.nome)} />
        </div>
      )}
      {generoBuscado && itensDoGenero === null && <EsqueletoFileiras quantas={1} rotulo={`Buscando ${generoBuscado.rotulo.toLowerCase()}`} />}
      {generoBuscado && itensDoGenero && itensDoGenero.length > 0 && (
        <Fileira titulo={generoBuscado.rotulo} className="busca-fileira-genero"
          aoVerTodos={() => {
            guardar(t);
            void rotaDoGenero(generoBuscado.genero, generoBuscado.tipos[0]).then((r) => { aoEscolher?.(); navigate(r ?? withQuery("/search", { q: t })); });
          }}>
          {itensDoGenero.slice(0, 30).map(cartao)}
        </Fileira>
      )}
      {buscando && <EsqueletoFileiras quantas={2} rotulo={`Buscando “${t}” nos add-ons`} />}
      {grupos.map(([tipo, itens]) => (
        <Fileira key={tipo} titulo={tituloDoTipo(tipo)}
          aoVerTodos={() => { guardar(t); aoEscolher?.(); navigate(withQuery("/search", { q: t })); }} rotuloVerTodos="Por add-on">
          {itens.map(cartao)}
        </Fileira>
      ))}
    </>
  );
}

/* ───────────── gêneros ───────────── */

function ChipGenero({ g, aoEscolher }: { g: Genero; aoEscolher: () => void }) {
  return (
    <button type="button" className="busca-genero" onClick={aoEscolher} style={{ "--g1": g.cor[0], "--g2": g.cor[1] } as CSSProperties}>
      <i aria-hidden="true" />{g.nome}
    </button>
  );
}

/** Os gêneros em blocos coloridos: tocar busca pelo gênero. */
export function GradeDeGeneros({ aoEscolher }: { aoEscolher: (g: Genero) => void }) {
  return (
    <div className="busca-generos-grade">
      {GENEROS.filter((g) => g.id !== "kids").map((g) => (
        <button key={g.id} type="button" className="busca-genero-bloco" onClick={() => aoEscolher(g)}
          style={{ "--g1": g.cor[0], "--g2": g.cor[1] } as CSSProperties}>
          <span>{g.nome}</span>
        </button>
      ))}
    </div>
  );
}

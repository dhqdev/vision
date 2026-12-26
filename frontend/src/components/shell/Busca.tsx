/**
 * A barra de busca de todas as abas (trazida do Ovion): um campo de verdade,
 * que busca no lugar. Ao tocar, ela cresce e ocupa a linha inteira em que
 * está; os resultados aparecem num painel logo abaixo. Tocar fora, Esc ou o ×
 * fecham. Os títulos aparecem a cada letra (lib/buscar.ts).
 *
 * `topo`: compacta, na barra do topo do notebook e do tablet.
 * `tela`: larga, no alto das abas do celular.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { del, get, veFontes } from "../../api";
import { navigate, withQuery } from "../../router";
import type { MetaPreview } from "../../types";
import { abrirTitulo } from "../../lib/abrir";
import { buscaDaPessoa, esquecerBuscaGuardada, guardarBusca, IDEIAS_DE_BUSCA, porTipo, useBusca, type Pessoa } from "../../lib/buscar";
import { capaDoGenero } from "../../lib/capaDoGenero";
import { useLembrado } from "../../lib/lembrado";
import { generoDaBusca, generosQueComecamCom, rotaDoGenero, titulosDoGenero } from "../../lib/porGenero";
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
    if (pai?.classList.contains("barra-topo")) document.documentElement.classList.add("busca-no-topo");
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
      document.documentElement.classList.remove("busca-aberta", "busca-no-topo");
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
        <>
          {/* Atrás da barra: sem ele, o fundo da tela de antes (a imagem do destaque, a neve) aparecia em volta do campo. */}
          {variante === "topo" && <div className="busca-topo-fundo" style={{ height: topoPainel }} aria-hidden="true" />}
          <div ref={painel} className={`busca-painel bp-${variante}`} style={{ top: topoPainel, "--topo": `${topoPainel}px` } as CSSProperties} role="region" aria-label="Resultados da busca">
            <div className="busca-painel-miolo">
              <ResultadosBusca termo={termo} aoTrocarTermo={setTermo} aoEscolher={fechar} />
            </div>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

/* ───────────── buscas recentes ───────────── */

/**
 * O histórico de buscas do perfil: `null` até chegar. `vez`: mudou, pede de novo.
 * Tirar e limpar valem na tela na hora; o servidor é avisado por trás.
 */
export function useBuscasRecentes(vez?: unknown) {
  const [recentes, setRecentes] = useState<string[] | null>(null);
  useEffect(() => {
    let vivo = true;
    void get<{ history: string[] }>("/api/search/history").then((r) => { if (vivo) setRecentes(r.history ?? []); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [vez]);
  const guardar = useCallback((q: string) => {
    if (guardarBusca(q)) setRecentes((l) => [q, ...(l ?? []).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 20));
  }, []);
  const tirar = useCallback((q: string) => {
    esquecerBuscaGuardada();
    setRecentes((l) => l && l.filter((x) => x !== q));
    void del(withQuery("/api/search/history", { q })).catch(() => undefined);
  }, []);
  const limpar = useCallback(() => {
    esquecerBuscaGuardada();
    setRecentes([]);
    void del("/api/search/history").catch(() => undefined);
  }, []);
  return { recentes, guardar, tirar, limpar };
}

/** As últimas buscas: tocar busca de novo, o × tira só aquela. */
export function BuscasRecentes({ termos, aoEscolher, aoTirar, aoLimpar }: {
  termos: string[]; aoEscolher: (t: string) => void; aoTirar: (t: string) => void; aoLimpar: () => void;
}) {
  return (
    <section className="busca-recentes">
      <div className="busca-recentes-topo">
        <h2 className="grade-titulo">Buscas recentes</h2>
        <button type="button" className="busca-recentes-limpar" onClick={aoLimpar}>Limpar tudo</button>
      </div>
      <ul>
        {termos.map((t) => (
          <li key={t}>
            <button type="button" className="busca-recente" onClick={() => aoEscolher(t)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.4" /><path d="M3.5 3.8v4.6h4.6M12 7.5V12l3 1.8" />
              </svg>
              <span>{t}</span>
            </button>
            <button type="button" className="busca-recente-tirar" aria-label={`Tirar “${t}” das buscas recentes`} title="Tirar" onClick={() => aoTirar(t)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────── atalhos ───────────── */

/** O que poupa de digitar: pessoas com esse nome e frases prontas. Com `titulo`, são exemplos do que dá para pedir. */
export function AtalhosDaBusca({ titulo, pessoas = [], frases, aoEscolher }: {
  titulo?: string; pessoas?: Pessoa[]; frases: string[]; aoEscolher: (t: string) => void;
}) {
  if (!frases.length && !pessoas.length) return null;
  return (
    <section className="busca-atalhos">
      {titulo && <h2 className="grade-titulo">{titulo}</h2>}
      <div role="group" aria-label={titulo ?? "Sugestões"}>
        {pessoas.map((p) => (
          <button key={p.id} type="button" className="busca-genero busca-pessoa" onClick={() => aoEscolher(buscaDaPessoa(p.name))}>
            <span aria-hidden="true">{p.photo ? <img src={p.photo} alt="" decoding="async" referrerPolicy="no-referrer" /> : p.name.charAt(0)}</span>{p.name}
          </button>
        ))}
        {frases.map((f) => (
          <button key={f} type="button" className="busca-genero busca-frase" onClick={() => aoEscolher(f)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>{f}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Exemplos do que dá para pedir, antes de digitar. */
export function IdeiasDeBusca({ aoEscolher }: { aoEscolher: (t: string) => void }) {
  const ideias = useLembrado<{ ideas: string[] | null }>(IDEIAS_DE_BUSCA, 3_600_000).data?.ideas ?? [];
  return <AtalhosDaBusca titulo="Experimente buscar" frases={ideias} aoEscolher={aoEscolher} />;
}

/* ───────────── resultados ───────────── */

const ABERTOS = "vision.busca.abertos";
type Aberto = Pick<MetaPreview, "id" | "type" | "name" | "poster" | "posterShape" | "releaseInfo">;
const lerAbertos = (): Aberto[] => {
  try { const l = JSON.parse(localStorage.getItem(ABERTOS) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
};

const PLURAL: Record<string, string> = { movie: "Filmes", series: "Séries", anime: "Animes", channel: "Canais", tv: "TV" };
const tituloDoTipo = (t: string) => PLURAL[t] ?? t.charAt(0).toUpperCase() + t.slice(1);

/** Os resultados enquanto se digita (sem gravar no histórico); sem termo, o que foi buscado e aberto por último. */
export function ResultadosBusca({ termo, aoTrocarTermo, aoEscolher }: {
  termo: string; aoTrocarTermo: (t: string) => void; aoEscolher?: () => void;
}) {
  const t = termo.trim();
  const historico = useBuscasRecentes();
  const { guardar } = historico;
  const recentes = historico.recentes ?? [];
  const [abertos, setAbertos] = useState<Aberto[]>(lerAbertos);
  const { achados, frases, buscando: procurando, erro } = useBusca(t);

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

  // O pedido entendido é o próprio gênero ("filmes de terror"): os do catálogo vêm primeiro, e aqui só o que não está lá.
  const soOGenero = !!achados?.entendido && !!itensDoGenero?.length;
  const grupos = useMemo(() => {
    const jaEstao = new Set(soOGenero ? itensDoGenero?.slice(0, 30).map((m) => `${m.type}/${m.id}`) : []);
    return porTipo((achados?.itens ?? []).filter((m) => !jaEstao.has(`${m.type}/${m.id}`)));
  }, [achados, soOGenero, itensDoGenero]);
  const temAlgo = grupos.length > 0 || !!itensDoGenero?.length;
  const buscando = procurando && !temAlgo;
  const pronto = !!achados?.completo && achados.q === t && !temAlgo;
  const semBusca = pronto && achados.linhas.length === 0;
  const nada = pronto && !semBusca;

  // Parou de digitar e achou alguma coisa: o termo entra nas buscas recentes.
  useEffect(() => {
    if (!grupos.length || t.length < 3) return;
    const espera = window.setTimeout(() => guardar(t), 2500);
    return () => window.clearTimeout(espera);
  }, [grupos.length, t, guardar]);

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
          <BuscasRecentes termos={recentes.slice(0, 10)} aoEscolher={aoTrocarTermo} aoTirar={historico.tirar}
            aoLimpar={() => { historico.limpar(); localStorage.removeItem(ABERTOS); setAbertos([]); }} />
        )}
        {!t && <IdeiasDeBusca aoEscolher={aoTrocarTermo} />}
        {sugeridos.length > 0 && (
          <div className="busca-generos" role="group" aria-label="Gêneros">
            {sugeridos.map((g) => <ChipGenero key={g.id} g={g} aoEscolher={() => aoTrocarTermo(g.nome)} />)}
          </div>
        )}
        {t && <AtalhosDaBusca pessoas={achados?.pessoas} frases={frases} aoEscolher={aoTrocarTermo} />}
        {temAlgo && achados?.entendido ? !soOGenero && <p className="busca-dica">Mostrando <strong>{achados.entendido}</strong></p>
          : temAlgo && achados?.corrigido && <p className="busca-dica">Mostrando resultados para <strong>{achados.corrigido}</strong></p>}
        {t.length === 1 && !temAlgo && <p className="busca-dica">Continue digitando…</p>}
        {erro && <div className="tela-vazio"><h2>Não deu para buscar</h2><p>{erro}</p></div>}
        {semBusca && <div className="tela-vazio"><h2>Sem busca disponível</h2><p>Nenhum add-on instalado oferece busca. Instale um em Add-ons.</p></div>}
        {nada && <div className="tela-vazio"><h2>Nada encontrado</h2><p>Nada para “{t}”. Tente só o começo do nome.</p></div>}
        {nada && <IdeiasDeBusca aoEscolher={aoTrocarTermo} />}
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
      {buscando && t.length > 1 && <EsqueletoFileiras quantas={2} rotulo={`Buscando “${t}”`} />}
      {grupos.map(([tipo, itens]) => (
        <Fileira key={tipo} titulo={soOGenero ? `Mais ${tituloDoTipo(tipo).toLowerCase()}` : tituloDoTipo(tipo)}
          aoVerTodos={() => { guardar(t); aoEscolher?.(); navigate(withQuery("/search", { q: t })); }} rotuloVerTodos={veFontes() ? "Por add-on" : "Ver todos"}>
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

/**
 * Os gêneros em faixas, com a imagem do filme que representa cada um (a mesma do
 * onboarding e da TV) tingida pela cor do gênero: tocar busca pelo gênero. Sem a
 * imagem, fica o degradê.
 */
export function GradeDeGeneros({ aoEscolher }: { aoEscolher: (g: Genero) => void }) {
  return (
    <div className="busca-generos-grade">
      {GENEROS.filter((g) => g.id !== "kids").map((g) => <BlocoGenero key={g.id} g={g} capa={capaDoGenero(g.nome)} aoEscolher={() => aoEscolher(g)} />)}
    </div>
  );
}

function BlocoGenero({ g, capa, aoEscolher }: { g: Genero; capa?: string; aoEscolher: () => void }) {
  const [pronta, setPronta] = useState("");
  return (
    <button type="button" className={`busca-genero-bloco${capa && pronta === capa ? " com-capa" : ""}`} onClick={aoEscolher}
      style={{ "--g1": g.cor[0], "--g2": g.cor[1] } as CSSProperties}>
      {capa && <img src={capa} alt="" draggable={false} decoding="async" referrerPolicy="no-referrer" onLoad={() => setPronta(capa)} />}
      <span>{g.nome}</span>
    </button>
  );
}

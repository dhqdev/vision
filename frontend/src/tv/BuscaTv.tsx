/**
 * A busca na TV: o teclado de letras na esquerda e os resultados na direita,
 * mudando a cada letra. No alto, um campo que abre o teclado da própria TV
 * (nele dá para falar o nome). A mesma busca do site: /api/search.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { del, enc, get, post } from "../api";
import { useBiblioteca } from "../lib/biblioteca";
import { generoDaBusca, titulosDoGenero } from "../lib/porGenero";
import { ordenarPorRelevancia } from "../lib/relevancia";
import { rotuloTipo } from "../components/Cartoes";
import { abrirTitulo } from "../lib/abrir";
import { GENEROS } from "../onboarding/generos";
import { replaceRoute, withQuery, type Route } from "../router";
import type { CatalogRow, MetaPreview } from "../types";
import { Fileiras, emLinhas, type CartaoTv, type LinhaTv } from "./Fileiras";
import { useAquecerParado } from "./InicioTv";
import { aoTeclar, ehCampo } from "./controle";
import { useOpcoes } from "./OpcoesTv";
import { FundoTv } from "./Vitrine";

const LETRAS = "abcdefghijklmnopqrstuvwxyz1234567890".split("");
/** A área dos resultados: 5 capas por linha. */
const LARGURA = 1166;
const POR = 5;

interface Resposta { rows: CatalogRow[]; merged: MetaPreview[] }

export function BuscaTv({ route }: { route: Route }) {
  useBiblioteca();
  const [termo, setTermo] = useState(route.query.get("q") ?? "");
  const t = termo.trim();
  const [resposta, setResposta] = useState<{ q: string; itens: MetaPreview[]; genero: MetaPreview[] } | null>(null);
  const [erro, setErro] = useState("");
  const [recentes, setRecentes] = useState<string[]>([]);
  const [meta, setMeta] = useState<MetaPreview | null>(null);
  const { abrir, painel } = useOpcoes();
  useAquecerParado(meta);
  useEffect(() => { void get<{ history: string[] }>("/api/search/history").then((r) => setRecentes(r.history ?? [])).catch(() => undefined); }, []);

  // Abriu um resultado e voltou: a busca continua como estava.
  useEffect(() => {
    const id = window.setTimeout(() => replaceRoute(withQuery("/search", { q: t || undefined })), 500);
    return () => window.clearTimeout(id);
  }, [t]);

  useEffect(() => {
    if (t.length < 2) return;
    let vivo = true;
    setErro("");
    const id = window.setTimeout(() => {
      const g = generoDaBusca(t);
      void Promise.all([
        get<Resposta>(`/api/search?q=${enc(t)}&save=false`).then((r) => ordenarPorRelevancia(r.merged ?? [], t)),
        g ? titulosDoGenero(g.genero, g.tipos).catch(() => [] as MetaPreview[]) : Promise.resolve([] as MetaPreview[]),
      ]).then(([itens, genero]) => { if (vivo) setResposta({ q: t, itens, genero }); })
        .catch((e: unknown) => { if (vivo) setErro(e instanceof Error ? e.message : "Tente de novo em instantes."); });
    }, 420);
    return () => { vivo = false; window.clearTimeout(id); };
  }, [t]);

  const guardar = useCallback((q: string) => { if (q.length >= 2) void post("/api/search/history", { q }).catch(() => undefined); }, []);
  const pronta = resposta && t.length >= 2 ? resposta : null;
  const linhas = useMemo<LinhaTv[]>(() => {
    if (t.length < 2) {
      const out: LinhaTv[] = [];
      if (recentes.length) {
        const itens: CartaoTv[] = recentes.slice(0, 7).map((r, i) => ({ chave: r, nome: r, cores: i % 2 ? ["#2a2147", "#1d1a33"] as const : ["#232a47", "#191d33"] as const, aoAbrir: () => setTermo(r) }));
        itens.push({ chave: "limpar", nome: "Limpar as buscas", cores: ["#2b2b33", "#1c1c22"], aoAbrir: () => { setRecentes([]); void del("/api/search/history").catch(() => undefined); } });
        out.push(...emLinhas("recentes", itens, 4, "genero", "Buscas recentes"));
      }
      out.push(...emLinhas("generos", GENEROS.filter((g) => g.id !== "kids").map((g) => ({ chave: g.id, nome: g.nome, cores: g.cor, aoAbrir: () => setTermo(g.nome) })), 4, "genero", "Explorar por gênero"));
      return out;
    }
    if (!pronta) return emLinhas("esperando", [], POR).concat([{ chave: "e1", formato: "grade", itens: [], pendente: true }, { chave: "e2", formato: "grade", itens: [], pendente: true }]);
    const vistos = new Set<string>();
    const cartao = (m: MetaPreview): CartaoTv => ({
      chave: `${m.type}/${m.id}`, nome: m.name, meta: m, linha: [rotuloTipo(m.type), m.releaseInfo].filter(Boolean).join(" · "),
      aoAbrir: () => { guardar(t); abrirTitulo(m); }, aoSegurar: () => abrir({ meta: m }),
    });
    const juntos = [...pronta.genero, ...pronta.itens].filter((m) => { const k = `${m.type}/${m.id}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
    return emLinhas("r", juntos.slice(0, 120).map(cartao), POR);
  }, [t, recentes, pronta, guardar, abrir]);

  const apertar = (l: string) => setTermo((x) => (x + l).slice(0, 60));
  // Controle com teclado (ou um teclado ligado na TV): as letras entram direto na busca.
  useEffect(() => aoTeclar((k) => {
    if (k.length !== 1 || k === " " || ehCampo(document.activeElement) || document.querySelector(".menu-tv.aberto")) return false;
    apertar(k.toLowerCase());
    return true;
  }), []);
  const teclado = useRef<HTMLDivElement>(null);
  const vazia = !!pronta && linhas.length === 0;
  return (
    <div className="tv-tela tv-busca" onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}>
      <FundoTv src={meta?.background} apagado />
      <section className="tv-busca-lado" aria-label="Digitar">
        <label className="tv-busca-campo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar" aria-label="Buscar com o teclado da TV" autoComplete="off" spellCheck={false} data-tv-direita=".tv-busca-resultados" />
        </label>
        <div ref={teclado} className="tv-teclado" data-tv-direita=".tv-busca-resultados">
          {LETRAS.map((l) => <button key={l} type="button" data-tv-inicio={l === "a" ? "" : undefined} onClick={() => apertar(l)}>{l}</button>)}
          <button type="button" className="larga" onClick={() => apertar(" ")} aria-label="Espaço"><IconeEspaco /></button>
          <button type="button" className="larga" onClick={() => setTermo((x) => x.slice(0, -1))} aria-label="Apagar uma letra"><IconeApagar /></button>
          <button type="button" className="larga" onClick={() => setTermo("")}>Limpar</button>
        </div>
        <p className="tv-busca-dica">Dica: aperte OK no campo do alto para usar o teclado da TV ou falar o nome.</p>
      </section>
      <section className="tv-busca-resultados" aria-label="Resultados">
        {erro && t.length >= 2 && !pronta
          ? <div className="tv-grade-vazia"><h2>Não deu para buscar agora</h2><p>{erro}</p></div>
          : vazia
            ? <div className="tv-grade-vazia"><h2>Nada encontrado para “{t}”</h2><p>Tente só o começo do nome.</p></div>
            : <Fileiras key={t.length < 2 ? "sugestoes" : pronta?.q ?? "buscando"} linhas={linhas} base={64} visivel={LARGURA} aoFocar={(c) => setMeta(c.meta ?? null)} />}
      </section>
      {painel}
    </div>
  );
}

const traco = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const IconeEspaco = () => <svg {...traco}><path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 14v-4" /></svg>;
const IconeApagar = () => <svg {...traco}><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7zM12 9.5l5 5M17 9.5l-5 5" /></svg>;

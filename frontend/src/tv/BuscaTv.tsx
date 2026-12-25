/**
 * A busca na TV: o teclado de letras na esquerda e os resultados na direita,
 * mudando a cada letra (lib/buscar.ts). No alto, um campo que abre o teclado da própria TV
 * (nele dá para falar o nome).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { del } from "../api";
import { useBiblioteca } from "../lib/biblioteca";
import { capaDoGenero } from "../lib/capaDoGenero";
import { mudarLembrado, useLembrado } from "../lib/lembrado";
import { generoDaBusca, titulosDoGenero } from "../lib/porGenero";
import { esquecerBuscaGuardada, guardarBusca, useBusca } from "../lib/buscar";
import { rotuloTipo } from "../components/Cartoes";
import { abrirTitulo } from "../lib/abrir";
import { GENEROS } from "../onboarding/generos";
import { replaceRoute, withQuery, type Route } from "../router";
import type { MetaPreview } from "../types";
import { Fileiras, emLinhas, type CartaoTv, type LinhaTv } from "./Fileiras";
import { useAquecerParado } from "./InicioTv";
import { aoTeclar, ehCampo } from "./controle";
import { useOpcoes } from "./OpcoesTv";
import { FundoTv } from "./Vitrine";

const HISTORICO = "/api/search/history";
const NENHUMA: string[] = [];
const LETRAS = "abcdefghijklmnopqrstuvwxyz1234567890".split("");
/** A área dos resultados: 4 capas ou 3 gêneros por linha. */
const LARGURA = 1190;
const POR = 4, POR_GENERO = 3;

export function BuscaTv({ route }: { route: Route }) {
  useBiblioteca();
  const [termo, setTermo] = useState(route.query.get("q") ?? "");
  const t = termo.trim();
  const { achados, erro } = useBusca(t);
  const [doGenero, setDoGenero] = useState<{ t: string; itens: MetaPreview[] } | null>(null);
  const historico = useLembrado<{ history: string[] | null }>(HISTORICO);
  const [limpas, setLimpas] = useState(false);
  const recentes = limpas ? NENHUMA : historico.data?.history ?? NENHUMA;
  const [meta, setMeta] = useState<MetaPreview | null>(null);
  const [fundo, setFundo] = useState<string | undefined>();
  const { abrir, painel } = useOpcoes();
  useAquecerParado(meta);

  // Abriu um resultado e voltou: a busca continua como estava.
  useEffect(() => {
    const id = window.setTimeout(() => replaceRoute(withQuery("/search", { q: t || undefined })), 500);
    return () => window.clearTimeout(id);
  }, [t]);

  useEffect(() => {
    const g = generoDaBusca(t);
    if (!g) { setDoGenero(null); return; }
    let vivo = true;
    void titulosDoGenero(g.genero, g.tipos).then((itens) => { if (vivo) setDoGenero({ t, itens }); }).catch(() => undefined);
    return () => { vivo = false; };
  }, [t]);

  const genero = doGenero?.t === t ? doGenero.itens : null;
  const temAlgo = !!achados?.itens.length || !!genero?.length;
  /** Acabou (ou já há o que mostrar); antes disso, os lugares vazios esperando. */
  const pronta = t && (temAlgo || (achados?.completo && achados.q === t)) ? { itens: achados?.itens ?? [], genero: genero ?? [], q: achados?.q ?? t } : null;
  const linhas = useMemo<LinhaTv[]>(() => {
    if (!t) {
      const out: LinhaTv[] = [];
      if (recentes.length) {
        const itens: CartaoTv[] = recentes.slice(0, 5).map((r, i) => ({ chave: r, nome: r, cores: i % 2 ? ["#2a2147", "#1d1a33"] as const : ["#232a47", "#191d33"] as const, aoAbrir: () => setTermo(r) }));
        itens.push({ chave: "limpar", nome: "Limpar as buscas", cores: ["#2b2b33", "#1c1c22"], aoAbrir: () => { setLimpas(true); mudarLembrado(HISTORICO, () => ({ history: [] })); esquecerBuscaGuardada(); void del(HISTORICO).catch(() => undefined); } });
        out.push(...emLinhas("recentes", itens, POR_GENERO, "genero", "Buscas recentes"));
      }
      out.push(...emLinhas("generos", GENEROS.filter((g) => g.id !== "kids").map((g) => ({ chave: g.id, nome: g.nome, cores: g.cor, imagem: capaDoGenero(g.nome), aoAbrir: () => setTermo(g.nome) })), POR_GENERO, "genero", "Explorar por gênero"));
      return out;
    }
    if (!pronta) return emLinhas("esperando", [], POR).concat([{ chave: "e1", formato: "grade", itens: [], pendente: true }, { chave: "e2", formato: "grade", itens: [], pendente: true }]);
    const vistos = new Set<string>();
    const cartao = (m: MetaPreview): CartaoTv => ({
      chave: `${m.type}/${m.id}`, nome: m.name, meta: m, linha: [rotuloTipo(m.type), m.releaseInfo].filter(Boolean).join(" · "),
      aoAbrir: () => { guardarBusca(t); abrirTitulo(m); }, aoSegurar: () => abrir({ meta: m }),
    });
    const juntos = [...pronta.genero, ...pronta.itens].filter((m) => { const k = `${m.type}/${m.id}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
    return emLinhas("r", juntos.slice(0, 120).map(cartao), POR);
  }, [t, recentes, achados, genero, abrir]); // eslint-disable-line react-hooks/exhaustive-deps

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
      <FundoTv src={fundo} apagado />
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
        {erro && !pronta
          ? <div className="tv-grade-vazia"><h2>Não deu para buscar agora</h2><p>{erro}</p></div>
          : vazia
            ? <div className="tv-grade-vazia"><h2>Nada encontrado para “{t}”</h2><p>Tente só o começo do nome.</p></div>
            : <Fileiras key={!t ? "sugestoes" : pronta?.q ?? "buscando"} linhas={linhas} base={64} visivel={LARGURA} aoFocar={(c) => { setMeta(c.meta ?? null); setFundo(c.meta ? c.meta.background : c.imagem); }} />}
      </section>
      {painel}
    </div>
  );
}

const traco = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const IconeEspaco = () => <svg {...traco}><path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 14v-4" /></svg>;
const IconeApagar = () => <svg {...traco}><path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7zM12 9.5l5 5M17 9.5l-5 5" /></svg>;

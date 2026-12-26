/**
 * O Início na TV: o destaque ocupa a tela, com a primeira fileira aparecendo
 * embaixo. Descendo, a imagem do alto passa a ser a do cartão em foco. Os dados
 * são os mesmos do site (lib/inicio).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { veFontes } from "../api";
import { rotuloTipo } from "../components/Cartoes";
import { CuboCarregando } from "../components/Carregando";
import { IconeInfo, IconeMais, IconeOk, IconePlay } from "../components/Icones";
import { nomeDoServico, useServicos } from "../components/Streamings";
import { assistir, lembrarPrevia } from "../lib/abrir";
import { aquecer } from "../lib/aquecer";
import { alternarNaLista, naLista } from "../lib/biblioteca";
import { chaveDe, fracaoAssistida, rotuloEpisodio, useInicio, videoGuardado } from "../lib/inicio";
import { adiantar } from "../lib/lembrado";
import { nomeCatalogo } from "../lib/nomes";
import { navigate } from "../router";
import type { CatalogRow, LibraryItem, MetaPreview } from "../types";
import { FRESCO, titulosDoServico } from "./adiantar";
import { CenaTv, MonteTv } from "./ClimaTv";
import { BASE, BASE_NO_ALTO, Fileiras, type CartaoTv, type LinhaTv } from "./Fileiras";
import { abrirNaTv, comFicha, useFicha } from "./ficha";
import { guardarLugar } from "./lugares";
import { useOpcoes, type Opcoes } from "./OpcoesTv";
import { FundoTv, useParado, Vitrine, type NaVitrine } from "./Vitrine";

/** Um título dos catálogos, em cartão. */
export function cartaoDe(m: MetaPreview, opcoes: (o: Opcoes) => void): CartaoTv {
  return { chave: chaveDe(m), nome: m.name, meta: m, linha: m.releaseInfo, aoAbrir: () => abrirNaTv(m), aoSegurar: () => opcoes({ meta: m }) };
}

/** As fileiras já feitas: quando chega mais um catálogo, as outras não são refeitas nem redesenhadas. */
const feitas = new WeakMap<CatalogRow, { opcoes: unknown; linha: LinhaTv }>();

/** A fileira de um catálogo. As capas em pé e as largas se alternam sozinhas pelo que o catálogo traz. */
export function linhaDoCatalogo(row: CatalogRow, opcoes: (o: Opcoes) => void): LinhaTv {
  const feita = feitas.get(row);
  if (feita && feita.opcoes === opcoes) return feita.linha;
  const linha = fazerLinha(row, opcoes);
  feitas.set(row, { opcoes, linha });
  return linha;
}

function fazerLinha(row: CatalogRow, opcoes: (o: Opcoes) => void): LinhaTv {
  const larguras = row.items.slice(0, 12).filter((m) => m.background || m.posterShape === "landscape").length;
  const formato = row.pending || larguras >= Math.min(6, row.items.length) ? "deitado" : "capa";
  const detalhe = veFontes() ? ` · ${row.addon.name}` : "";
  return { chave: `${row.addon.key}/${row.type}/${row.id}`, titulo: `${nomeCatalogo(row.name)}${detalhe}`, formato, pendente: row.pending, itens: row.items.map((m) => cartaoDe(m, opcoes)) };
}

const paraMeta = (it: LibraryItem): MetaPreview => ({ id: it.id, type: it.type, name: it.name, poster: it.poster, posterShape: it.posterShape });

export function BotoesDoDestaque({ m, aoFocar }: { m: MetaPreview; aoFocar?: () => void }) {
  const guardado = naLista(m.type, m.id);
  return (
    <>
      <button type="button" className="tv-botao principal" onFocus={aoFocar} onClick={() => { lembrarPrevia(comFicha(m)); assistir(m.type, m.id, undefined, m.releaseInfo); }}><IconePlay tamanho={30} /> Assistir<MonteTv /></button>
      <button type="button" className="tv-botao" onFocus={aoFocar} onClick={() => abrirNaTv(m)}><IconeInfo tamanho={30} /> Mais informações<MonteTv /></button>
      <button type="button" className="tv-botao redondo" onFocus={aoFocar} aria-label={guardado ? "Tirar da Minha lista" : "Pôr na Minha lista"} aria-pressed={guardado}
        onClick={() => { void alternarNaLista(m).catch(() => undefined); }}>{guardado ? <IconeOk tamanho={30} /> : <IconeMais tamanho={30} />}<MonteTv /></button>
    </>
  );
}

/** O cartão em que o controle parou por um instante já vai sendo preparado: a ficha (ou o gênero, o streaming) abre na hora. */
export function useAquecerParado(m: MetaPreview | null | undefined, video?: string, aoParar?: () => void) {
  useEffect(() => {
    if (!m && !aoParar) return;
    const t = window.setTimeout(() => { if (aoParar) aoParar(); else if (m) aquecer(m.type, m.id, { ano: m.releaseInfo, video }); }, aoParar ? 450 : 900);
    return () => window.clearTimeout(t);
  }, [m, video, aoParar]);
}

export function InicioTv() {
  const { board, rows, semAddons, destaque, pt, fichaPronta, continuar, dispensar, ranking, fileirasGenero, parecidos } = useInicio(FRESCO);
  const servicos = useServicos();
  const { abrir, painel } = useOpcoes();
  const [noAlto, setNoAlto] = useState(true);
  const [focado, setEmFoco] = useState<CartaoTv | null>(null);
  const emFoco = useParado(focado);
  const ficha = useFicha(noAlto ? null : emFoco?.meta ?? null);
  useAquecerParado(noAlto ? null : emFoco?.meta, undefined, noAlto ? undefined : emFoco?.aoParar);

  const tirar = useRef(dispensar);
  tirar.current = dispensar;
  const linhas = useMemo<LinhaTv[]>(() => {
    const out: LinhaTv[] = [];
    if (continuar.length) {
      out.push({
        chave: "continuar", titulo: "Continuar assistindo", formato: "deitado",
        itens: continuar.map((it) => {
          const meta = paraMeta(it);
          const video = videoGuardado(it);
          return {
            chave: chaveDe(it), nome: it.name, meta, linha: rotuloEpisodio(it) ?? rotuloTipo(it.type), progresso: fracaoAssistida(it),
            aoAbrir: () => { lembrarPrevia(comFicha(meta)); assistir(it.type, it.id, video); }, aoSegurar: () => abrir({ meta, video, aoTirar: () => void tirar.current(it) }),
          };
        }),
      });
    }
    if (ranking) {
      out.push({ chave: "top10", titulo: `Top 10 · ${nomeCatalogo(ranking.name)}`, formato: "ranking", itens: ranking.items.slice(0, 10).map((m) => cartaoDe(m, abrir)) });
    }
    if (servicos?.length) {
      out.push({
        chave: "streaming", titulo: "Navegar por streaming", formato: "servico",
        itens: servicos.map((s) => ({ chave: String(s.id), nome: nomeDoServico(s), imagem: s.logo, aoAbrir: () => navigate(`/streaming/${s.id}`), aoParar: () => void adiantar(titulosDoServico(s.id)) })),
      });
    }
    for (const { g, itens } of fileirasGenero) out.push({ chave: `g/${g.id}`, titulo: `Porque você curte ${g.nome}`, formato: "deitado", itens: itens.map((m) => cartaoDe(m, abrir)) });
    const cat = rows.filter((r) => r.pending || r.items.length).map((r) => linhaDoCatalogo(r, abrir));
    out.push(...cat.slice(0, 3));
    if (parecidos) out.push({ chave: "parecidos", titulo: `Porque você assistiu ${parecidos.nome}`, formato: "deitado", itens: parecidos.itens.map((m) => cartaoDe(m, abrir)) });
    out.push(...cat.slice(3));
    return out;
  }, [continuar.map(chaveDe).join(), ranking, servicos, fileirasGenero, rows, parecidos, abrir]); // eslint-disable-line react-hooks/exhaustive-deps

  const focouCartao = useCallback((c: CartaoTv) => { setNoAlto(false); setEmFoco(c); }, []);
  const alto = useRef<HTMLDivElement>(null);

  if (semAddons) {
    return <div className="tv-tela tv-vazia"><h1>O conteúdo está sendo preparado</h1><p>Volte em alguns instantes.</p><button type="button" className="tv-botao principal" onClick={() => location.reload()}>Tentar de novo</button><CenaTv /></div>;
  }
  if (board.error && !board.rows) {
    return <div className="tv-tela tv-vazia"><h1>Não deu para carregar o Início</h1><p>{board.error}</p><button type="button" className="tv-botao principal" onClick={board.reload}>Tentar de novo</button></div>;
  }
  if (!destaque && !linhas.some((l) => !l.pendente)) return <div className="tv-tela tv-vazia"><CuboCarregando texto="Abrindo o Vision" /></div>;

  // Os cartões sem título (um streaming) deixam a vitrine com o último que tinha.
  const meta = emFoco?.meta;
  const daVitrine: NaVitrine | null = noAlto ? null : meta ? { meta, linha: emFoco?.progresso !== undefined ? emFoco.linha : undefined, progresso: emFoco?.progresso } : null;
  const fundo = noAlto ? pt?.backdrop || destaque?.background : ficha?.backdrop || meta?.background || (ficha === null ? meta?.poster : undefined);
  const heroi: NaVitrine | null = destaque && fichaPronta ? { meta: { ...destaque, name: pt?.title || destaque.name } } : null;
  return (
    <div className={`tv-tela tv-vitrines${noAlto ? " no-alto" : ""}`} onScroll={(e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }}>
      <FundoTv src={noAlto || meta ? fundo : pt?.backdrop || destaque?.background} esperando={noAlto || !meta ? !fichaPronta : ficha === undefined} apagado={!noAlto && !meta} />
      <div ref={alto} className="tv-heroi" onFocus={() => { setNoAlto(true); guardarLugar("inicio", null); }}>
        {destaque && <Vitrine grande item={heroi ?? { meta: { ...destaque, name: "" } }} ficha={heroi ? pt : undefined}
          selo={heroi ? <>{destaque.type === "series" ? "Série" : "Filme"} em destaque</> : undefined} acoes={<BotoesDoDestaque m={destaque} />} />}
      </div>
      {!noAlto && (meta
        ? <Vitrine item={daVitrine} ficha={ficha} dica={emFoco?.progresso !== undefined ? <>Segure <b>OK</b> para mais opções</> : undefined} />
        : <section className="tv-vitrine"><div key={emFoco?.chave} className="tv-vitrine-texto"><h1>{emFoco?.nome}</h1><p className="tv-vitrine-sinopse">Os mais vistos no Brasil agora.</p></div></section>)}
      <Fileiras lugar="inicio" linhas={linhas} base={BASE} baseAlto={destaque ? BASE_NO_ALTO : BASE} noAlto={noAlto && !!destaque} acima={destaque ? ".tv-heroi .tv-vitrine-acoes" : undefined} aoFocar={focouCartao} />
      {painel}
    </div>
  );
}


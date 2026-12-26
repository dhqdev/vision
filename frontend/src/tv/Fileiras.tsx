/**
 * As fileiras da TV. O cartão em foco fica sempre no mesmo lugar (no canto
 * esquerdo) e as fileiras andam por baixo dele, como na Netflix e no Prime
 * Video. As medidas são fixas (área de 1920 x 1080), então andar não mede nada:
 * só troca o transform da fileira e da lista.
 *
 * Só existe na página o que está à vista e o passo seguinte: as fileiras de baixo
 * e os cartões da direita entram conforme o foco chega perto. A TV leva tanto
 * tempo montando um cartão escondido quanto um que se vê, e com tudo montado cada
 * troca de tela segurava a página por meio segundo.
 */
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent } from "react";
import { imagemPara } from "../lib/imagens";
import type { MetaPreview } from "../types";
import { CenaTv } from "./ClimaTv";
import { aoTeclar, focar } from "./controle";
import { buscarFicha } from "./ficha";
import { guardarLugar, lugarDe } from "./lugares";

export type FormatoTv = "deitado" | "capa" | "ranking" | "servico" | "genero" | "grade";

export interface CartaoTv {
  chave: string;
  nome: string;
  /** O título deste cartão: a vitrine do alto mostra ele. */
  meta?: MetaPreview;
  /** "T1 · E4", "2024"… */
  linha?: string;
  progresso?: number;
  imagem?: string;
  cores?: readonly [string, string];
  /** Num gênero ou numa lista: o título que dá a imagem dele. O fundo da tela mostra ele. */
  representa?: MetaPreview;
  aoAbrir: () => void;
  /** Segurar o OK: as opções do cartão. */
  aoSegurar?: () => void;
  /** O controle parou no cartão: o que ele abre já pode ir sendo buscado (os de título fazem isso sozinhos). */
  aoParar?: () => void;
}

export interface LinhaTv {
  chave: string;
  titulo?: string;
  formato: FormatoTv;
  itens: CartaoTv[];
  pendente?: boolean;
  /** Uma linha de grade: subindo ou descendo, o foco segue a coluna em vez de voltar ao último cartão. */
  emGrade?: boolean;
}

/** Largura, altura e espaço entre os cartões; `embaixo`: o que vem depois do cartão (o nome, na grade). */
const MEDIDAS: Record<FormatoTv, { w: number; h: number; vao: number; embaixo: number }> = {
  deitado: { w: 464, h: 261, vao: 24, embaixo: 50 },
  capa: { w: 272, h: 408, vao: 26, embaixo: 50 },
  ranking: { w: 412, h: 384, vao: 20, embaixo: 56 },
  servico: { w: 300, h: 190, vao: 24, embaixo: 50 },
  genero: { w: 344, h: 164, vao: 22, embaixo: 28 },
  grade: { w: 254, h: 381, vao: 34, embaixo: 106 },
};
const TITULO = 64;
/** A altura da tela. */
const ALTO = 1080;
/** Fileiras acima do foco que continuam montadas: voltando a elas, o foco cai onde estava. */
const ACIMA = 3;
/** Do menu até a margem da direita. */
const VISIVEL = 1920 - 168 - 56;
export const POR_LINHA = 6;
/** Onde a fileira em foco para, nas telas com a vitrine em cima; e onde fica a primeira, com o destaque na tela. */
export const BASE = 510, BASE_NO_ALTO = 742;

const altura = (l: LinhaTv) => MEDIDAS[l.formato].h + MEDIDAS[l.formato].embaixo + (l.titulo ? TITULO : 0);

/** Uma lista comprida em linhas (as grades: um gênero, a busca, a Minha lista). `titulo` fica na primeira. */
export function emLinhas(chave: string, itens: CartaoTv[], por = POR_LINHA, formato: FormatoTv = "grade", titulo?: string): LinhaTv[] {
  const out: LinhaTv[] = [];
  for (let i = 0; i < itens.length; i += por) out.push({ chave: `${chave}/${i}`, titulo: i ? undefined : titulo, formato, itens: itens.slice(i, i + por), emGrade: true });
  return out;
}

/** O Continuar assistindo só traz a capa em pé: a imagem larga vem da ficha. */
function ImagemLarga({ c }: { c: CartaoTv }) {
  const m = c.meta;
  const dada = c.imagem || m?.background || (m?.posterShape === "landscape" ? m.poster : "") || "";
  const [achada, setAchada] = useState("");
  useEffect(() => {
    if (dada || !m || (m.type !== "movie" && m.type !== "series")) return;
    let vivo = true;
    void buscarFicha(m).then((d) => { if (vivo && d?.backdrop) setAchada(d.backdrop); });
    return () => { vivo = false; };
  }, [dada, m]);
  const larga = dada || achada;
  if (larga) return <Img src={imagemPara(larga, "cartao") ?? larga} />;
  return m?.poster ? <Img src={imagemPara(m.poster, "capa") ?? m.poster} classe="so-capa" /> : null;
}

/** A imagem que ainda vinha da internet aparece aos poucos no lugar dela; a que já estava aqui, na hora. */
const semAparecer = (el: HTMLImageElement | null) => { if (el && !el.complete) el.classList.add("vindo"); };
function Img({ src, classe }: { src: string; classe?: string }) {
  const [quebrou, setQuebrou] = useState(false);
  if (quebrou) return null;
  return <img ref={semAparecer} className={classe} src={src} alt="" decoding="async" referrerPolicy="no-referrer" draggable={false} onLoad={(e) => e.currentTarget.classList.remove("vindo")} onError={() => setQuebrou(true)} />;
}

const Cartao = memo(function Cartao({ c, formato, posicao, coluna, comImagem }: { c: CartaoTv; formato: FormatoTv; posicao: number; coluna: number; comImagem: boolean }) {
  const m = MEDIDAS[formato];
  const raiz = useRef<HTMLButtonElement>(null);
  const segurar = c.aoSegurar;
  useEffect(() => {
    const el = raiz.current;
    if (!el || !segurar) return;
    const f = (e: Event) => { e.stopPropagation(); segurar(); };
    el.addEventListener("tv:segurar", f);
    return () => el.removeEventListener("tv:segurar", f);
  }, [segurar]);
  return (
    <button ref={raiz} type="button" className={`tvc tvc-${formato}`} style={{ width: m.w, height: m.h, marginRight: m.vao }} data-c={coluna}
      data-tv-segura={segurar ? "" : undefined} aria-label={posicao ? `${posicao}º: ${c.nome}` : c.linha ? `${c.nome}, ${c.linha}` : c.nome} onClick={c.aoAbrir}>
      {formato === "ranking" && <span className={posicao > 9 ? "tvc-numero tvc-dez" : "tvc-numero"} aria-hidden="true">{posicao}</span>}
      <span className="tvc-img" style={c.cores ? { background: `linear-gradient(135deg, ${c.cores[0]}, ${c.cores[1]})` } as CSSProperties : undefined}>
        {comImagem && (formato === "deitado" ? <ImagemLarga c={c} />
          : formato === "genero" || formato === "servico" ? c.imagem && <Img src={c.imagem} />
            : c.meta?.poster ? <Img src={imagemPara(c.meta.poster, "capa") ?? c.meta.poster} /> : c.imagem ? <Img src={c.imagem} /> : null)}
        {(formato === "genero" || formato === "servico" || formato === "deitado" || (!c.meta?.poster && !c.imagem)) && <em>{c.nome}</em>}
        {c.progresso !== undefined && <i className="tvc-progresso"><b style={{ width: `${Math.round(Math.min(1, c.progresso) * 100)}%` }} /></i>}
      </span>
      {formato === "grade" && <span className="tvc-nome"><strong>{c.nome}</strong>{c.linha && <small>{c.linha}</small>}</span>}
    </button>
  );
});

const Fileira = memo(function Fileira({ l, n, perto, passou, visivel, aVoltar, aoFocar }: {
  l: LinhaTv; n: number; perto: boolean; passou: boolean; visivel: number;
  /** O cartão onde o foco vai cair (voltando a esta tela): a fileira já nasce nele. */
  aVoltar?: string;
  aoFocar: (n: number, c: CartaoTv) => void;
}) {
  const [focado, setCol] = useState(0);
  /** Quantos cartões já entraram na página; os que entraram ficam. */
  const montados = useRef(0);
  const col = aVoltar ? Math.max(0, l.itens.findIndex((c) => c.chave === aVoltar)) : focado;
  const m = MEDIDAS[l.formato];
  const passo = m.w + m.vao;
  const maximo = Math.max(0, l.itens.length * passo - m.vao - visivel);
  const x = Math.min(Math.min(col, Math.max(0, l.itens.length - 1)) * passo, maximo);
  const cabem = Math.ceil(visivel / passo) + 1;
  const primeira = Math.floor(x / passo);
  montados.current = Math.max(montados.current, primeira + cabem + 2);
  const focou = (e: FocusEvent<HTMLElement>) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-c]");
    if (!b) return;
    const c = Number(b.dataset.c);
    setCol(c);
    const item = l.itens[c];
    if (item) aoFocar(n, item);
  };
  return (
    <section className={`tv-fileira tv-fileira-${l.formato}${passou ? " passou" : ""}`} style={{ height: altura(l) }} aria-label={l.titulo}>
      {l.titulo && <h2>{l.titulo}</h2>}
      {l.pendente || !perto
        ? l.pendente && perto && <div className="tv-trilho tv-esqueleto" aria-hidden="true">{Array.from({ length: cabem }, (_, i) => <span key={i} style={{ width: m.w, height: m.h, marginRight: m.vao }} />)}</div>
        : (
          <div className="tv-trilho" data-tv-linha="" data-tv-memoria={l.emGrade ? undefined : ""} onFocus={focou} style={{ transform: `translate3d(${-x}px,0,0)` }}>
            {l.itens.slice(0, montados.current).map((c, i) => (
              <Cartao key={c.chave} c={c} formato={l.formato} coluna={i} posicao={l.formato === "ranking" ? i + 1 : 0} comImagem={i >= primeira - 2 && i <= primeira + cabem + 1} />
            ))}
          </div>
        )}
    </section>
  );
});

/**
 * As fileiras, uma embaixo da outra. `base`: a altura em que a fileira do foco
 * para; `noAlto`: o foco está nos botões de cima (a primeira fica em `baseAlto`).
 */
export function Fileiras({ linhas, base, baseAlto, noAlto, acima, visivel = VISIVEL, lugar, aoFocar, aoFim }: {
  linhas: LinhaTv[];
  base: number;
  baseAlto?: number;
  noAlto?: boolean;
  /** Para onde a seta para cima vai na primeira fileira (os botões do destaque, as pílulas). */
  acima?: string;
  /** A largura da área das fileiras (a busca tem o teclado do lado). */
  visivel?: number;
  /** O nome desta tela (tv/lugares.ts): voltando a ela, o foco cai no cartão de antes. */
  lugar?: string;
  aoFocar?: (c: CartaoTv, linha: number) => void;
  /** O foco chegou perto do fim: carregar mais. */
  aoFim?: () => void;
}) {
  const [atual, setAtual] = useState(0);
  const chaves = useMemo(() => linhas.map((l) => l.chave), [linhas]);
  const chaveAtual = useRef("");
  // Entrou uma fileira acima (os catálogos chegam aos poucos): o foco continua na mesma.
  const onde = chaveAtual.current ? chaves.indexOf(chaveAtual.current) : -1;
  const n = noAlto ? 0 : Math.max(0, Math.min(linhas.length - 1, onde >= 0 ? onde : atual));
  const topos = useMemo(() => {
    let y = 0;
    return linhas.map((l) => { const t = y; y += altura(l); return t; });
  }, [linhas]);
  const refs = useRef({ aoFocar, aoFim, linhas, lugar });
  refs.current = { aoFocar, aoFim, linhas, lugar };
  const focou = useRef((i: number, c: CartaoTv) => {
    const { linhas: ls, aoFocar: f, aoFim: fim, lugar: tela } = refs.current;
    chaveAtual.current = ls[i]?.chave ?? "";
    if (tela && ls[i]) guardarLugar(tela, { linha: ls[i].chave, cartao: c.chave });
    setAtual(i);
    f?.(c, i);
    if (fim && i >= ls.length - 3) fim();
  }).current;
  // Voltou a esta tela: espera a fileira de antes chegar (só se ninguém mexer no controle).
  const raiz = useRef<HTMLDivElement>(null);
  const volta = useRef(lugar ? lugarDe(lugar) : undefined);
  const aVoltar = volta.current ? chaves.indexOf(volta.current.linha) : -1;
  useEffect(() => {
    if (!volta.current) return;
    const t = window.setTimeout(() => { volta.current = undefined; }, 4000);
    const parar = aoTeclar(() => { volta.current = undefined; return false; });
    return () => { window.clearTimeout(t); parar(); };
  }, []);
  useEffect(() => {
    const v = volta.current;
    const l = linhas[aVoltar];
    if (!v || !l || !l.itens.length) return;
    volta.current = undefined;
    const c = l.itens.findIndex((x) => x.chave === v.cartao);
    const el = raiz.current?.children[aVoltar]?.querySelector<HTMLElement>(`[data-c="${Math.max(0, c)}"]`);
    if (el) focar(el, { rolar: false });
  }, [linhas, aVoltar]);
  const y = (noAlto ? baseAlto ?? base : base) - (topos[n] ?? 0);
  // Primeiro só o que se vê; com a tela no lugar, também a fileira seguinte, já com as imagens.
  const [assentou, setAssentou] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setAssentou(true), 600); return () => window.clearTimeout(t); }, []);
  let ultima = n + 1;
  while (ultima + 1 < linhas.length && topos[ultima + 1] + y < ALTO) ultima++;
  if (assentou) ultima++;
  // Na última fileira sobra lugar embaixo dela: é onde fica a cena da data comemorativa.
  const noFim = !noAlto && n === linhas.length - 1 && linhas.length > 0 && !linhas[n].pendente;
  return (
    <>
      {/* A lista anda com o foco; a caixa em volta dela é a que se mexe quando a tela inteira chega ou sai (styles/tv-movimento.css). */}
      <div className="tv-fileiras">
        <div ref={raiz} className="tv-lista" data-tv-pilha="" data-tv-parado="" data-tv-cima={acima} style={{ transform: `translate3d(0,${y}px,0)` }}>
          {linhas.slice(0, Math.max(ultima, aVoltar) + 1).map((l, i) => (
            <Fileira key={l.chave} l={l} n={i} perto={(i >= n - ACIMA && i <= ultima) || i === aVoltar} passou={!noAlto && i < n} visivel={visivel}
              aVoltar={i === aVoltar ? volta.current?.cartao : undefined} aoFocar={focou} />
          ))}
        </div>
      </div>
      {noFim && <CenaTv sobra={ALTO - y - topos[n] - altura(linhas[n]) + (linhas[n].formato === "grade" ? 20 : MEDIDAS[linhas[n].formato].embaixo)} />}
    </>
  );
}

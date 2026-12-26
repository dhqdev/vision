/**
 * O alto das telas da TV: a imagem grande do título em foco, com o logo, a
 * linha de informações e a sinopse. Muda junto com o cartão em que o controle
 * está; sem cartão (o destaque), mostra os botões.
 */
import { LogoTitulo } from "../components/LogoTitulo";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { rotuloTipo } from "../components/Cartoes";
import type { MetaPreview, TmdbDetails } from "../types";
import { imagemPara } from "../lib/imagens";
import { enderecoDaImagem } from "./ponte";

export interface NaVitrine {
  meta: MetaPreview;
  /** "T1 · E4", no Continuar assistindo. */
  linha?: string;
  progresso?: number;
}

const duracao = (min?: number) => (!min ? "" : min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}` : `${min} min`);
const COR_IDADE: Record<string, string> = { L: "#0a9b4a", "10": "#0f7dc2", "12": "#d8a200", "14": "#e2711d", "16": "#c81d25", "18": "#111" };

/**
 * O que vale mostrar no alto enquanto o controle anda: de um passo para outro, na hora; com a seta
 * apertada (ou passos seguidos), só onde ele parar. Antes a vitrine inteira mudava a cada cartão.
 */
const DESCANSO = 190;
export function useParado<T>(valor: T): T {
  const [parado, setParado] = useState(valor);
  const ultima = useRef(0);
  const seguido = parado !== valor && Date.now() - ultima.current < DESCANSO;
  useEffect(() => {
    if (parado === valor) return;
    const seguiu = Date.now() - ultima.current < DESCANSO;
    ultima.current = Date.now();
    if (!seguiu) { setParado(valor); return; }
    const t = window.setTimeout(() => { ultima.current = 0; setParado(valor); }, DESCANSO);
    return () => window.clearTimeout(t);
  }, [valor]); // eslint-disable-line react-hooks/exhaustive-deps
  return seguido ? parado : valor;
}

/** Quanto a imagem nova leva para cobrir a de antes (styles/tv-movimento.css). */
const COBRE_MS = 900;
let vez = 0;

/**
 * A imagem de fundo: a nova aparece por cima da anterior quando termina de baixar.
 * `esperando`: a ficha do título ainda vem, e com ela a imagem definitiva. Espera um
 * pouco por ela em vez de baixar e abrir duas imagens de tela cheia seguidas.
 */
export function FundoTv({ src, esperando = false, apagado }: { src?: string | null; esperando?: boolean; apagado?: boolean }) {
  /** De baixo para cima. As de antes só saem quando a última já cobriu tudo: trocando no meio do caminho, nada pula. */
  const [camadas, setCamadas] = useState<{ n: number; url: string }[]>([]);
  const pedida = useRef("");
  /** Só andando de um cartão para outro é que se espera o controle parar. */
  const naHora = useRef(true);
  useEffect(() => {
    const url = imagemPara(src, "tela") ?? "";
    pedida.current = url;
    const demora = esperando ? 500 : naHora.current ? 0 : 140;
    naHora.current = esperando;
    if (!url) return; // sem imagem, fica a última
    const t = window.setTimeout(() => {
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.onload = () => { if (pedida.current === url) setCamadas((c) => (c.length && c[c.length - 1].url === url ? c : [...c.slice(-2), { n: ++vez, url }])); };
      img.src = enderecoDaImagem(url);
    }, demora);
    return () => window.clearTimeout(t);
  }, [src, esperando]);
  useEffect(() => {
    if (camadas.length < 2) return;
    const t = window.setTimeout(() => setCamadas((c) => c.slice(-1)), COBRE_MS);
    return () => window.clearTimeout(t);
  }, [camadas]);
  return (
    <div className={`tv-fundo${apagado ? " apagado" : ""}`} aria-hidden="true">
      {camadas.map((c) => <img key={c.n} className="entrando" src={c.url} alt="" referrerPolicy="no-referrer" />)}
      <i />
    </div>
  );
}

export function Vitrine({ item, ficha, grande, selo, acoes, dica }: {
  item: NaVitrine | null;
  ficha: TmdbDetails | null | undefined;
  /** O destaque do alto: mais espaço para o texto e os botões. */
  grande?: boolean;
  selo?: ReactNode;
  acoes?: ReactNode;
  dica?: ReactNode;
}) {
  if (!item) return <section className={`tv-vitrine${grande ? " grande" : ""}`} aria-hidden="true" />;
  const m = item.meta;
  const titulo = ficha?.title || m.name;
  const logo = ficha?.logo || m.logo || "";
  const nota = Number(m.imdbRating) > 0 ? m.imdbRating : ficha?.rating ? ficha.rating.toFixed(1) : "";
  const ano = ficha?.year || /\b(19|20)\d{2}\b/.exec(m.releaseInfo ?? "")?.[0] || m.releaseInfo || "";
  const tempo = m.type === "series" && ficha?.seasons ? `${ficha.seasons} temporada${ficha.seasons > 1 ? "s" : ""}` : duracao(ficha?.runtime) || m.runtime || "";
  const generos = (ficha?.genres ?? m.genres ?? []).slice(0, 2);
  // A sinopse do add-on costuma vir em inglês: espera um instante pela em português.
  const sinopse = ficha === undefined ? "" : ficha?.overview || m.description || "";
  const idade = ficha?.certification;
  return (
    <section className={`tv-vitrine${grande ? " grande" : ""}`} aria-live="polite">
      <div key={`${m.type}/${m.id}`} className="tv-vitrine-texto">
        {selo && <span className="tv-vitrine-selo">{selo}</span>}
        <LogoTitulo src={logo} alt={titulo} envolver={(img) => <h1 className="tv-vitrine-logo">{img}</h1>} senao={<h1>{titulo}</h1>} />
        <p className="tv-vitrine-linha">
          {nota && <span className="tv-nota">★ {nota}</span>}
          {idade && <span className="tv-idade" style={{ background: COR_IDADE[idade] ?? "#333" }}>{idade}</span>}
          {[item.linha, ano, tempo, ...(generos.length ? generos : [rotuloTipo(m.type)])].filter((t, i, l) => t && l.indexOf(t) === i).map((t, i) => <span key={i}>{t}</span>)}
        </p>
        {item.progresso !== undefined && <span className="tv-vitrine-progresso"><i style={{ width: `${Math.round(item.progresso * 100)}%` }} /></span>}
        <p className={`tv-vitrine-sinopse${ficha !== undefined && !sinopse ? " sem" : ""}`}>{sinopse}</p>
        {acoes && <div className="tv-vitrine-acoes" data-tv-linha="" data-tv-memoria="" data-tv-inicio="">{acoes}</div>}
        {dica && <p className="tv-vitrine-dica">{dica}</p>}
      </div>
    </section>
  );
}

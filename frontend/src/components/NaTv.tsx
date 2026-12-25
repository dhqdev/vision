/**
 * Jogar para a TV, do lado do celular (lib/naTv.ts): a escolha da TV, o
 * controle em tela cheia e a barrinha que fica quando ele é minimizado.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, errorMessage } from "../api";
import { imagemPara } from "../lib/imagens";
import { aoControlar, controlando, controlar, olharTv, pedirNaTv, tvsLigadas, type EstadoDaTv, type PedidoDaTv, type TvLigada } from "../lib/naTv";
import { noPlayer, startPlayback } from "../pages/Detail";
import { href, navigate, useRoute, withQuery } from "../router";
import { formatarTempo } from "./player/BarraDeTempo";
import { IconePulo } from "./player/SaltoLateral";
import "../styles/controle-tv.css";

export const IconeNaTv = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 17.5a3.5 3.5 0 0 1 3.5 3.5M3 13.6A7.4 7.4 0 0 1 10.4 21M3 9.7A11.3 11.3 0 0 1 14.3 21" /><path d="M6 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-2.6" />
  </svg>
);
const Xis = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;

/** "Em qual TV?": mais de uma, uma que já está passando outra coisa, ou nenhuma. */
export function EscolherTv({ tvs: iniciais, enviando, aoEscolher, outros, aoFechar }: {
  tvs: TvLigada[];
  enviando: string | null;
  aoEscolher: (tv: TvLigada) => void;
  /** Chromecast ou AirPlay, quando há um na rede. */
  outros?: () => void;
  aoFechar: () => void;
}) {
  const [tvs, setTvs] = useState(iniciais);
  // Quem lê "abra o Vision na TV" vai lá e abre: ela aparece aqui sozinha.
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) void tvsLigadas().then(setTvs, () => undefined); }, 3000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); aoFechar(); } };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [aoFechar]);
  return (
    <div className="ntv-fundo" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) aoFechar(); }}>
      <section className="ntv-folha" role="dialog" aria-modal="true" aria-label="Assistir na TV">
        <header><h3>Assistir na TV</h3><button type="button" onClick={aoFechar} aria-label="Fechar"><Xis /></button></header>
        {tvs.map((t) => (
          <button key={t.id} type="button" className="ntv-opcao" disabled={!!enviando} onClick={() => aoEscolher(t)}>
            <IconeNaTv />
            <span><b>{t.name}</b><small>{enviando === t.id ? "Enviando…" : t.state ? `Passando agora: ${t.state.nome}. Toque para trocar.` : "Vision aberto"}</small></span>
          </button>
        ))}
        {!tvs.length && (
          <div className="ntv-vazio">
            <b>Nenhuma TV com o Vision aberto</b>
            <p>Abra o Vision na TV, com esta mesma conta. Ela aparece aqui sozinha.</p>
          </div>
        )}
        {outros && <button type="button" className="ntv-opcao" onClick={outros}><IconeNaTv /><span><b>Chromecast ou AirPlay</b><small>Outro aparelho nesta rede</small></span></button>}
      </section>
    </div>
  );
}

/** Onde o vídeo está agora: a última posição que a TV contou, mais o tempo que passou. */
function useRelogio(e: EstadoDaTv | null, em: number) {
  const [, bater] = useState(0);
  const anda = !!e && e.tocando && !e.carregando;
  useEffect(() => {
    if (!anda) return;
    const id = window.setInterval(() => bater((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [anda, em]);
  if (!e) return 0;
  const t = e.posicao + (anda ? (Date.now() - em) / 1000 : 0);
  return Math.max(0, e.duracao > 0 ? Math.min(t, e.duracao) : t);
}

/** Quanto a TV tem para começar a tocar antes de o controle dizer que não deu. */
const PRAZO_PARA_ABRIR = 25_000;

function Controle({ tvId }: { tvId: string }) {
  const c = controlando()!;
  const rota = useRoute();
  const [estado, setEstado] = useState<EstadoDaTv | null>(null);
  const [em, setEm] = useState(0);
  const [saiu, setSaiu] = useState(false);
  const [parou, setParou] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);
  const jaTocou = useRef(false);

  useEffect(() => {
    let vivo = true;
    let rev: number | undefined;
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      let sumiu = 0;
      while (vivo) {
        if (document.hidden) { await pausa(800); rev = undefined; continue; }
        try {
          const v = await olharTv(tvId, rev);
          if (!vivo) return;
          rev = v.rev;
          sumiu = 0;
          setSaiu(false);
          setEstado(v.state);
          setEm(Date.now() - v.age);
          if (v.state) { jaTocou.current = true; setParou(false); }
          else if (jaTocou.current || Date.now() - c.desde > PRAZO_PARA_ABRIR) setParou(true);
          else { await pausa(500); }
        } catch (e) {
          if (!vivo) return;
          // Uma volta sem resposta acontece (o servidor reiniciou, a TV piscou); três, ela saiu.
          if (e instanceof ApiError && e.status === 404 && ++sumiu >= 3) setSaiu(true);
          rev = undefined;
          await pausa(sumiu > 3 ? 5000 : 1500);
        }
      }
    })();
    return () => { vivo = false; };
  }, [tvId, c.desde]);

  const t = useRelogio(estado, em);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const pedir = useCallback((p: PedidoDaTv, ja?: Partial<EstadoDaTv>) => {
    setRecado(null);
    if (ja) { setEstado((e) => e && { ...e, ...ja }); setEm(Date.now()); }
    return pedirNaTv(tvId, p).then((ok) => { if (!ok) setRecado("A TV não respondeu. Tente de novo."); return ok; }, (e) => { setRecado(errorMessage(e)); return false; });
  }, [tvId]);

  // Acabou, ou a pessoa saiu do vídeo na TV: a barrinha some sozinha.
  const acabou = saiu || parou;
  useEffect(() => {
    if (!acabou || c.aberto) return;
    const id = window.setTimeout(() => controlar(null), 4000);
    return () => clearTimeout(id);
  }, [acabou, c.aberto]);
  useEffect(() => {
    if (!c.aberto) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); controlar({ ...c, aberto: false }); } };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [c]);

  const nome = estado?.nome ?? c.play?.name ?? "Vision na TV";
  const episodio = estado ? estado.episodio : c.play?.episodeLabel;
  const capa = estado?.poster ?? c.play?.poster;
  const fundo = estado?.fundo ?? c.play?.fundo;
  const situacao = saiu ? "A TV saiu do Vision" : parou ? "Nada passando agora" : estado?.erro ? estado.erro : !estado ? "Abrindo na TV…" : estado.carregando ? "Carregando…" : estado.tocando ? "Passando agora" : "Pausado";
  const alternar = () => { if (estado) void pedir({ type: estado.tocando ? "pause" : "resume" }, { tocando: !estado.tocando, posicao: t }); };

  /** De volta para este aparelho, do ponto em que a TV está. */
  const trazer = async () => {
    const { play } = c;
    const p = t;
    const e = estado;
    if (e) await pedir({ type: "stop" });
    controlar(null);
    if (play && (!e || e.videoId === play.videoId)) startPlayback({ ...play, resumeAt: e ? p : play.resumeAt, noMeio: true, voltarPara: undefined, aviso: undefined });
    else if (e) navigate(withQuery(href("detail", e.type, e.id).slice(1), { video: e.videoId, play: 1 })); // a TV já foi para outro episódio
  };

  if (!c.aberto) {
    if (rota.parts[0] === "player" || noPlayer()) return null;
    return (
      <div className="ntv-barra">
        <button type="button" className="ntv-barra-abrir" onClick={() => controlar({ ...c, aberto: true })} aria-label={`Controle da TV: ${nome}`}>
          {capa ? <img src={imagemPara(capa, "capa")} alt="" referrerPolicy="no-referrer" /> : <IconeNaTv />}
          <span><b>{nome}</b><small>{c.tv.name} · {situacao}</small></span>
        </button>
        {estado && !estado.erro && !acabou && <button type="button" className="ntv-barra-botao" onClick={alternar} aria-label={estado.tocando ? "Pausar na TV" : "Continuar na TV"}><PlayPausa tocando={estado.tocando} /></button>}
        <button type="button" className="ntv-barra-botao" onClick={() => controlar(null)} aria-label="Fechar o controle (a TV continua)"><Xis /></button>
      </div>
    );
  }
  const mostrado = arrastando ?? t;
  return (
    <div className="ntv-controle" role="dialog" aria-modal="true" aria-label="Controle da TV">
      {fundo && <img className="ntv-controle-fundo" src={imagemPara(fundo, "borrada")} alt="" aria-hidden="true" referrerPolicy="no-referrer" />}
      <header>
        <button type="button" className="ntv-redondo" onClick={() => controlar({ ...c, aberto: false })} aria-label="Minimizar o controle">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <span><small>Passando na TV</small><b>{c.tv.name}</b></span>
        <i />
      </header>
      <div className="ntv-meio">
        {capa && <img className="ntv-capa" src={imagemPara(capa, "capa")} alt="" referrerPolicy="no-referrer" />}
        <h2>{nome}</h2>
        {episodio && <p>{episodio}</p>}
        <p className="ntv-situacao" role="status">{recado ?? situacao}</p>
      </div>
      {!acabou && !estado?.erro && (
        <>
          {!estado?.aoVivo && (
            <div className="ntv-tempo">
              <input type="range" min={0} max={Math.max(1, Math.floor(estado?.duracao ?? 0))} step={1} value={Math.floor(mostrado)} disabled={!estado?.duracao} aria-label="Ponto do vídeo"
                aria-valuetext={formatarTempo(mostrado)} style={{ "--ntv-ate": `${estado?.duracao ? (mostrado / estado.duracao) * 100 : 0}%` } as React.CSSProperties}
                onChange={(e) => setArrastando(Number(e.target.value))}
                onPointerUp={() => { if (arrastando !== null) void pedir({ type: "seek", position: arrastando }, { posicao: arrastando }); setArrastando(null); }}
                onKeyUp={() => { if (arrastando !== null) void pedir({ type: "seek", position: arrastando }, { posicao: arrastando }); setArrastando(null); }} />
              <div><span>{formatarTempo(mostrado)}</span><span>{estado?.duracao ? formatarTempo(estado.duracao) : ""}</span></div>
            </div>
          )}
          <div className="ntv-botoes">
            {!estado?.aoVivo && <button type="button" className="ntv-pulo" disabled={!estado} onClick={() => void pedir({ type: "skip", seconds: -10 }, { posicao: Math.max(0, t - 10) })} aria-label="Voltar 10 segundos"><IconePulo sentido={-1} segundos={10} /></button>}
            <button type="button" className="ntv-play" disabled={!estado} onClick={alternar} aria-label={estado?.tocando ? "Pausar" : "Continuar"}>{!estado || estado.carregando ? <span className="ntv-girando" /> : <PlayPausa tocando={estado.tocando} />}</button>
            {!estado?.aoVivo && <button type="button" className="ntv-pulo" disabled={!estado} onClick={() => void pedir({ type: "skip", seconds: 10 }, { posicao: t + 10 })} aria-label="Avançar 10 segundos"><IconePulo sentido={1} segundos={10} /></button>}
          </div>
        </>
      )}
      <footer>
        {estado?.proximo && !acabou && <button type="button" className="ntv-acao" onClick={() => void pedir({ type: "next" }, { carregando: true })}>Próximo episódio</button>}
        <button type="button" className="ntv-acao principal" onClick={() => void trazer()}>Continuar neste aparelho</button>
        {acabou ? <button type="button" className="ntv-acao" onClick={() => controlar(null)}>Fechar</button>
          : <button type="button" className="ntv-acao" onClick={() => { void pedir({ type: "stop" }).then((ok) => { if (ok) controlar(null); }); }}>Parar na TV</button>}
      </footer>
    </div>
  );
}

const PlayPausa = ({ tocando }: { tocando: boolean }) => tocando
  ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>
  : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>;

export function RaizNaTv() {
  const c = useSyncExternalStore(aoControlar, controlando);
  return c ? <Controle key={`${c.tv.id}:${c.desde}`} tvId={c.tv.id} /> : null;
}

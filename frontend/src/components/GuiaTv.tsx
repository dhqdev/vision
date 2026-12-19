/**
 * Guia de programação da TV ao vivo, como no Ovion: o cartão do canal com o
 * que passa agora (e a barra do quanto já foi), a programação do canal que
 * está tocando e a grade de canais por horário — coluna de canais e régua
 * presas com `position: sticky`, a linha vermelha do "agora" e um toque no
 * programa para ver a sinopse.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { enc, get } from "../api";
import { CuboCarregando } from "./Carregando";
import type { TvChannel, TvProgram } from "../types";
import { createPortal } from "react-dom";
import "../styles/guia-tv.css";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;

export const hora = (iso: string | number | Date) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** 0–100: quanto do programa já passou. */
export function progresso(p: TvProgram, agora = Date.now()): number {
  const ini = Date.parse(p.start);
  const fim = Date.parse(p.end);
  if (!(fim > ini)) return 0;
  return Math.max(0, Math.min(100, ((agora - ini) / (fim - ini)) * 100));
}

/** Relógio que anda de minuto em minuto (a barra do "agora" e os progressos). */
export function useAgora(passo = 30_000): number {
  const [t, setT] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setT(Date.now()), passo);
    return () => window.clearInterval(id);
  }, [passo]);
  return t;
}

function corDe(nome: string): string {
  let h = 0;
  for (const c of nome) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `${h}`;
}
const iniciais = (nome: string) =>
  nome.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join("").toUpperCase() || "TV";

export function LogoCanal({ c, className = "" }: { c: { name: string; logo?: string; poster?: string }; className?: string }) {
  const [quebrou, setQuebrou] = useState(false);
  const src = !quebrou && (c.logo || c.poster);
  return (
    <span className={`gt-logo ${className}`} style={{ "--matiz": corDe(c.name) } as CSSProperties}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} /> : <b aria-hidden="true">{iniciais(c.name)}</b>}
    </span>
  );
}

/** O cartão do canal: logo, nome e o programa no ar com a barra de progresso. */
export const CartaoCanalTv = memo(function CartaoCanalTv({ c, tocando, aoTocar }: { c: TvChannel; tocando: boolean; aoTocar: (c: TvChannel) => void }) {
  const agora = useAgora(60_000);
  const no = c.now && Date.parse(c.now.end) > agora ? c.now : c.next && Date.parse(c.next.start) <= agora ? c.next : c.now;
  return (
    <button type="button" className={`gt-cartao${tocando ? " tocando" : ""}`} onClick={() => aoTocar(c)} aria-pressed={tocando}
      aria-label={`${tocando ? "Tocando" : "Assistir"} ${c.name}${no ? `: agora ${no.title}` : ""}`}>
      <span className="gt-cartao-topo">
        <LogoCanal c={c} />
        <span className="gt-cartao-nome">
          <strong>{c.name}</strong>
          {tocando ? <small className="gt-noar"><i /> No ar</small> : no ? <small>{hora(no.start)} – {hora(no.end)}</small> : <small>Ao vivo</small>}
        </span>
      </span>
      {no ? (
        <span className="gt-cartao-agora">
          <span className="gt-cartao-programa">{no.title}</span>
          <span className="gt-barra" aria-hidden="true"><i style={{ width: `${progresso(no, agora)}%` }} /></span>
          {c.next && c.next !== no && <span className="gt-cartao-seguir">A seguir · {hora(c.next.start)} {c.next.title}</span>}
        </span>
      ) : (
        <span className="gt-cartao-agora sem">
          <span className="gt-cartao-programa">{c.genres?.slice(0, 2).join(" · ") || "Programação ao vivo"}</span>
        </span>
      )}
    </button>
  );
});

/** A programação do canal que está tocando: agora, a seguir e o resto do dia. */
export function ProgramacaoDoCanal({ nome }: { nome: string }) {
  const [lista, setLista] = useState<TvProgram[] | null>(null);
  const agora = useAgora();
  useEffect(() => {
    let vivo = true;
    setLista(null);
    get<{ programs: TvProgram[] }>(`/api/tv/guide?name=${enc(nome)}&hours=18`)
      .then((r) => vivo && setLista(r.programs))
      .catch(() => vivo && setLista([]));
    return () => { vivo = false; };
  }, [nome]);
  const futuros = useMemo(() => (lista ?? []).filter((p) => Date.parse(p.end) > agora).slice(0, 12), [lista, agora]);
  if (lista === null) return <div className="gt-prog-lista carregando"><CuboCarregando tamanho="mini" /> Carregando a programação…</div>;
  if (futuros.length === 0) return null;
  return (
    <section className="gt-prog-lista" aria-label={`Programação de ${nome}`}>
      <h3>Programação</h3>
      <ol>
        {futuros.map((p, i) => {
          const noAr = Date.parse(p.start) <= agora;
          return (
            <li key={p.start + p.title} className={noAr ? "noar" : ""}>
              <time>{hora(p.start)}</time>
              <div>
                <b>{p.title}</b>
                {noAr && <span className="gt-barra" aria-hidden="true"><i style={{ width: `${progresso(p, agora)}%` }} /></span>}
                {(noAr || i < 2) && p.description && <p>{p.description}</p>}
                {p.category && <small>{p.category}</small>}
              </div>
              {noAr && <span className="gt-selo-agora">AGORA</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ───────────── A grade por horário ───────────── */

interface Medidas { canal: number; linha: number; ppm: number }
const medidasDaTela = (): Medidas => (window.innerWidth <= 640 ? { canal: 96, linha: 64, ppm: 3.2 } : { canal: 200, linha: 68, ppm: 4.4 });
const JANELA_PASSADO = HORA;
const JANELA_FUTURO = 12 * HORA;

export function GradeProgramacao({ canais, tocando, aoTocar }: { canais: TvChannel[]; tocando: string; aoTocar: (c: TvChannel) => void }) {
  const [medidas, setMedidas] = useState(medidasDaTela);
  const [grade, setGrade] = useState<Record<string, TvProgram[]> | null>(null);
  const [aberto, setAberto] = useState<{ c: TvChannel; p: TvProgram } | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  // Quanto a grade andou para o lado: o nome do programa que começou antes da
  // borda visível acompanha a rolagem, em vez de sumir atrás da coluna de canais.
  const [rolado, setRolado] = useState(0);
  const quadroPendente = useRef(0);
  const agora = useAgora();
  const inicio = useMemo(() => {
    const d = new Date(Date.now() - JANELA_PASSADO);
    d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
    return d.getTime();
  }, []);
  const fim = inicio + JANELA_PASSADO + JANELA_FUTURO;
  const nomes = useMemo(() => canais.slice(0, 80).map((c) => c.name), [canais]);

  useEffect(() => {
    const f = () => setMedidas(medidasDaTela());
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  useEffect(() => {
    if (!nomes.length) { setGrade({}); return; }
    let vivo = true;
    setGrade(null);
    get<{ channels: Record<string, TvProgram[]> }>(`/api/tv/guide?hours=13&${nomes.map((n) => `name=${enc(n)}`).join("&")}`)
      .then((r) => vivo && setGrade(r.channels))
      .catch(() => vivo && setGrade({}));
    return () => { vivo = false; };
  }, [nomes]);

  // Abre já no "agora" (um pouco antes, para ver o que acabou de começar).
  useLayoutEffect(() => {
    const el = rolagem.current;
    if (!el || !grade) return;
    el.scrollLeft = Math.max(0, ((Date.now() - inicio) / MINUTO) * medidas.ppm - 40);
    setRolado(el.scrollLeft);
  }, [grade, inicio, medidas.ppm]);

  const aoRolar = () => {
    if (quadroPendente.current) return;
    quadroPendente.current = requestAnimationFrame(() => {
      quadroPendente.current = 0;
      setRolado(rolagem.current?.scrollLeft ?? 0);
    });
  };
  useEffect(() => () => cancelAnimationFrame(quadroPendente.current), []);

  useEffect(() => {
    if (!aberto) return;
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(null); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [aberto]);

  const largura = ((fim - inicio) / MINUTO) * medidas.ppm;
  const marcas = useMemo(() => {
    const out: number[] = [];
    for (let t = inicio; t < fim; t += 30 * MINUTO) out.push(t);
    return out;
  }, [inicio, fim]);
  const x = (t: number) => ((Math.max(inicio, Math.min(fim, t)) - inicio) / MINUTO) * medidas.ppm;
  const irParaAgora = () => rolagem.current?.scrollTo({ left: Math.max(0, x(Date.now()) - 40), behavior: "smooth" });

  if (!grade) return <div className="gt-grade-carregando"><CuboCarregando texto="Montando a grade de programação" /></div>;
  const comGuia = canais.filter((c) => (grade[c.name]?.length ?? 0) > 0);
  if (comGuia.length === 0) return <p className="av-aviso">Estes canais ainda não têm programação no guia.</p>;

  return (
    <div className="gt-grade-caixa" style={{ "--gt-canal": `${medidas.canal}px`, "--gt-linha": `${medidas.linha}px` } as CSSProperties}>
      <div className="gt-grade-acoes">
        <span className="gt-hoje">{new Date(agora).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</span>
        <button type="button" className="av-botao" onClick={irParaAgora}>Agora</button>
      </div>
      <div className="gt-rolagem" ref={rolagem} onScroll={aoRolar}>
        <div className="gt-quadro" style={{ width: medidas.canal + largura }}>
          <div className="gt-regua">
            <span className="gt-canto">Canal</span>
            <div className="gt-marcas" style={{ width: largura }}>
              {marcas.map((t) => <span key={t} style={{ left: x(t) }}>{hora(t)}</span>)}
            </div>
          </div>
          {comGuia.map((c) => {
            const id = `${c.type}/${c.id}`;
            return (
              <div key={id} className={`gt-linha${tocando === id ? " tocando" : ""}`}>
                <button type="button" className="gt-linha-canal" onClick={() => aoTocar(c)} title={`Assistir ${c.name}`}>
                  <LogoCanal c={c} />
                  <span>{c.name}</span>
                </button>
                <div className="gt-linha-programas" style={{ width: largura }}>
                  {(grade[c.name] ?? []).filter((p) => Date.parse(p.end) > inicio && Date.parse(p.start) < fim).map((p) => {
                    const ini = Date.parse(p.start);
                    const fimP = Date.parse(p.end);
                    const noAr = ini <= agora && fimP > agora;
                    const passou = fimP <= agora;
                    const esq = x(ini);
                    const larg = Math.max(2, x(fimP) - esq - 3);
                    const recuo = Math.max(0, Math.min(rolado - esq, larg - 90));
                    return (
                      <button key={p.start + p.title} type="button"
                        className={`gt-programa${noAr ? " noar" : ""}${passou ? " passou" : ""}`}
                        style={{ left: esq, width: larg, paddingLeft: 10 + recuo }}
                        onClick={() => setAberto({ c, p })} title={`${hora(p.start)} – ${hora(p.end)} · ${p.title}`}>
                        {noAr && <span className="gt-programa-progresso" style={{ width: `${progresso(p, agora)}%` }} aria-hidden="true" />}
                        <b>{p.title}</b>
                        <small>{hora(p.start)} – {hora(p.end)}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {agora >= inicio && agora <= fim && <span className="gt-agora-linha" style={{ left: medidas.canal + x(agora) }} aria-hidden="true" />}
        </div>
      </div>

      {aberto && createPortal(
        <div className="gt-detalhe-fundo" onClick={() => setAberto(null)}>
          <div className="gt-detalhe" role="dialog" aria-label={aberto.p.title} onClick={(e) => e.stopPropagation()}>
            <div className="gt-detalhe-canal"><LogoCanal c={aberto.c} /> {aberto.c.name}</div>
            <h3>{aberto.p.title}</h3>
            <p className="gt-detalhe-hora">
              {hora(aberto.p.start)} – {hora(aberto.p.end)}
              {Date.parse(aberto.p.start) <= agora && Date.parse(aberto.p.end) > agora && <span className="gt-selo-agora">AGORA</span>}
              {aberto.p.category && <span className="gt-tag">{aberto.p.category}</span>}
            </p>
            {Date.parse(aberto.p.start) <= agora && Date.parse(aberto.p.end) > agora && (
              <span className="gt-barra larga" aria-hidden="true"><i style={{ width: `${progresso(aberto.p, agora)}%` }} /></span>
            )}
            <p className="gt-detalhe-sinopse">{aberto.p.description || "Sem sinopse para este programa."}</p>
            <div className="gt-detalhe-acoes">
              <button type="button" className="av-botao av-botao-forte" onClick={() => { aoTocar(aberto.c); setAberto(null); }}>▶ Assistir {aberto.c.name}</button>
              <button type="button" className="av-botao" onClick={() => setAberto(null)}>Fechar</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

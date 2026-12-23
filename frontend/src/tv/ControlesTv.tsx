/**
 * Os controles do player na TV. Escondidos: os lados procuram um ponto do
 * vídeo, OK pausa, cima e baixo mostram os botões. À vista: as setas andam
 * pelos botões e, na barra, os lados procuram. Voltar esconde; de novo, sai.
 * A reprodução em si é do player do site (pages/Player).
 */
import { LogoTitulo } from "../components/LogoTitulo";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Pagina } from "../components/AjustesDoPlayer";
import { formatarTempo } from "../components/player/BarraDeTempo";
import { aoTeclar, aoVoltar, focar, focoAtual } from "./controle";
import { aoApertarMidia } from "./tv";

export interface DadosDosControles {
  titulo: string;
  logo?: string;
  subtitulo?: string;
  /** O vídeo ainda está abrindo (a tela de abertura está na frente). */
  abrindo: boolean;
  visivel: boolean;
  mostrar: () => void;
  esconder: () => void;
  /** Um painel por cima (ajustes, sugestões, uma pergunta): as teclas são dele. */
  ocupado: boolean;
  tocando: boolean;
  aoVivo: boolean;
  atual: number;
  total: number;
  carregado: number;
  velocidade: number;
  /** Segundos de cada toque nas setas. */
  passo: number;
  irPara: (t: number) => void;
  alternar: () => void;
  /** O navegador da TV abriu o vídeo mudo: qualquer tecla liga o som. */
  mudo: boolean;
  ligarSom: () => void;
  proximo?: string;
  aoProximo: () => void;
  audio?: string;
  legenda?: string;
  comServidores: boolean;
  /** Internet lenta: a versão mais leve oferecida. */
  leve?: string;
  aoLeve: () => void;
  abrir: (p: Pagina) => void;
  aoSugestoes?: () => void;
  sair: () => void;
}

/** Segurando a seta, os passos crescem: um filme inteiro passa em poucos segundos. */
const multiplo = (n: number) => (n < 6 ? 1 : n < 15 ? 2 : n < 30 ? 3 : 6);
const hora = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const t = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const I: Record<string, ReactNode> = {
  play: <svg {...t} fill="currentColor" stroke="none"><path d="M7.5 4.9v14.2a.9.9 0 0 0 1.4.8l11-7.1a.9.9 0 0 0 0-1.6l-11-7.1a.9.9 0 0 0-1.4.8z" /></svg>,
  pausa: <svg {...t} fill="currentColor" stroke="none"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2" /><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" /></svg>,
  inicio: <svg {...t}><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4.5h4.5" /></svg>,
  proximo: <svg {...t}><path d="M6 5.5v13l10-6.5z" fill="currentColor" /><path d="M19 5.5v13" /></svg>,
  audio: <svg {...t}><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" /><path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.6a7.6 7.6 0 0 1 0 10.8" /></svg>,
  legendas: <svg {...t}><rect x="2.5" y="4.5" width="19" height="15" rx="2.5" /><path d="M6.5 12.5h4M13 12.5h4.5M6.5 15.5h7M15.5 15.5h2" /></svg>,
  servidor: <svg {...t}><path d="M7 19a4.8 4.8 0 0 1-.9-9.5A6.4 6.4 0 0 1 18.4 8.4 5.4 5.4 0 0 1 17.4 19z" /></svg>,
  mais: <svg {...t}><rect x="3" y="5" width="7" height="14" rx="1.5" /><rect x="14" y="5" width="7" height="14" rx="1.5" /></svg>,
  ajustes: <svg {...t}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></svg>,
};

export function ControlesTv(p: DadosDosControles) {
  const play = useRef<HTMLButtonElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  /** O ponto que a pessoa está procurando (null: não está). */
  const [alvo, setAlvo] = useState<number | null>(null);
  const passos = useRef({ n: 0, sentido: 0, relogio: 0 });
  const d = useRef({ ...p, alvo });
  d.current = { ...p, alvo };

  const largar = useCallback((ir: boolean) => {
    const a = d.current.alvo;
    window.clearTimeout(passos.current.relogio);
    passos.current.n = 0;
    d.current.alvo = null;
    setAlvo(null);
    if (ir && a !== null) d.current.irPara(a);
  }, []);
  const procurar = useCallback((sentido: 1 | -1, vezes = 1) => {
    const { atual, total, passo } = d.current;
    if (d.current.aoVivo || !total) return;
    const s = passos.current;
    s.n = s.sentido === sentido ? s.n + 1 : 0;
    s.sentido = sentido;
    const novo = Math.max(0, Math.min(total - 2, (d.current.alvo ?? atual) + sentido * passo * multiplo(s.n) * vezes));
    d.current.alvo = novo;
    setAlvo(novo);
    // O vídeo só pula quando a pessoa para de apertar: cada pulo faz a fonte recomeçar.
    window.clearTimeout(s.relogio);
    s.relogio = window.setTimeout(() => largar(true), 800);
  }, [largar]);
  useEffect(() => {
    // Os controles começam escondidos: o foco já fica no play, para a primeira tecla.
    focar(play.current, { rolar: false });
    const s = passos.current;
    return () => window.clearTimeout(s.relogio);
  }, []);

  useEffect(() => aoTeclar((tecla) => {
    const c = d.current;
    if (c.ocupado) return false;
    if (tecla === "MediaTrackNext" && c.proximo) { c.aoProximo(); return true; }
    if (tecla === "MediaTrackPrevious" && !c.aoVivo) { c.irPara(0); c.mostrar(); return true; }
    const seta = tecla.indexOf("Arrow") === 0;
    if (!seta && tecla !== "Enter" && tecla !== " ") return false;
    if (c.mudo) {
      c.ligarSom();
      if (!seta) { c.mostrar(); return true; }
    }
    if (c.abrindo) return true;
    if (tecla === "Enter" || tecla === " ") {
      if (c.alvo !== null) { largar(true); c.mostrar(); return true; }
      const naBarra = focoAtual() === barra.current;
      if (!c.visivel || naBarra) { c.alternar(); c.mostrar(); if (!naBarra) focar(play.current); return true; }
      c.mostrar();
      return false;
    }
    if (tecla === "ArrowLeft" || tecla === "ArrowRight") {
      const naBarra = focoAtual() === barra.current;
      const escondido = !c.visivel;
      c.mostrar();
      if (!escondido && !naBarra && c.alvo === null) return false;
      if (escondido) focar(c.aoVivo ? play.current : barra.current);
      procurar(tecla === "ArrowLeft" ? -1 : 1);
      return true;
    }
    if (c.alvo !== null) largar(true);
    if (!c.visivel) { c.mostrar(); focar(play.current); return true; }
    c.mostrar();
    return false;
  }), [largar, procurar]);

  useEffect(() => aoVoltar(() => {
    const c = d.current;
    if (c.ocupado) return false;
    if (c.alvo !== null) { largar(false); return true; }
    if (c.visivel && c.tocando && !c.abrindo) { c.esconder(); return true; }
    c.sair();
    return true;
  }), [largar]);

  useEffect(() => aoApertarMidia((a) => {
    const c = d.current;
    if (a === "parar") { c.sair(); return true; }
    if (a === "avancar" || a === "retroceder") { c.mostrar(); procurar(a === "avancar" ? 1 : -1, 3); return true; }
    if (a === "alternar" || (a === "play" && !c.tocando) || (a === "pausa" && c.tocando)) c.alternar();
    c.mostrar();
    return true;
  }), [procurar]);

  const ponto = alvo ?? p.atual;
  const pct = (v: number) => (p.total ? Math.max(0, Math.min(100, (v / p.total) * 100)) : 0);
  const falta = Math.max(0, p.total - ponto);
  const botao = (chave: string, texto: string, f: () => void, valor?: string) => (
    <button key={chave} type="button" className="tvp-botao" onClick={f}>{I[chave]}<span>{texto}{valor && <small>{valor}</small>}</span></button>
  );
  return (
    <div className={`tvp${p.visivel && !p.abrindo && !p.ocupado ? " visivel" : ""}${alvo !== null ? " procurando" : ""}`} onClick={(e) => e.stopPropagation()}>
      <div className="tvp-titulo">
        <LogoTitulo src={p.logo} alt={p.titulo} senao={<strong>{p.titulo}</strong>} />
        {p.subtitulo && <span>{p.subtitulo}</span>}
      </div>
      {!p.aoVivo && p.total > 0 && <p className="tvp-fim">Termina às {hora(new Date(Date.now() + (falta / (p.velocidade || 1)) * 1000))}</p>}
      <div className="tvp-pilha" data-tv-pilha="" data-tv-parado="">
        {p.aoVivo ? <p className="tvp-aovivo"><i /> AO VIVO</p> : (
          <div ref={barra} className="tvp-barra" role="slider" aria-label="Ponto do vídeo" tabIndex={0} aria-valuemin={0} aria-valuemax={Math.round(p.total)} aria-valuenow={Math.round(ponto)}
            aria-valuetext={`${formatarTempo(ponto)} de ${formatarTempo(p.total)}`} data-tv-setas=""
            onClick={(e) => {
              // Controle com ponteiro (LG): clicar na barra vai para o ponto.
              if (e.detail < 1 || !p.total) return;
              const r = e.currentTarget.getBoundingClientRect();
              p.irPara(((e.clientX - r.left) / r.width) * p.total);
            }}>
            <span className="tvp-trilho">
              <i className="tvp-carregado" style={{ width: `${Math.max(p.carregado, pct(ponto))}%` }} />
              <i className="tvp-tocado" style={{ width: `${pct(ponto)}%` }} />
            </span>
            <span className="tvp-bola" style={{ left: `${pct(ponto)}%` }}>
              {alvo !== null && <b>{formatarTempo(alvo)}<small>{alvo >= p.atual ? "+" : "−"}{formatarTempo(Math.abs(alvo - p.atual))}</small></b>}
            </span>
            <span className="tvp-tempos"><span>{formatarTempo(ponto)}</span><span>−{formatarTempo(falta)}</span></span>
          </div>
        )}
        <div className="tvp-botoes" data-tv-linha="" data-tv-memoria="">
          <button ref={play} type="button" className="tvp-botao tvp-play" data-tv-inicio="" onClick={p.alternar} aria-label={p.tocando ? "Pausar" : "Continuar"}>{p.tocando ? I.pausa : I.play}</button>
          {p.leve && botao("servidor", `Internet lenta: usar ${p.leve}`, p.aoLeve)}
          {p.proximo && botao("proximo", "Próximo episódio", p.aoProximo)}
          {!p.aoVivo && p.atual > 60 && botao("inicio", "Do início", () => p.irPara(0))}
          {p.audio && botao("audio", "Áudio", () => p.abrir("audio"), p.audio)}
          {botao("legendas", "Legendas", () => p.abrir("legendas"), p.legenda)}
          {p.comServidores && !p.leve && botao("servidor", "Travou? Troque", () => p.abrir("servidor"))}
          {p.aoSugestoes && botao("mais", "Mais títulos", p.aoSugestoes)}
          {botao("ajustes", "Ajustes", () => p.abrir("inicio"))}
        </div>
      </div>
    </div>
  );
}

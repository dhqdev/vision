/**
 * Os controles do player na TV. Escondidos: os lados procuram um ponto do
 * vídeo, OK pausa, cima e baixo mostram os botões. À vista: as setas andam
 * pelos botões e, na barra, os lados procuram. Voltar esconde; de novo, sai.
 * A reprodução em si é do player do site (pages/Player).
 *
 * Procurando um ponto, o filme espera parado e uma caixinha sobre a barra mostra
 * a imagem de onde a pessoa está (tv/quadros). OK continua dali; Voltar desiste
 * e o filme segue de onde estava; quem só para de apertar, vai para lá também.
 */
import { LogoTitulo } from "../components/LogoTitulo";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import type { Pagina } from "../components/AjustesDoPlayer";
import { formatarTempo } from "../components/player/BarraDeTempo";
import { aoTeclar, aoVoltar, focar, focoAtual } from "./controle";
import { criarQuadros, type Quadros } from "./quadros";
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
  /** Pula para o ponto; `tocar`: e sai da pausa. */
  irPara: (t: number, tocar?: boolean) => void;
  alternar: () => void;
  /** A sonda da fonte no servidor, de onde saem as imagens do filme (sem ela, a caixinha mostra só o tempo). */
  sonda?: string;
  /** Torrent: cada imagem nova é um pedaço do filme que o servidor baixa. */
  poupar: boolean;
  /** A pessoa começou a procurar um ponto (o filme pausa) ou acabou (`tocar`: e ele segue). */
  aoProcurar: (sim: boolean, tocar: boolean) => void;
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
/** A largura da barra e a metade da caixinha, com imagem e só com o tempo (styles/tv-player.css). */
const BARRA = 1740, MEIA_IMAGEM = 228, MEIO_TEMPO = 110;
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

/** A imagem já baixada entra inteira na caixinha: trocar o endereço de uma só piscava na TV antiga. */
function Quadro({ img }: { img?: HTMLImageElement }) {
  const caixa = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const c = caixa.current;
    if (!c || c.firstChild === (img ?? null)) return;
    if (c.firstChild) c.removeChild(c.firstChild);
    if (img) c.appendChild(img);
  }, [img]);
  return <div ref={caixa} className="tvp-quadro" />;
}

export function ControlesTv(p: DadosDosControles) {
  const play = useRef<HTMLButtonElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  /** O ponto que a pessoa está procurando (null: não está). */
  const [alvo, setAlvo] = useState<number | null>(null);
  /** Controle com ponteiro (LG): o ponto da barra embaixo dele. */
  const [mouse, setMouse] = useState<number | null>(null);
  const passos = useRef({ n: 0, sentido: 0, em: 0, relogio: 0, tocava: false, mouseX: -1, semMouse: 0 });
  const d = useRef({ ...p, alvo });
  d.current = { ...p, alvo };

  const quadros = useRef<Quadros | null>(null);
  const [, redesenhar] = useReducer((n: number) => n + 1, 0);
  const { sonda, poupar } = p;
  useEffect(() => {
    if (!sonda) return;
    const q = criarQuadros(sonda, poupar, redesenhar);
    quadros.current = q;
    return () => { quadros.current = null; q.fechar(); };
  }, [sonda, poupar]);
  const andando = p.tocando && !p.abrindo;
  useEffect(() => {
    if (!andando) return;
    const r = window.setTimeout(() => quadros.current?.abrir(), 8000);
    return () => window.clearTimeout(r);
  }, [andando, sonda]);

  /** Onde o filme continua: na imagem da caixinha, quando ela fica a menos de meio passo do ponto (e aí ele começa na hora). */
  const destino = (t: number) => {
    const k = quadros.current?.perto(t) ?? null;
    return k !== null && Math.abs(k - t) <= Math.min(5, d.current.passo / 2) ? k : t;
  };
  const destinoRef = useRef(destino);
  destinoRef.current = destino;

  const largar = useCallback((ir: boolean, tocar = false) => {
    const c = d.current;
    const s = passos.current;
    window.clearTimeout(s.relogio);
    s.n = 0;
    s.em = 0;
    const a = c.alvo;
    if (a === null) return;
    // Um tico depois do quadro-chave: o tempo dele vem arredondado, e antes dele o navegador voltava ao anterior.
    const t = destinoRef.current(a) + 0.02;
    c.alvo = null;
    setAlvo(null);
    quadros.current?.soltar();
    c.aoProcurar(false, !ir && s.tocava);
    if (ir) c.irPara(t, s.tocava || tocar);
  }, []);
  const procurar = useCallback((sentido: 1 | -1, vezes = 1, repetida = false) => {
    const c = d.current;
    const { atual, total, passo } = c;
    if (c.aoVivo || !total) return;
    const s = passos.current;
    const desde = Date.now() - s.em;
    // Segurando a seta: a TV antiga não diz, mas as repetições chegam coladas.
    const segurando = s.sentido === sentido && desde < (repetida ? 1200 : 220);
    if (segurando && desde < 80) return;
    s.n = segurando ? s.n + 1 : 0;
    s.sentido = sentido;
    s.em = Date.now();
    const andar = (de: number, n: number) => Math.max(0, Math.min(total - 2, de + sentido * passo * multiplo(n) * vezes));
    if (c.alvo === null) {
      s.tocava = c.tocando || atual >= total - 1;
      c.aoProcurar(true, false);
    }
    const novo = andar(c.alvo ?? atual, s.n);
    c.alvo = novo;
    setAlvo(novo);
    const depois: number[] = [];
    for (let k = 1, t = novo; k <= 10; k++) depois.push(t = andar(t, segurando ? s.n + k : 0));
    quadros.current?.querer(novo, depois, s.n > 1);
    // Parou de apertar: vai para lá, depois de um tempo para ver a imagem.
    window.clearTimeout(s.relogio);
    s.relogio = window.setTimeout(() => largar(true), s.n > 1 ? 1600 : 1200);
  }, [largar]);
  const tirarMouse = useCallback(() => {
    window.clearTimeout(passos.current.semMouse);
    setMouse((m) => { if (m !== null && d.current.alvo === null) quadros.current?.soltar(); return null; });
  }, []);
  /** Onde o foco fica quando os controles aparecem: na barra, e as setas já andam no filme. */
  const noComeco = () => (d.current.aoVivo ? play.current : barra.current);
  useEffect(() => {
    focar(noComeco(), { rolar: false });
    const s = passos.current;
    return () => { window.clearTimeout(s.relogio); window.clearTimeout(s.semMouse); };
  }, []);

  // A rodinha do controle da LG (e do mouse na TV Box) anda no filme.
  useEffect(() => {
    const nome = "onwheel" in document.createElement("div") ? "wheel" : "mousewheel";
    const rodar = (e: Event) => {
      const c = d.current;
      const roda = e as WheelEvent & { wheelDelta?: number };
      const lado = roda.deltaY || roda.deltaX || -(roda.wheelDelta ?? 0);
      if (!lado || c.ocupado || c.abrindo || c.aoVivo) return;
      tirarMouse();
      c.mostrar();
      focar(barra.current, { rolar: false });
      procurar(lado > 0 ? 1 : -1);
    };
    window.addEventListener(nome, rodar);
    return () => window.removeEventListener(nome, rodar);
  }, [procurar, tirarMouse]);

  useEffect(() => aoTeclar((tecla, e) => {
    const c = d.current;
    if (c.ocupado) return false;
    tirarMouse();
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
      if (c.alvo !== null) { largar(true, true); c.mostrar(); return true; }
      const naBarra = focoAtual() === barra.current;
      if (!c.visivel || naBarra) { c.alternar(); c.mostrar(); if (!naBarra) focar(noComeco()); return true; }
      c.mostrar();
      return false;
    }
    if (tecla === "ArrowLeft" || tecla === "ArrowRight") {
      const naBarra = focoAtual() === barra.current;
      const escondido = !c.visivel;
      c.mostrar();
      if (!escondido && !naBarra && c.alvo === null) return false;
      if (escondido) focar(noComeco());
      procurar(tecla === "ArrowLeft" ? -1 : 1, 1, e.repeat);
      return true;
    }
    if (c.alvo !== null) largar(true);
    if (!c.visivel) { c.mostrar(); focar(tecla === "ArrowUp" ? noComeco() : play.current); return true; }
    c.mostrar();
    return false;
  }), [largar, procurar, tirarMouse]);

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
    if (c.alvo !== null) {
      // Procurando um ponto: play continua dali; pausa vai para lá e fica parado.
      if (a === "pausa") passos.current.tocava = false;
      largar(true, a !== "pausa");
      c.mostrar();
      return true;
    }
    if (a === "alternar" || (a === "play" && !c.tocando) || (a === "pausa" && c.tocando)) c.alternar();
    c.mostrar();
    return true;
  }), [largar, procurar]);

  /** O ponto na caixinha: o que a pessoa procura ou o que está embaixo do ponteiro. */
  const visto = alvo ?? mouse;
  const vai = visto === null ? null : destino(visto);
  const comImagem = vai !== null && !!quadros.current?.tem();
  const figura = comImagem && visto !== null ? quadros.current?.imagem(visto, Math.max(90, p.passo * 12)) : null;
  const chegando = comImagem && !figura?.exata && !!quadros.current?.parada();
  const ponto = alvo !== null && vai !== null ? vai : p.atual;
  const pct = (v: number) => (p.total ? Math.max(0, Math.min(100, (v / p.total) * 100)) : 0);
  /** Onde fica o meio da caixinha (px): em cima do ponto, sem sair das pontas da barra. */
  const noTrilho = (v: number, meia: number) => Math.round(Math.max(meia, Math.min(BARRA - meia, (pct(v) / 100) * BARRA)));
  const falta = Math.max(0, p.total - ponto);
  const botao = (chave: string, texto: string, f: () => void, valor?: string) => (
    <button key={chave} type="button" className="tvp-botao" onClick={f}>{I[chave]}<span>{texto}{valor && <small>{valor}</small>}</span></button>
  );
  return (
    <div className={`tvp${p.visivel && !p.abrindo && !p.ocupado ? " visivel" : ""}${alvo !== null ? " procurando" : mouse !== null ? " apontando" : ""}`} onClick={(e) => e.stopPropagation()}>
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
              p.irPara(destino(((e.clientX - r.left) / r.width) * p.total) + 0.02);
              tirarMouse();
            }}
            onMouseMove={(e) => {
              const s = passos.current;
              if (alvo !== null || !p.total || e.clientX === s.mouseX) return;
              s.mouseX = e.clientX;
              const r = e.currentTarget.getBoundingClientRect();
              const t = Math.max(0, Math.min(p.total - 2, ((e.clientX - r.left) / r.width) * p.total));
              setMouse(t);
              quadros.current?.querer(t, [], false);
              p.mostrar();
              window.clearTimeout(s.semMouse);
              s.semMouse = window.setTimeout(tirarMouse, 4500);
            }}
            onMouseLeave={tirarMouse}>
            <span className="tvp-trilho">
              <i className="tvp-carregado" style={{ width: `${Math.max(p.carregado, pct(ponto))}%` }} />
              <i className="tvp-tocado" style={{ width: `${pct(ponto)}%` }} />
            </span>
            <span className="tvp-bola" style={{ left: `${pct(ponto)}%` }} />
            {vai !== null && (
              <div className={`tvp-previa${comImagem ? " com-imagem" : ""}${chegando ? " chegando" : ""}`} style={{ left: noTrilho(vai, comImagem ? MEIA_IMAGEM : MEIO_TEMPO) }}>
                {comImagem && <Quadro img={figura?.img} />}
                <b>{formatarTempo(vai)}<small>{vai >= p.atual ? "+" : "−"}{formatarTempo(Math.round(Math.abs(vai - p.atual)))}</small></b>
              </div>
            )}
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
        {alvo !== null && <p className="tvp-dica"><b>OK</b> continua daqui<b>Voltar</b> desiste</p>}
      </div>
    </div>
  );
}

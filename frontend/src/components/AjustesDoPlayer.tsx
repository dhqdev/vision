/**
 * A engrenagem do player, num cartão escuro e simples:
 *
 * - No alto, quatro blocos com o que mais se troca: Qualidade, Servidor,
 *   Legendas e Áudio (o valor de agora em letra grande; tocar abre a lista).
 * - Embaixo, o Timer para dormir, o interruptor das legendas e as páginas de
 *   Reprodução (velocidade, zoom, reforço de volume, brilho, cores, pulo e
 *   próximo episódio) e Aparência da legenda.
 * - Cada página abre no lugar, com voltar; o botão FECHAR fica fora do cartão.
 *
 * Fica dentro do player (e não num portal), senão some em tela cheia.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  BRILHO_MAX, BRILHO_MIN, NOME_MODO, OPCOES_LEGENDA, REFORCO_MAX, SOBRE_MODO, ehIos,
  type AjustesPlayer, type Cores, type ModoTela, type Nitidez,
} from "../lib/ajustesPlayer";
import { Bandeira } from "./Bandeira";
import { ehTv } from "../tv/tv";
import "../styles/ajustes-player.css";

export interface Escolha {
  id: string;
  titulo: string;
  detalhe?: string;
  /** Idioma (áudio): mostra a bandeira ao lado. */
  lingua?: string;
}

/** Pausar depois de um tempo, ou quando o episódio acabar. */
export type TimerDormir = { tipo: "min"; ate: number; minutos: number } | { tipo: "episodio" };

export type Pagina = "inicio" | "qualidade" | "servidor" | "legendas" | "audio" | "timer" | "reproducao" | "aparencia";

export interface AjustesDoPlayerProps {
  aoFechar: () => void;
  /** Abre direto numa página (o botão de legendas abre Legendas, a nuvem abre Servidor). */
  paginaInicial?: Pagina;
  aoVivo: boolean;
  titulo: string;
  subtitulo?: string | null;
  // Qualidade
  resolucao: string | null;
  qualidades: Escolha[];
  qualidade: string;
  aoEscolherQualidade: (id: string) => void;
  // Servidor (as outras fontes do mesmo título)
  servidores: Escolha[];
  servidor: string;
  aoEscolherServidor: (id: string) => void;
  // Áudio: os idiomas (cada um numa fonte) e as faixas do próprio arquivo
  idiomas: Escolha[];
  idioma: string;
  aoEscolherIdioma: (id: string) => void;
  procurandoIdiomas: boolean;
  faixas: Escolha[];
  faixa: string;
  aoEscolherFaixa: (id: string) => void;
  /** Por que as faixas do arquivo não dá para trocar aqui (sem conversão no servidor). */
  faixasTravadas?: string;
  // Legendas
  legendas: Escolha[];
  legenda: string;
  aoEscolherLegenda: (id: string) => void;
  procurandoLegendas: boolean;
  atrasoLegenda: number;
  aoMudarAtrasoLegenda: (seg: number) => void;
  // Velocidade
  velocidade: number;
  aoMudarVelocidade: (v: number) => void;
  // Imagem, som e pulo (guardados no aparelho)
  ajustes: AjustesPlayer;
  aoMudarAjustes: (p: Partial<AjustesPlayer>) => void;
  somDisponivel: boolean;
  // Timer para dormir
  timer: TimerDormir | null;
  aoMudarTimer: (t: TimerDormir | null) => void;
  // Reprodução
  proximo: string | null;
  proximoAutomatico: boolean;
  aoMudarProximoAutomatico: (v: boolean) => void;
  aoTocarProximo: () => void;
  /** Só o super admin: o modo de reprodução, a fonte e o link. */
  extraSuperAdmin?: ReactNode;
}

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const PULOS = [5, 10, 15, 30, 60] as const;
/** Sem object-fit (LG de 2014 e 2015) o vídeo aparece sempre inteiro: escolher outro modo não mudaria nada. */
const MODOS: ModoTela[] = "objectFit" in document.documentElement.style ? ["ajustar", "zoom", "esticar", "16:9", "4:3"] : [];
const NITIDEZ: [Nitidez, string][] = [["off", "Desligada"], ["hd", "Realçar"], ["forte", "Forte"]];
const CORES: [Cores, string][] = [["natural", "Natural"], ["vivas", "Vivas"], ["cinema", "Cinema"]];
const TIMERS = [15, 30, 45, 60, 90] as const;

const numero = (v: number) => String(v).replace(".", ",");
const rotuloPulo = (s: number) => (s >= 60 ? `${s / 60} min` : `${s} s`);

const TITULOS: Record<Exclude<Pagina, "inicio">, string> = {
  qualidade: "Qualidade", servidor: "Servidor", legendas: "Legendas", audio: "Áudio",
  timer: "Timer para dormir", reproducao: "Reprodução", aparencia: "Aparência da legenda",
};

/* Ícones de traço, 24×24. */
const Icone = ({ children, cheio }: { children: ReactNode; cheio?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={cheio ? "currentColor" : "none"} stroke={cheio ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const I = {
  qualidade: <Icone><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M7 9.5v5M10.5 9.5v5M7 12h3.5M14 9.5h1.6a2.5 2.5 0 0 1 0 5H14z" /></Icone>,
  servidor: <Icone><rect x="3.5" y="4" width="17" height="7" rx="2" /><rect x="3.5" y="13" width="17" height="7" rx="2" /><path d="M7.5 7.5h.01M7.5 16.5h.01" /></Icone>,
  legendas: <Icone><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" /></Icone>,
  audio: <Icone><path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /></Icone>,
  lua: <Icone cheio><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z" /></Icone>,
  legendaTela: <Icone><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M7 15h5M14.5 15H17M7 11.5h2M11.5 11.5H17" /></Icone>,
  velocimetro: <Icone><path d="M12 13.5 16 9.5" /><path d="M3.8 18a9 9 0 1 1 16.4 0" /></Icone>,
  letras: <Icone><path d="M4 7V5h10v2M9 5v14M7 19h4M14 12v-1.5h6V12M17 10.5V19M15.5 19h3" /></Icone>,
  seta: <Icone><path d="m9 6 6 6-6 6" /></Icone>,
  voltar: <Icone><path d="M19 12H5M11 18l-6-6 6-6" /></Icone>,
  refazer: <Icone><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4.5h-4.5" /></Icone>,
  ok: <Icone><path d="M5 12.5 10 17 19 7" /></Icone>,
};

function Opcao({ ativa, aoEscolher, titulo, detalhe, desligada, lingua }: {
  ativa: boolean; aoEscolher?: () => void; titulo: ReactNode; detalhe?: ReactNode; desligada?: boolean; lingua?: string;
}) {
  return (
    <button type="button" className={`pa-opcao${ativa ? " ativa" : ""}${lingua !== undefined ? " com-bandeira" : ""}`} onClick={aoEscolher} disabled={desligada} aria-pressed={ativa} data-tv-inicio={ativa ? "" : undefined}>
      {lingua !== undefined && <Bandeira idioma={lingua} className="pa-bandeira" />}
      <span className="pa-opcao-texto">
        <strong>{titulo}</strong>
        {detalhe && <small>{detalhe}</small>}
      </span>
      <span className="pa-marca">{I.ok}</span>
    </button>
  );
}

/** Controle segmentado (como os de velocidade e zoom). */
function Segmentos<T extends string | number>({ valor, opcoes, aoEscolher, rotulo }: {
  valor: T; opcoes: readonly (readonly [T, string])[]; aoEscolher: (v: T) => void; rotulo: string;
}) {
  const i = Math.max(0, opcoes.findIndex(([v]) => v === valor));
  return (
    <div className="pa-segmentos" role="radiogroup" aria-label={rotulo} data-tv-linha=""
      style={{ "--n": opcoes.length, "--i": i } as CSSProperties}>
      <span className="pa-segmentos-marca" aria-hidden="true" />
      {opcoes.map(([v, nome]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={v === valor} data-tv-inicio={v === valor ? "" : undefined} className={v === valor ? "ativa" : ""} onClick={() => aoEscolher(v)}>
          {nome}
        </button>
      ))}
    </div>
  );
}

/** Barra deslizante com o trilho verde até o valor, e o mínimo e o máximo embaixo. */
function Deslizante({ titulo, valor, min, max, passo, aoMudar, padrao, desligado, rodape }: {
  titulo: string; valor: number; min: number; max: number; passo: number; aoMudar: (v: number) => void;
  padrao?: number; desligado?: boolean; rodape?: ReactNode;
}) {
  const p = ((valor - min) / (max - min)) * 100;
  return (
    <div className={`pa-deslizante${desligado ? " desligado" : ""}`}>
      <div className="pa-linha-titulo">
        <h4>{titulo}</h4>
        <span className="pa-valor">
          {valor}%
          {padrao !== undefined && valor !== padrao && (
            <button type="button" className="pa-refazer" onClick={() => aoMudar(padrao)} aria-label={`${titulo}: voltar a ${padrao}%`}>{I.refazer}</button>
          )}
        </span>
      </div>
      <input type="range" min={min} max={max} step={passo} value={valor} disabled={desligado} aria-label={titulo}
        onChange={(e) => aoMudar(Number(e.target.value))} style={{ "--p": `${p}%` } as CSSProperties} />
      <div className="pa-limites"><span>{min}%</span><span>{max}%</span></div>
      {rodape}
    </div>
  );
}

function Interruptor({ ligado, aoMudar, titulo, detalhe, icone, desligado }: {
  ligado: boolean; aoMudar: (v: boolean) => void; titulo: string; detalhe?: string; icone?: ReactNode; desligado?: boolean;
}) {
  return (
    <button type="button" className={`pa-linha pa-interruptor${ligado ? " ligado" : ""}`} role="switch" aria-checked={ligado}
      onClick={() => aoMudar(!ligado)} disabled={desligado}>
      {icone && <span className="pa-linha-icone">{icone}</span>}
      <span className="pa-linha-texto"><strong>{titulo}</strong>{detalhe && <small>{detalhe}</small>}</span>
      <span className="pa-chave" aria-hidden="true"><i /></span>
    </button>
  );
}

function Linha({ icone, titulo, valor, aoAbrir }: { icone: ReactNode; titulo: string; valor?: string; aoAbrir: () => void }) {
  return (
    <button type="button" className="pa-linha" onClick={aoAbrir}>
      <span className="pa-linha-icone">{icone}</span>
      <span className="pa-linha-texto"><strong>{titulo}</strong></span>
      {valor && <span className="pa-linha-valor">{valor}</span>}
      <span className="pa-linha-seta">{I.seta}</span>
    </button>
  );
}

function Bloco({ icone, rotulo, valor, aoAbrir, apagado }: { icone: ReactNode; rotulo: string; valor: string; aoAbrir: () => void; apagado?: boolean }) {
  return (
    <button type="button" className={`pa-bloco${apagado ? " apagado" : ""}`} onClick={aoAbrir}>
      <span className="pa-bloco-rotulo">{icone}{rotulo}</span>
      <strong>{valor}</strong>
    </button>
  );
}

function restante(t: TimerDormir | null, agora: number): string {
  if (!t) return "Desligado";
  if (t.tipo === "episodio") return "Fim do episódio";
  const min = Math.max(1, Math.ceil((t.ate - agora) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
}

export function AjustesDoPlayer(p: AjustesDoPlayerProps) {
  const [pagina, setPagina] = useState<Pagina>(p.paginaInicial ?? "inicio");
  const [sentido, setSentido] = useState<1 | -1>(1);
  const [agora, setAgora] = useState(() => Date.now());
  const cartao = useRef<HTMLDivElement>(null);
  const ultimaLegenda = useRef(p.legenda);
  const a = p.ajustes;

  useEffect(() => { if (p.legenda) ultimaLegenda.current = p.legenda; }, [p.legenda]);
  // O tempo que falta no timer anda sozinho enquanto o painel está aberto.
  useEffect(() => {
    if (p.timer?.tipo !== "min") return;
    const id = window.setInterval(() => setAgora(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [p.timer]);

  const ir = (n: Pagina) => { setSentido(n === "inicio" ? -1 : 1); setPagina(n); };

  // Esc: volta para o início; no início, fecha.
  const paraTecla = useRef({ pagina, aoFechar: p.aoFechar });
  useEffect(() => { paraTecla.current = { pagina, aoFechar: p.aoFechar }; });
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      // Na TV, o botão do player abriu direto numa página: o Voltar fecha.
      if (paraTecla.current.pagina !== "inicio" && !(ehTv() && paraTecla.current.pagina === p.paginaInicial)) { setSentido(-1); setPagina("inicio"); } else paraTecla.current.aoFechar();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);

  // Trocou de página: começa do alto.
  useEffect(() => { if (cartao.current) cartao.current.scrollTop = 0; }, [pagina]);

  const achar = (lista: Escolha[], id: string) => lista.find((x) => x.id === id)?.titulo;
  const valorQualidade = achar(p.qualidades, p.qualidade) ?? p.resolucao ?? "Automática";
  const valorServidor = achar(p.servidores, p.servidor) ?? "Principal";
  const valorLegenda = p.legenda ? (achar(p.legendas, p.legenda) ?? "Ligada") : "Desligadas";
  const valorAudio = (p.faixas.length > 1 ? achar(p.faixas, p.faixa) : null) ?? achar(p.idiomas, p.idioma) ?? p.faixas[0]?.titulo ?? "Original";
  const temLegenda = p.legendas.length > 0;

  const ligarLegendas = (sim: boolean) => {
    if (!sim) { p.aoEscolherLegenda(""); return; }
    const volta = p.legendas.some((l) => l.id === ultimaLegenda.current) ? ultimaLegenda.current : p.legendas[0]?.id;
    if (volta) p.aoEscolherLegenda(volta);
  };

  const conteudo = (): ReactNode => {
    switch (pagina) {
      case "inicio":
        return (
          <>
            <div className="pa-blocos" data-tv-coluna="" data-tv-aberta="">
              <Bloco icone={I.qualidade} rotulo="Qualidade" valor={valorQualidade} aoAbrir={() => ir("qualidade")} apagado={p.qualidades.length <= 1} />
              <Bloco icone={I.servidor} rotulo="Servidor" valor={valorServidor} aoAbrir={() => ir("servidor")} apagado={p.servidores.length <= 1} />
              <Bloco icone={I.legendas} rotulo="Legendas" valor={valorLegenda} aoAbrir={() => ir("legendas")} apagado={!temLegenda} />
              <Bloco icone={I.audio} rotulo="Áudio" valor={valorAudio} aoAbrir={() => ir("audio")} apagado={p.idiomas.length <= 1 && p.faixas.length <= 1 && !p.procurandoIdiomas} />
            </div>
            <div className="pa-grupo" data-tv-coluna="" data-tv-aberta="">
              {!p.aoVivo && <Linha icone={I.lua} titulo="Timer para dormir" valor={p.timer ? restante(p.timer, agora) : undefined} aoAbrir={() => ir("timer")} />}
            </div>
            <hr className="pa-divisor" />
            <div className="pa-grupo" data-tv-coluna="" data-tv-aberta="">
              <Interruptor icone={I.legendaTela} titulo="Mostrar legendas" ligado={!!p.legenda} aoMudar={ligarLegendas} desligado={!temLegenda}
                detalhe={!temLegenda ? (p.procurandoLegendas ? "Procurando legendas…" : "Nenhuma para este título") : undefined} />
              <Linha icone={I.velocimetro} titulo="Reprodução" aoAbrir={() => ir("reproducao")} />
              <Linha icone={I.letras} titulo="Aparência da legenda" aoAbrir={() => ir("aparencia")} />
            </div>
          </>
        );
      case "qualidade":
        return (
          <>
            <div className="pa-lista" data-tv-coluna="" data-tv-aberta="">
              {p.qualidades.length > 1
                ? p.qualidades.map((q) => (
                  <Opcao key={q.id} ativa={p.qualidade === q.id} aoEscolher={() => p.aoEscolherQualidade(q.id)} titulo={q.titulo} detalhe={q.detalhe} />
                ))
                : <Opcao ativa titulo={p.qualidades[0]?.titulo ?? (p.resolucao ? `Original · ${p.resolucao}` : "Original")}
                  detalhe="Este vídeo vem numa qualidade só." desligada />}
            </div>
            {p.qualidades.length > 1 && <p className="pa-aviso">Trocar a qualidade continua do mesmo ponto. Em internet lenta, uma qualidade menor trava menos.</p>}
            <hr className="pa-divisor" />
            <div className="pa-secao">
              <h4>Nitidez</h4>
              <Segmentos rotulo="Nitidez" valor={a.nitidez} opcoes={NITIDEZ} aoEscolher={(v) => p.aoMudarAjustes({ nitidez: v })} />
              <p className="pa-aviso">
                Realça os contornos no seu aparelho; não aumenta a resolução.
                {ehIos ? " No iPhone e no iPad o Safari não mostra esse efeito." : ""}
              </p>
            </div>
          </>
        );
      case "servidor":
        return (
          <>
            <div className="pa-lista" data-tv-coluna="" data-tv-aberta="">
              {p.servidores.length > 0
                ? p.servidores.map((s) => (
                  <Opcao key={s.id} ativa={p.servidor === s.id} aoEscolher={() => p.aoEscolherServidor(s.id)} titulo={s.titulo} detalhe={s.detalhe} />
                ))
                : <Opcao ativa titulo="Principal" detalhe="Este título tem uma fonte só." desligada />}
            </div>
            <p className="pa-aviso">Se o vídeo travar ou não carregar, troque de servidor: ele continua do mesmo ponto.</p>
          </>
        );
      case "legendas":
        return (
          <>
            <div className="pa-lista" data-tv-coluna="" data-tv-aberta="">
              <Opcao ativa={!p.legenda} aoEscolher={() => p.aoEscolherLegenda("")} titulo="Desligadas" />
              {p.legendas.map((l) => (
                <Opcao key={l.id} ativa={p.legenda === l.id} aoEscolher={() => p.aoEscolherLegenda(l.id)} titulo={l.titulo} detalhe={l.detalhe} />
              ))}
            </div>
            {p.procurandoLegendas && <p className="pa-aviso">Procurando legendas…</p>}
            {!p.procurandoLegendas && p.legendas.length === 0 && <p className="pa-aviso">Nenhuma legenda encontrada para este título.</p>}
            {p.legenda && (
              <>
                <hr className="pa-divisor" />
                <div className="pa-secao">
                  <div className="pa-linha-titulo"><h4>Sincronia</h4>
                    {p.atrasoLegenda !== 0 && <button type="button" className="pa-refazer" onClick={() => p.aoMudarAtrasoLegenda(0)} aria-label="Voltar ao tempo original">{I.refazer}</button>}
                  </div>
                  <div className="pa-passo" data-tv-linha="">
                    <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.max(-10, p.atrasoLegenda - 0.25))} aria-label="Adiantar a legenda">−</button>
                    <span>
                      <strong>{p.atrasoLegenda === 0 ? "Original" : `${numero(Math.abs(p.atrasoLegenda))} s`}</strong>
                      <small>{p.atrasoLegenda === 0 ? "No tempo do arquivo" : p.atrasoLegenda > 0 ? "Legenda atrasada" : "Legenda adiantada"}</small>
                    </span>
                    <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.min(10, p.atrasoLegenda + 0.25))} aria-label="Atrasar a legenda">+</button>
                  </div>
                </div>
              </>
            )}
          </>
        );
      case "audio":
        return (
          <>
            {p.idiomas.length > 0 && (
              <div className="pa-secao pa-secao-primeira">
                {p.faixas.length > 1 && <h4>Idioma</h4>}
                <div className="pa-lista pa-idiomas" data-tv-coluna="" data-tv-aberta="">
                  {p.idiomas.map((v) => (
                    <Opcao key={v.id} lingua={v.lingua ?? ""} ativa={p.idioma === v.id} aoEscolher={() => p.aoEscolherIdioma(v.id)} titulo={v.titulo} detalhe={v.detalhe} />
                  ))}
                </div>
                {p.idiomas.length > 1 && <p className="pa-aviso">Trocar o idioma continua do mesmo ponto.</p>}
              </div>
            )}
            {p.procurandoIdiomas && p.idiomas.length <= 1 && <p className="pa-aviso pa-aviso-topo">Procurando outros idiomas…</p>}
            {p.faixas.length > 1 && (
              <div className={`pa-secao${p.idiomas.length > 0 ? "" : " pa-secao-primeira"}`}>
                {p.idiomas.length > 0 && <h4>Faixas deste vídeo</h4>}
                <div className="pa-lista pa-idiomas" data-tv-coluna="" data-tv-aberta="">
                  {p.faixas.map((f) => (
                    <Opcao key={f.id} lingua={f.lingua ?? ""} ativa={p.faixa === f.id} aoEscolher={p.faixasTravadas ? undefined : () => p.aoEscolherFaixa(f.id)}
                      desligada={!!p.faixasTravadas && p.faixa !== f.id} titulo={f.titulo} detalhe={f.detalhe} />
                  ))}
                </div>
                {p.faixasTravadas && <p className="pa-aviso">{p.faixasTravadas}</p>}
              </div>
            )}
            {p.idiomas.length === 0 && p.faixas.length <= 1 && !p.procurandoIdiomas && (
              <div className="pa-lista pa-idiomas" data-tv-coluna="" data-tv-aberta=""><Opcao ativa lingua={p.faixas[0]?.lingua ?? ""} titulo={p.faixas[0]?.titulo ?? "Original"} detalhe="Este vídeo tem um áudio só." desligada /></div>
            )}
            <hr className="pa-divisor" />
            <div className="pa-grupo" data-tv-coluna="" data-tv-aberta="">
              <Interruptor ligado={a.nivelar} aoMudar={(v) => p.aoMudarAjustes({ nivelar: v })} desligado={!p.somDisponivel}
                titulo="Nivelar volume" detalhe="Sobe os diálogos baixos e segura as explosões" />
              <Interruptor ligado={a.vozes} aoMudar={(v) => p.aoMudarAjustes({ vozes: v })} desligado={!p.somDisponivel}
                titulo="Realçar vozes" detalhe="Falas mais claras em cima da música e dos efeitos" />
            </div>
            {!p.somDisponivel && <p className="pa-aviso">Neste vídeo o aparelho não deixa tratar o som. O áudio segue como o vídeo vem.</p>}
          </>
        );
      case "timer":
        return (
          <>
            <p className="pa-aviso pa-aviso-topo">
              {p.timer ? `O vídeo pausa sozinho: ${p.timer.tipo === "episodio" ? "no fim deste episódio" : `daqui a ${restante(p.timer, agora)}`}.` : "Pausa o vídeo sozinho depois de um tempo, para você não perder onde parou."}
            </p>
            <div className="pa-lista" data-tv-coluna="" data-tv-aberta="">
              <Opcao ativa={!p.timer} aoEscolher={() => p.aoMudarTimer(null)} titulo="Desligado" />
              {TIMERS.map((m) => (
                <Opcao key={m} ativa={p.timer?.tipo === "min" && p.timer.minutos === m}
                  aoEscolher={() => p.aoMudarTimer({ tipo: "min", minutos: m, ate: Date.now() + m * 60_000 })}
                  titulo={m >= 60 ? `${m / 60 === 1 ? "1 hora" : `${numero(m / 60)} horas`}` : `${m} minutos`} />
              ))}
              <Opcao ativa={p.timer?.tipo === "episodio"} aoEscolher={() => p.aoMudarTimer({ tipo: "episodio" })}
                titulo={p.proximo ? "No fim do episódio" : "No fim do vídeo"} detalhe={p.proximo ? "Não começa o próximo sozinho" : undefined} />
            </div>
          </>
        );
      case "reproducao":
        return (
          <>
            {!p.aoVivo && (
              <div className="pa-secao pa-secao-primeira">
                <h4>Velocidade</h4>
                <Segmentos rotulo="Velocidade" valor={p.velocidade as (typeof VELOCIDADES)[number]}
                  opcoes={VELOCIDADES.map((v) => [v, v === 1 ? "1x" : `${numero(v)}x`] as const)} aoEscolher={p.aoMudarVelocidade} />
              </div>
            )}
            <hr className="pa-divisor" />
            {MODOS.length > 0 && (
              <>
                <div className="pa-secao">
                  <h4>Zoom</h4>
                  <Segmentos rotulo="Zoom" valor={a.modoTela} opcoes={MODOS.map((m) => [m, NOME_MODO[m]] as const)} aoEscolher={(m) => p.aoMudarAjustes({ modoTela: m })} />
                  <p className="pa-aviso">{SOBRE_MODO[a.modoTela]}.</p>
                </div>
                <hr className="pa-divisor" />
              </>
            )}
            <Deslizante titulo="Reforço de volume" valor={a.reforco} min={100} max={REFORCO_MAX} passo={10} padrao={100}
              aoMudar={(v) => p.aoMudarAjustes({ reforco: v })} desligado={!p.somDisponivel}
              rodape={!p.somDisponivel ? <p className="pa-aviso">Neste vídeo o aparelho não deixa aumentar além do máximo.</p> : undefined} />
            <hr className="pa-divisor" />
            <Deslizante titulo="Brilho" valor={a.brilho} min={BRILHO_MIN} max={BRILHO_MAX} passo={5} padrao={100}
              aoMudar={(v) => p.aoMudarAjustes({ brilho: v })} />
            <hr className="pa-divisor" />
            <div className="pa-secao">
              <h4>Cores</h4>
              <Segmentos rotulo="Cores" valor={a.cores} opcoes={CORES} aoEscolher={(c) => p.aoMudarAjustes({ cores: c })} />
            </div>
            {!p.aoVivo && (
              <>
                <hr className="pa-divisor" />
                <div className="pa-secao">
                  <div className="pa-linha-titulo"><h4>Avançar e voltar</h4><small>Botões e setas</small></div>
                  <Segmentos rotulo="Avançar e voltar" valor={a.pulo as (typeof PULOS)[number]} opcoes={PULOS.map((s) => [s, rotuloPulo(s)] as const)}
                    aoEscolher={(s) => p.aoMudarAjustes({ pulo: s })} />
                </div>
              </>
            )}
            {p.proximo && (
              <>
                <hr className="pa-divisor" />
                <div className="pa-grupo" data-tv-coluna="" data-tv-aberta="">
                  <Interruptor ligado={p.proximoAutomatico} aoMudar={p.aoMudarProximoAutomatico}
                    titulo="Próximo episódio sozinho" detalhe="Começa o próximo assim que este acabar" />
                  <Linha icone={I.seta} titulo={`Assistir agora: ${p.proximo}`} aoAbrir={p.aoTocarProximo} />
                </div>
              </>
            )}
            {p.extraSuperAdmin && <div className="pa-admin">{p.extraSuperAdmin}</div>}
          </>
        );
      case "aparencia":
        return (
          <>
            <div className={`pa-amostra leg-${a.legenda.cor} fundo-${a.legenda.fundo} tam-${a.legenda.tamanho}`} aria-hidden="true">
              <span>Assim fica a legenda.</span>
            </div>
            <div className="pa-secao"><h4>Tamanho</h4>
              <Segmentos rotulo="Tamanho" valor={a.legenda.tamanho} opcoes={OPCOES_LEGENDA.tamanho} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, tamanho: v } })} />
            </div>
            <hr className="pa-divisor" />
            <div className="pa-secao"><h4>Cor</h4>
              <Segmentos rotulo="Cor" valor={a.legenda.cor} opcoes={OPCOES_LEGENDA.cor} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, cor: v } })} />
            </div>
            <hr className="pa-divisor" />
            <div className="pa-secao"><h4>Fundo</h4>
              <Segmentos rotulo="Fundo" valor={a.legenda.fundo}
                opcoes={OPCOES_LEGENDA.fundo.map(([v, n]) => [v, n.replace("Caixa ", "").replace(/^./, (c) => c.toUpperCase())] as const)}
                aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, fundo: v } })} />
            </div>
            <hr className="pa-divisor" />
            <div className="pa-secao"><h4>Posição</h4>
              <Segmentos rotulo="Posição" valor={a.legenda.posicao} opcoes={OPCOES_LEGENDA.posicao} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, posicao: v } })} />
            </div>
          </>
        );
    }
  };

  return (
    <div className="pa-fundo"
      onClick={(e) => { e.stopPropagation(); p.aoFechar(); }}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}>
      <div className="pa-painel" role="dialog" aria-modal="true" aria-label="Ajustes do vídeo" onClick={(e) => e.stopPropagation()}>
        <header className="pa-topo">
          <button type="button" className="pa-topo-voltar" onClick={p.aoFechar} aria-label="Fechar os ajustes">{I.voltar}</button>
          <div className="pa-topo-titulo">
            <strong>{p.titulo}</strong>
            {p.subtitulo && <small>{p.subtitulo}</small>}
          </div>
        </header>
        <div ref={cartao} className="pa-cartao">
          <div key={pagina} className={`pa-pagina ${sentido > 0 ? "entra-frente" : "entra-tras"}`} data-tv-pilha="">
            {pagina !== "inicio" && (
              <div className="pa-pagina-topo">
                <button type="button" onClick={() => ir("inicio")} aria-label="Voltar">{I.voltar}</button>
                <h3>{TITULOS[pagina]}</h3>
              </div>
            )}
            {conteudo()}
          </div>
        </div>
        <button type="button" className="pa-fechar" onClick={p.aoFechar}>Fechar</button>
      </div>
    </div>
  );
}

/** Os filtros de nitidez (SVG feConvolveMatrix), uma vez por página do player. */
export function FiltrosDeNitidez() {
  return (
    <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden="true">
      <defs>
        <filter id="vision-nitidez-hd" colorInterpolationFilters="sRGB">
          <feConvolveMatrix order="3" kernelMatrix="0 -0.45 0 -0.45 2.8 -0.45 0 -0.45 0" preserveAlpha="true" />
        </filter>
        <filter id="vision-nitidez-forte" colorInterpolationFilters="sRGB">
          <feConvolveMatrix order="3" kernelMatrix="-0.15 -0.55 -0.15 -0.55 3.8 -0.55 -0.15 -0.55 -0.15" preserveAlpha="true" />
        </filter>
      </defs>
    </svg>
  );
}

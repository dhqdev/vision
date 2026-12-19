/**
 * A engrenagem do player, com as mesmas abas do Ovion: Qualidade (e nitidez),
 * Áudio, Legendas (faixa, sincronia e aparência), Velocidade, Imagem
 * (proporção, brilho e cores), Reprodução (nivelar volume, realçar vozes,
 * próximo episódio) e Avançar e voltar.
 *
 * - Computador e tablet: modal no meio, seções à esquerda e opções à direita.
 * - Celular em pé: folha que sobe de baixo; a lista mostra o valor de cada
 *   seção e tocar abre as opções dela (com voltar).
 * - Celular deitado: a folha fica de lado, à direita.
 *
 * Fica dentro do player (e não num portal), senão some em tela cheia.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  NOME_MODO, OPCOES_LEGENDA, SOBRE_MODO, ehIos,
  type AjustesPlayer, type Cores, type ModoTela, type Nitidez,
} from "../lib/ajustesPlayer";
import "../styles/ajustes-player.css";

export interface Escolha { id: string; titulo: string; detalhe?: string }
type Secao = "qualidade" | "audio" | "legendas" | "velocidade" | "imagem" | "reproducao" | "pular";

export interface AjustesDoPlayerProps {
  aoFechar: () => void;
  aoVivo: boolean;
  // Qualidade
  resolucao: string | null;
  qualidades: Escolha[];
  qualidade: string;
  aoEscolherQualidade: (id: string) => void;
  // Áudio
  versoes: Escolha[];
  versao: string;
  aoEscolherVersao: (id: string) => void;
  faixas: Escolha[];
  faixa: string;
  aoEscolherFaixa: (id: string) => void;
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
  // Reprodução
  proximo: string | null;
  proximoAutomatico: boolean;
  aoMudarProximoAutomatico: (v: boolean) => void;
  aoTocarProximo: () => void;
  /** Só o super admin: o modo de reprodução, a fonte e o link. */
  extraSuperAdmin?: ReactNode;
}

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const PULOS = [5, 10, 15, 30, 60];
const MODOS: ModoTela[] = ["ajustar", "zoom", "esticar", "16:9", "4:3"];
const NITIDEZ: [Nitidez, string, string][] = [
  ["off", "Desligada", "A imagem como o vídeo vem"],
  ["hd", "Realçar", "Contornos mais definidos em vídeo abaixo de Full HD"],
  ["forte", "Realçar forte", "Mais realce, para TV grande; pode granular a imagem"],
];
const NOME_NITIDEZ: Record<Nitidez, string> = { off: "", hd: "Nitidez", forte: "Nitidez forte" };
const CORES: [Cores, string, string][] = [
  ["natural", "Natural", "As cores como o vídeo vem"],
  ["vivas", "Vivas", "Mais contraste e cor, bom para animação e esporte"],
  ["cinema", "Cinema", "Contraste de sala de cinema, tons um pouco mais quentes"],
];

const numero = (v: number) => String(v).replace(".", ",");
const rotuloVelocidade = (v: number) => (v === 1 ? "Normal" : `${numero(v)}x`);
const rotuloPulo = (s: number) => (s >= 60 ? `${s / 60} min` : `${s} s`);

const ICONES: Record<Secao, ReactNode> = {
  qualidade: <path d="M4 6h16M4 12h10M4 18h6M17 15l3 3-3 3" />,
  audio: <><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  legendas: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3" /></>,
  velocidade: <><path d="M12 13 16 9" /><path d="M3.5 17a9 9 0 1 1 17 0" /></>,
  imagem: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m21 16-5-5-9 9" /></>,
  reproducao: <><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5Z" /></>,
  pular: <><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4.5h4.5" /></>,
};
const NOMES: Record<Secao, string> = {
  qualidade: "Qualidade", audio: "Áudio", legendas: "Legendas", velocidade: "Velocidade",
  imagem: "Imagem", reproducao: "Reprodução", pular: "Avançar e voltar",
};

/** Modal com as duas colunas quando há espaço; senão, uma tela de cada vez. */
function useLargo(): boolean {
  const consulta = "(min-width: 760px) and (min-height: 520px)";
  const [largo, setLargo] = useState(() => typeof window !== "undefined" && window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const f = () => setLargo(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return largo;
}

function Opcao({ ativa, aoEscolher, titulo, detalhe, desligada }: {
  ativa: boolean; aoEscolher?: () => void; titulo: ReactNode; detalhe?: ReactNode; desligada?: boolean;
}) {
  return (
    <button type="button" className={`pa-opcao${ativa ? " ativa" : ""}`} onClick={aoEscolher} disabled={desligada} aria-pressed={ativa}>
      <span className="pa-opcao-texto">
        <strong>{titulo}</strong>
        {detalhe && <small>{detalhe}</small>}
      </span>
      <span className="pa-marca" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5 10 17 19 7" /></svg>
      </span>
    </button>
  );
}

function Chips<T extends string | number>({ valor, opcoes, aoEscolher }: {
  valor: T; opcoes: readonly (readonly [T, string])[]; aoEscolher: (v: T) => void;
}) {
  return (
    <div className="pa-chips">
      {opcoes.map(([v, nome]) => (
        <button key={String(v)} type="button" className={`pa-chip${v === valor ? " ativa" : ""}`} aria-pressed={v === valor} onClick={() => aoEscolher(v)}>
          {nome}
        </button>
      ))}
    </div>
  );
}

function Interruptor({ ligado, aoMudar, titulo, detalhe, desligado }: {
  ligado: boolean; aoMudar: (v: boolean) => void; titulo: string; detalhe: string; desligado?: boolean;
}) {
  return (
    <button type="button" className={`pa-interruptor${ligado ? " ligado" : ""}`} role="switch" aria-checked={ligado}
      onClick={() => aoMudar(!ligado)} disabled={desligado}>
      <span className="pa-opcao-texto"><strong>{titulo}</strong><small>{detalhe}</small></span>
      <span className="pa-chave" aria-hidden="true"><i /></span>
    </button>
  );
}

export function AjustesDoPlayer(p: AjustesDoPlayerProps) {
  const largo = useLargo();
  const ordem: Secao[] = p.aoVivo
    ? ["qualidade", "audio", "legendas", "imagem", "reproducao"]
    : ["qualidade", "audio", "legendas", "velocidade", "imagem", "reproducao", "pular"];
  const [secao, setSecao] = useState<Secao | null>(null);
  const atual: Secao | null = secao ?? (largo ? "qualidade" : null);
  const painel = useRef<HTMLDivElement>(null);
  const a = p.ajustes;

  // Esc: sai da seção; na lista, fecha.
  const paraTecla = useRef({ secao, largo, aoFechar: p.aoFechar });
  useEffect(() => { paraTecla.current = { secao, largo, aoFechar: p.aoFechar }; });
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      const agora = paraTecla.current;
      if (agora.secao && !agora.largo) setSecao(null);
      else agora.aoFechar();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);

  // Trocou de seção: as opções começam do alto.
  useEffect(() => {
    painel.current?.querySelectorAll<HTMLElement>(".pa-miolo, .pa-conteudo").forEach((c) => { c.scrollTop = 0; });
  }, [atual]);

  const achar = (lista: Escolha[], id: string) => lista.find((x) => x.id === id)?.titulo;
  const valores: Record<Secao, string> = {
    qualidade: [achar(p.qualidades, p.qualidade) ?? p.resolucao ?? "Automática", NOME_NITIDEZ[a.nitidez]].filter(Boolean).join(" · "),
    audio: [achar(p.versoes, p.versao), p.faixas.length > 1 ? achar(p.faixas, p.faixa) : null].filter(Boolean).join(" · ") || "Original",
    legendas: p.legenda ? (achar(p.legendas, p.legenda) ?? "Ligada") : "Desligadas",
    velocidade: rotuloVelocidade(p.velocidade),
    imagem: [NOME_MODO[a.modoTela], a.cores !== "natural" ? `Cores ${CORES.find((c) => c[0] === a.cores)?.[1].toLowerCase()}` : null,
      a.brilho !== 100 ? `Brilho ${a.brilho}%` : null].filter(Boolean).join(" · "),
    reproducao: [a.nivelar ? "Volume nivelado" : null, a.vozes ? "Vozes realçadas" : null].filter(Boolean).join(" · ") || "Som original",
    pular: rotuloPulo(a.pulo),
  };

  const nitidez = (
    <>
      <h4 className="pa-sub">Nitidez</h4>
      <p className="pa-aviso pa-aviso-topo">
        Realça os contornos da imagem no seu aparelho. Não aumenta a resolução: a qualidade máxima é a que o vídeo tem.
        {ehIos ? " No iPhone e no iPad o Safari não mostra esse efeito; use as Cores (em Imagem)." : ""}
      </p>
      <div className="pa-lista">
        {NITIDEZ.map(([m, nome, sobre]) => (
          <Opcao key={m} ativa={a.nitidez === m} aoEscolher={() => p.aoMudarAjustes({ nitidez: m })} titulo={nome} detalhe={sobre} />
        ))}
      </div>
    </>
  );

  const conteudo = (s: Secao) => {
    switch (s) {
      case "qualidade":
        return (
          <>
            <div className="pa-lista">
              {p.qualidades.length > 1
                ? p.qualidades.map((q) => (
                  <Opcao key={q.id} ativa={p.qualidade === q.id} aoEscolher={() => p.aoEscolherQualidade(q.id)} titulo={q.titulo} detalhe={q.detalhe} />
                ))
                : <Opcao ativa titulo={p.qualidades[0]?.titulo ?? (p.resolucao ? `Original · ${p.resolucao}` : "Original")}
                  detalhe="Este vídeo vem numa qualidade só." desligada />}
            </div>
            {p.qualidades.length > 1 && <p className="pa-aviso">Trocar a qualidade continua do mesmo ponto. Em internet lenta, uma qualidade menor trava menos.</p>}
            {nitidez}
          </>
        );
      case "audio":
        return (
          <>
            {p.versoes.length > 0 && (
              <>
                <h4 className="pa-sub pa-sub-primeiro">Versão</h4>
                <div className="pa-lista">
                  {p.versoes.map((v) => (
                    <Opcao key={v.id} ativa={p.versao === v.id} aoEscolher={() => p.aoEscolherVersao(v.id)} titulo={v.titulo} detalhe={v.detalhe} />
                  ))}
                </div>
              </>
            )}
            {p.faixas.length > 1 && (
              <>
                <h4 className="pa-sub">Faixa de áudio</h4>
                <div className="pa-lista">
                  {p.faixas.map((f) => (
                    <Opcao key={f.id} ativa={p.faixa === f.id} aoEscolher={() => p.aoEscolherFaixa(f.id)} titulo={f.titulo} detalhe={f.detalhe} />
                  ))}
                </div>
              </>
            )}
            {p.versoes.length === 0 && p.faixas.length <= 1 && (
              <div className="pa-lista"><Opcao ativa titulo={p.faixas[0]?.titulo ?? "Original"} detalhe="Este vídeo tem um áudio só." desligada /></div>
            )}
            <p className="pa-aviso">Para melhorar o som (nivelar o volume e realçar as vozes), veja Reprodução.</p>
          </>
        );
      case "legendas":
        return (
          <>
            <div className="pa-lista">
              <Opcao ativa={!p.legenda} aoEscolher={() => p.aoEscolherLegenda("")} titulo="Desligadas" />
              {p.legendas.map((l) => (
                <Opcao key={l.id} ativa={p.legenda === l.id} aoEscolher={() => p.aoEscolherLegenda(l.id)} titulo={l.titulo} detalhe={l.detalhe} />
              ))}
            </div>
            {p.procurandoLegendas && <p className="pa-aviso">Procurando legendas…</p>}
            {!p.procurandoLegendas && p.legendas.length === 0 && <p className="pa-aviso">Nenhuma legenda encontrada para este título.</p>}
            {p.legenda && (
              <>
                <h4 className="pa-sub">Sincronia</h4>
                <div className="pa-passo">
                  <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.max(-10, p.atrasoLegenda - 0.25))} aria-label="Adiantar a legenda">−</button>
                  <span>
                    <strong>{p.atrasoLegenda === 0 ? "Original" : `${numero(Math.abs(p.atrasoLegenda))} s`}</strong>
                    <small>{p.atrasoLegenda === 0 ? "Legenda no tempo do arquivo" : p.atrasoLegenda > 0 ? "Legenda atrasada" : "Legenda adiantada"}</small>
                  </span>
                  <button type="button" onClick={() => p.aoMudarAtrasoLegenda(Math.min(10, p.atrasoLegenda + 0.25))} aria-label="Atrasar a legenda">+</button>
                </div>
                {p.atrasoLegenda !== 0 && <div className="pa-chips pa-chips-centro"><button type="button" className="pa-chip" onClick={() => p.aoMudarAtrasoLegenda(0)}>Voltar ao original</button></div>}
              </>
            )}
            <h4 className="pa-sub">Tamanho</h4>
            <Chips valor={a.legenda.tamanho} opcoes={OPCOES_LEGENDA.tamanho} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, tamanho: v } })} />
            <h4 className="pa-sub">Cor</h4>
            <Chips valor={a.legenda.cor} opcoes={OPCOES_LEGENDA.cor} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, cor: v } })} />
            <h4 className="pa-sub">Fundo</h4>
            <Chips valor={a.legenda.fundo} opcoes={OPCOES_LEGENDA.fundo} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, fundo: v } })} />
            <h4 className="pa-sub">Posição</h4>
            <Chips valor={a.legenda.posicao} opcoes={OPCOES_LEGENDA.posicao} aoEscolher={(v) => p.aoMudarAjustes({ legenda: { ...a.legenda, posicao: v } })} />
          </>
        );
      case "velocidade":
        return (
          <div className="pa-lista">
            {VELOCIDADES.map((v) => (
              <Opcao key={v} ativa={p.velocidade === v} aoEscolher={() => p.aoMudarVelocidade(v)} titulo={rotuloVelocidade(v)} />
            ))}
          </div>
        );
      case "imagem":
        return (
          <>
            <h4 className="pa-sub pa-sub-primeiro">Proporção</h4>
            <Chips valor={a.modoTela} opcoes={MODOS.map((m) => [m, NOME_MODO[m]] as const)} aoEscolher={(m) => p.aoMudarAjustes({ modoTela: m })} />
            <p className="pa-aviso">{SOBRE_MODO[a.modoTela]}.</p>
            <h4 className="pa-sub">Cores</h4>
            <div className="pa-lista">
              {CORES.map(([c, nome, sobre]) => (
                <Opcao key={c} ativa={a.cores === c} aoEscolher={() => p.aoMudarAjustes({ cores: c })} titulo={nome} detalhe={sobre} />
              ))}
            </div>
            <h4 className="pa-sub">Brilho</h4>
            <div className="pa-brilho">
              <input type="range" min={50} max={150} step={5} value={a.brilho} aria-label="Brilho"
                onChange={(e) => p.aoMudarAjustes({ brilho: Number(e.target.value) })}
                style={{ "--pa-preenchido": `${a.brilho - 50}%` } as CSSProperties} />
              <span>{a.brilho}%</span>
              {a.brilho !== 100 && <button type="button" className="pa-chip" onClick={() => p.aoMudarAjustes({ brilho: 100 })}>Normal</button>}
            </div>
          </>
        );
      case "reproducao":
        return (
          <>
            <h4 className="pa-sub pa-sub-primeiro">Som</h4>
            <div className="pa-lista">
              <Interruptor ligado={a.nivelar} aoMudar={(v) => p.aoMudarAjustes({ nivelar: v })} desligado={!p.somDisponivel}
                titulo="Nivelar volume" detalhe="Sobe os diálogos baixos e segura as explosões" />
              <Interruptor ligado={a.vozes} aoMudar={(v) => p.aoMudarAjustes({ vozes: v })} desligado={!p.somDisponivel}
                titulo="Realçar vozes" detalhe="Deixa as falas mais claras em cima da música e dos efeitos" />
            </div>
            {!p.somDisponivel && <p className="pa-aviso">Neste vídeo o aparelho não deixa tratar o som. O áudio segue como o vídeo vem.</p>}
            {p.proximo && (
              <>
                <h4 className="pa-sub">Episódios</h4>
                <div className="pa-lista">
                  <Interruptor ligado={p.proximoAutomatico} aoMudar={p.aoMudarProximoAutomatico}
                    titulo="Próximo episódio sozinho" detalhe="Começa o próximo assim que este acabar" />
                  <Opcao ativa={false} aoEscolher={p.aoTocarProximo} titulo={`Assistir agora: ${p.proximo}`} />
                </div>
              </>
            )}
            {p.extraSuperAdmin}
          </>
        );
      case "pular":
        return (
          <>
            <p className="pa-aviso pa-aviso-topo">Quanto os botões de avançar e voltar (e as setas do teclado) pulam.</p>
            <div className="pa-lista">
              {PULOS.map((s) => (
                <Opcao key={s} ativa={a.pulo === s} aoEscolher={() => p.aoMudarAjustes({ pulo: s })} titulo={rotuloPulo(s)} />
              ))}
            </div>
          </>
        );
    }
  };

  return (
    <div className={`pa-fundo${largo ? " largo" : ""}`}
      onClick={(e) => { e.stopPropagation(); p.aoFechar(); }}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}>
      <div ref={painel} className={`pa-painel${atual ? " com-secao" : ""}`} role="dialog" aria-modal="true" aria-label="Ajustes do vídeo"
        onClick={(e) => e.stopPropagation()}>
        <span className="pa-alca" aria-hidden="true" />
        <header className="pa-topo">
          {!largo && atual && (
            <button type="button" className="pa-voltar" onClick={() => setSecao(null)} aria-label="Voltar">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18 9 12l6-6" /></svg>
            </button>
          )}
          <h3>{!largo && atual ? NOMES[atual] : "Ajustes do vídeo"}</h3>
          <button type="button" className="pa-fechar" onClick={p.aoFechar} aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        <div className="pa-miolo">
          {(largo || !atual) && (
            <nav className="pa-secoes" aria-label="Seções">
              {ordem.map((s) => (
                <button key={s} type="button" className={`pa-item${atual === s ? " ativa" : ""}`} onClick={() => setSecao(s)} aria-current={atual === s ? "true" : undefined}>
                  <span className="pa-item-icone" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONES[s]}</svg>
                  </span>
                  <span className="pa-item-texto"><strong>{NOMES[s]}</strong><small>{valores[s]}</small></span>
                  <svg className="pa-item-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                </button>
              ))}
            </nav>
          )}
          {atual && (
            <section className="pa-conteudo" key={atual} aria-label={NOMES[atual]}>
              {largo && <h3 className="pa-conteudo-titulo">{NOMES[atual]}</h3>}
              {conteudo(atual)}
            </section>
          )}
        </div>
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

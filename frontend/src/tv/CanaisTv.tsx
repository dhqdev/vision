/**
 * TV ao vivo na TV: a lista de canais por cima do vídeo (categorias, canais e a
 * programação do canal em foco) e, com ela fechada, o canal na tela toda com o
 * controle remoto trocando de canal. Quem busca os canais e toca as fontes é a
 * tela do site (pages/TvAoVivo).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent } from "react";
import { enc, get } from "../api";
import { BandeiraPais } from "../components/bandeiras/BandeiraPais";
import { LogoCanal, corDe, hora, progresso, useAgora } from "../components/GuiaTv";
import { legendaDoCanal, PAIS, paisDoFiltro, pilulaDe, semGuia } from "../lib/aoVivo";
import type { Canal } from "../pages/TvAoVivo";
import { navigate } from "../router";
import type { TvCountry, TvProgram } from "../types";
import { aoTeclar, aoVoltar, focar, focoAtual } from "./controle";
import { avisarNaTv } from "./tv";

const chave = (c: { type: string; id: string }) => `${c.type}/${c.id}`;

export interface DadosDosCanais {
  pilulas: { id: string; nome: string }[];
  paises: TvCountry[];
  /** O último país aberto: a lista de países volta nele. */
  paisVisto: string;
  filtro: string;
  aoFiltrar: (id: string) => void;
  canais: Canal[];
  ativo: string;
  numeroDe: (c: Canal) => number | undefined;
  favoritos: Set<string>;
  aoFavoritar: (c: Canal) => void;
  aoTocar: (c: Canal) => void;
  carregando: boolean;
  erro: string | null;
  aoTentar: () => void;
  temMais: boolean;
  aoPedirMais: () => void;
  vazio: string;
}

const ALTO = 108;
/** Linhas acima do foco: ele fica parado nesta altura e a lista anda. */
const ACIMA = 3;

export function CanaisTv(p: DadosDosCanais) {
  const agora = useAgora(60_000);
  // "Países" mostra a lista deles; um país escolhido, os canais dele, e o Voltar traz a lista de novo.
  const outra = p.filtro === "jogos" || p.filtro === "paises";
  const pais = paisDoFiltro(p.filtro);
  const doPais = p.paises.find((x) => x.code === pais);
  const [pos, setPos] = useState(() => Math.max(0, p.canais.findIndex((c) => chave(c) === p.ativo)));
  const filtroDaLista = useRef(p.filtro);
  useEffect(() => { if (filtroDaLista.current !== p.filtro) { filtroDaLista.current = p.filtro; setPos(0); } }, [p.filtro]);
  // Os canais chegaram depois da tela: a lista começa no que está tocando.
  const achou = useRef(false);
  useEffect(() => {
    if (achou.current || !p.canais.length) return;
    achou.current = true;
    const i = p.canais.findIndex((c) => chave(c) === p.ativo);
    if (i > 0) setPos(i);
    // Enquanto carregava, o foco caiu na coluna das categorias: vai para o canal.
    // (Sem cancelar quando a lista muda: ela muda duas vezes seguidas ao abrir.)
    window.setTimeout(() => {
      const f = focoAtual();
      if (!f || f.matches(".tvv-tela") || (f.matches(".tvv-cat") && !mexeu.current)) focar(lista.current?.querySelector<HTMLElement>("[data-tv-inicio]") ?? null, { rolar: false });
    }, 80);
  }, [p.canais, p.ativo]);
  // Os canais do país escolhido chegaram: o foco vai para o primeiro.
  const abriu = useRef("");
  useEffect(() => {
    if (!pais || abriu.current !== pais || p.carregando) return;
    abriu.current = "";
    const t = window.setTimeout(() => {
      const f = focoAtual();
      if (!f || !f.closest(".tvv-cats, .menu-tv")) focar(lista.current?.querySelector<HTMLElement>("[data-tv-inicio]") ?? null, { rolar: false });
    }, 0);
    return () => window.clearTimeout(t);
  }, [pais, p.carregando]);
  const mexeu = useRef(false);
  useEffect(() => aoTeclar(() => { mexeu.current = true; return false; }), []);

  // Parou numa categoria: a lista ao lado já mostra os canais dela.
  const espera = useRef(0);
  const { aoFiltrar } = p;
  const pararNa = (id: string) => {
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => aoFiltrar(id), 260);
  };
  useEffect(() => () => window.clearTimeout(espera.current), []);
  useEffect(() => {
    if (!pais) return;
    return aoVoltar(() => {
      if (!lista.current || lista.current.closest("[inert]") || focoAtual()?.closest(".menu-tv")) return false;
      aoFiltrar("paises");
      return true;
    });
  }, [pais, aoFiltrar]);

  const atual = Math.min(pos, Math.max(0, p.canais.length - 1));
  const emFoco: Canal | undefined = p.canais[atual];
  const y = Math.max(0, Math.min(atual - ACIMA, p.canais.length - 8)) * ALTO;
  const focou = (e: FocusEvent<HTMLElement>) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!b) return;
    const i = Number(b.dataset.i);
    setPos(i);
    if (i > p.canais.length - 15 && p.temMais) p.aoPedirMais();
  };
  // Segurar o OK guarda o canal nos favoritos.
  const lista = useRef<HTMLDivElement>(null);
  const guardar = useRef((_i: number) => {});
  guardar.current = (i) => {
    const c = p.canais[i];
    if (!c) return;
    avisarNaTv(p.favoritos.has(chave(c)) ? `${c.name} saiu dos favoritos` : `${c.name} está nos favoritos`);
    p.aoFavoritar(c);
  };
  useEffect(() => {
    const el = lista.current;
    if (!el) return;
    const f = (e: Event) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (b) guardar.current(Number(b.dataset.i)); };
    el.addEventListener("tv:segurar", f);
    return () => el.removeEventListener("tv:segurar", f);
  }, []);

  const marcada = pilulaDe(p.filtro);
  const pilula = p.pilulas.findIndex((x) => x.id === marcada);
  return (
    <aside className="tvv" aria-label="Canais" data-tv-parado="">
      <div className="tvv-cats">
        <h2>TV ao vivo</h2>
        <div data-tv-coluna="" data-tv-direita={p.filtro === "paises" ? ".tvv-lista [data-tv-inicio]" : ".tvv-lista"} data-tv-baixo="" data-tv-cima="" style={{ transform: `translate3d(0,${-Math.max(0, Math.min(pilula - 4, p.pilulas.length - 10)) * 72}px,0)` }}>
          <button type="button" className="tvv-cat" onClick={() => navigate("/search")}>Buscar canal</button>
          {p.pilulas.map((x) => (
            <button key={x.id} type="button" className="tvv-cat" aria-pressed={x.id === marcada} onFocus={() => pararNa(x.id)} onClick={() => aoFiltrar(x.id)}>{x.nome}</button>
          ))}
        </div>
      </div>
      {doPais && <h3 className="tvv-pais"><BandeiraPais codigo={pais} />{doPais.name}<small>{doPais.count === 1 ? "1 canal" : `${doPais.count} canais`}</small></h3>}
      <div ref={lista} className={`tvv-lista${p.filtro === "paises" ? " larga" : doPais ? " do-pais" : ""}`} data-tv-esquerda=".tvv-cats" data-tv-direita="">
        {p.filtro === "jogos" ? <JogosTv ativo={p.ativo} aoTocar={p.aoTocar} />
        : p.filtro === "paises" ? <PaisesTv paises={p.paises} visto={p.paisVisto} aoEscolher={(c) => { abriu.current = c; aoFiltrar(PAIS + c); }} /> : p.erro ? (
          <div className="tvv-vazio"><p>Não deu para carregar os canais. Confira a internet da TV.</p><button type="button" className="tv-botao" data-tv-inicio="" onClick={p.aoTentar}>Tentar de novo</button></div>
        ) : p.canais.length === 0 ? <div className="tvv-vazio"><p>{p.carregando ? "Carregando os canais…" : p.filtro === "favoritos" ? "Segure OK num canal para ele aparecer aqui." : p.vazio}</p>{pais && <button type="button" className="tv-botao" data-tv-inicio="" onClick={() => aoFiltrar("paises")}>Voltar aos países</button>}</div> : (
          <div className="tvv-trilho" data-tv-coluna="" data-tv-baixo="" data-tv-cima="" onFocus={focou} style={{ transform: `translate3d(0,${-y}px,0)`, height: p.canais.length * ALTO }}>
            {p.canais.slice(Math.max(0, atual - 9), atual + 14).map((c, n) => {
              const i = Math.max(0, atual - 9) + n;
              const noAr = chave(c) === p.ativo;
              const prog = c.now && Date.parse(c.now.end) > agora ? c.now : undefined;
              return (
                <button key={chave(c)} type="button" className={`tvv-canal${noAr ? " no-ar" : ""}`} style={{ top: i * ALTO }} data-i={i} data-tv-segura="" data-tv-inicio={i === atual ? "" : undefined}
                  aria-pressed={i === atual} onClick={() => p.aoTocar(c)}>
                  <span className={`tvv-numero${doPais ? " sem" : ""}`}>{p.numeroDe(c) ?? ""}</span>
                  <LogoCanal c={c} />
                  <span className="tvv-texto">
                    <b>{c.name}{p.favoritos.has(chave(c)) && <i className="tvv-estrela">★</i>}</b>
                    <small>{prog ? prog.title : legendaDoCanal(c, !!pais)}</small>
                    {prog && <span className="tvv-barra"><i style={{ width: `${progresso(prog, agora)}%` }} /></span>}
                  </span>
                  {noAr && <span className="tvv-selo">No ar</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!outra && emFoco && <Programacao canal={emFoco} agora={agora} />}
    </aside>
  );
}

/** O que passa e o que vem a seguir no canal em foco. */
function Programacao({ canal, agora }: { canal: Canal; agora: number }) {
  const [lista, setLista] = useState<{ de: string; programas: TvProgram[] } | null>(null);
  const id = chave(canal);
  useEffect(() => {
    if (semGuia(canal)) return;
    let vivo = true;
    const t = window.setTimeout(() => {
      get<{ programs: TvProgram[] }>(`/api/tv/guide?name=${enc(canal.name)}&hours=12`)
        .then((r) => vivo && setLista({ de: id, programas: r.programs })).catch(() => vivo && setLista({ de: id, programas: [] }));
    }, 450);
    return () => { vivo = false; window.clearTimeout(t); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const doGuia = (lista?.de === id ? lista.programas : []).filter((x) => Date.parse(x.end) > agora);
  const itens = (doGuia.length ? doGuia : [canal.now, canal.next].filter((x): x is TvProgram => !!x && Date.parse(x.end) > agora)).slice(0, 6);
  const primeiro = itens[0];
  return (
    <div className="tvv-guia" aria-hidden="true">
      <div className="tvv-guia-canal"><LogoCanal c={canal} /><b>{canal.name}</b></div>
      {primeiro ? (
        <>
          <h3>{primeiro.title}</h3>
          <p className="tvv-guia-hora">{hora(primeiro.start)} – {hora(primeiro.end)}</p>
          {primeiro.description && <p className="tvv-guia-texto">{primeiro.description}</p>}
          <ol>{itens.slice(1).map((x) => <li key={x.start + x.title}><time>{hora(x.start)}</time><span>{x.title}</span></li>)}</ol>
        </>
      ) : <p className="tvv-guia-texto">{legendaDoCanal(canal)}<br />Este canal não informa a programação.</p>}
      <p className="tvv-dica">OK assiste · Segure OK para favoritar</p>
    </div>
  );
}

/** Três países por linha: são mais de 170, e assim se chega ao último em menos apertos. */
const POR_LINHA = 3;
function PaisesTv({ paises, visto, aoEscolher }: { paises: TvCountry[]; visto: string; aoEscolher: (codigo: string) => void }) {
  const [pos, setPos] = useState(() => Math.max(0, paises.findIndex((x) => x.code === visto)));
  const linhas = Math.ceil(paises.length / POR_LINHA);
  const linha = Math.floor(pos / POR_LINHA);
  const y = Math.max(0, Math.min(linha - ACIMA, linhas - 8)) * ALTO;
  const de = Math.max(0, linha - 6);
  return (
    <div className="tvv-trilho" data-tv-pilha="" data-tv-baixo="" data-tv-cima="" style={{ transform: `translate3d(0,${-y}px,0)`, height: linhas * ALTO }}
      onFocus={(e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (b) setPos(Number(b.dataset.i)); }}>
      {Array.from({ length: Math.max(0, Math.min(linhas, linha + 11) - de) }, (_, n) => de + n).map((l) => (
        <div key={l} className="tvv-paises" data-tv-linha="" style={{ top: l * ALTO }}>
          {paises.slice(l * POR_LINHA, (l + 1) * POR_LINHA).map((x, n) => {
            const i = l * POR_LINHA + n;
            return (
              <button key={x.code} type="button" className="tvv-canal" data-i={i} data-tv-inicio={i === pos ? "" : undefined} onClick={() => aoEscolher(x.code)}>
                <BandeiraPais codigo={x.code} />
                <span className="tvv-texto"><b>{x.name}</b><small>{x.count === 1 ? "1 canal" : `${x.count} canais`}</small></span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface JogoTv { title: string; start: string; end: string; channels: { type: string; id: string; name: string; logo?: string }[] }
function JogosTv({ ativo, aoTocar }: { ativo: string; aoTocar: (c: Canal) => void }) {
  const [jogos, setJogos] = useState<JogoTv[] | null>(null);
  useEffect(() => {
    let vivo = true;
    get<{ games: JogoTv[] }>("/api/tv/games").then((r) => vivo && setJogos(r.games)).catch(() => vivo && setJogos([]));
    return () => { vivo = false; };
  }, []);
  const agora = useAgora(60_000);
  const [pos, setPos] = useState(0);
  const vivos = (jogos ?? []).filter((j) => Date.parse(j.end) > agora && j.channels.length).slice(0, 60);
  if (!vivos.length) return <div className="tvv-vazio"><p>{jogos ? "Nenhum jogo nas próximas horas." : "Procurando os jogos…"}</p></div>;
  const y = Math.max(0, Math.min(pos - ACIMA, vivos.length - 8)) * ALTO;
  return (
    <div className="tvv-trilho" data-tv-coluna="" data-tv-baixo="" data-tv-cima="" style={{ transform: `translate3d(0,${-y}px,0)`, height: vivos.length * ALTO }}
      onFocus={(e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (b) setPos(Number(b.dataset.i)); }}>
      {vivos.map((j, i) => {
        const c = j.channels[0];
        const noAr = Date.parse(j.start) <= agora;
        const dia = new Date(j.start).toDateString() === new Date(agora).toDateString() ? "" : `${new Date(j.start).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")} `;
        return (
          <button key={j.title + j.start} type="button" className={`tvv-canal${chave(c) === ativo && noAr ? " no-ar" : ""}`} style={{ top: i * ALTO }} data-i={i} onClick={() => aoTocar({ ...c } as Canal)}>
            <span className="tvv-hora">{dia}{hora(j.start)}</span>
            <LogoCanal c={c} />
            <span className="tvv-texto"><b>{j.title}</b><small>{c.name}</small></span>
            {noAr && <span className="tvv-selo">Agora</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── O canal na tela toda ───────────── */

export interface DadosDoAoVivo {
  canal: Canal;
  numero?: number;
  atual?: TvProgram;
  seguinte?: TvProgram;
  agora: number;
  fase: "buscando" | "conectando" | "tocando" | "bloqueado" | "fora";
  listaAberta: boolean;
  aoAbrirLista: () => void;
  aoZapear?: (passo: number) => void;
  aoNumero: (n: number) => Promise<boolean>;
  favorito: boolean;
  aoFavoritar: () => void;
  aoTentar: () => void;
  aoTocar: () => void;
  aoTrocarFonte?: () => void;
}

export function AoVivoTv(p: DadosDoAoVivo) {
  const [faixa, setFaixa] = useState(true);
  const [botoes, setBotoes] = useState(false);
  const [digitos, setDigitos] = useState("");
  const relogio = useRef(0);
  const discar = useRef(0);
  const tela = useRef<HTMLDivElement>(null);
  const linha = useRef<HTMLDivElement>(null);
  const id = chave(p.canal);
  const d = useRef({ ...p, botoes, digitos });
  d.current = { ...p, botoes, digitos };
  /** Um filme mandado do celular (ou uma ficha) abriu por cima: o controle é dele. */
  const coberto = () => !!tela.current?.closest("[inert]");

  const mostrar = useCallback(() => {
    setFaixa(true);
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => { setFaixa(false); setBotoes(false); }, 6000);
  }, []);
  useEffect(() => { mostrar(); }, [id, p.listaAberta, mostrar]);
  useEffect(() => () => { window.clearTimeout(relogio.current); window.clearTimeout(discar.current); }, []);
  // Fechou a lista (ou os botões): o foco fica na tela, e as setas trocam de canal.
  useEffect(() => { if (!p.listaAberta && !botoes && !coberto()) focar(tela.current, { rolar: false }); }, [p.listaAberta, botoes]);
  useEffect(() => { if (botoes) focar(linha.current?.querySelector("button") ?? null, { rolar: false }); }, [botoes]);

  useEffect(() => aoTeclar((tecla) => {
    const c = d.current;
    if (coberto()) return false;
    if (tecla === "PageUp" || tecla === "ChannelUp") { c.aoZapear?.(1); return true; }
    if (tecla === "PageDown" || tecla === "ChannelDown") { c.aoZapear?.(-1); return true; }
    if (/^[0-9]$/.test(tecla)) {
      const n = (c.digitos + tecla).slice(-4);
      d.current.digitos = n;
      setDigitos(n);
      window.clearTimeout(discar.current);
      discar.current = window.setTimeout(() => {
        setDigitos("");
        d.current.digitos = "";
        if (Number(n) > 0) void d.current.aoNumero(Number(n)).then((ok) => { if (!ok) avisarNaTv(`Não existe o canal ${Number(n)}`); });
      }, 1400);
      return true;
    }
    if (c.listaAberta || document.querySelector(".menu-tv.aberto")) return false;
    mostrar();
    if (c.botoes) {
      if (tecla === "ArrowUp" || tecla === "ArrowDown") { setBotoes(false); return true; }
      return false;
    }
    if (tecla === "ArrowUp") { c.aoZapear?.(1); return true; }
    if (tecla === "ArrowDown") { c.aoZapear?.(-1); return true; }
    if (tecla === "ArrowRight") { setBotoes(true); return true; }
    if (tecla === "Enter" && c.fase === "fora") { c.aoTentar(); return true; }
    if (tecla === "Enter" && c.fase === "bloqueado") { c.aoTocar(); return true; }
    if (tecla === "ArrowLeft" || tecla === "Enter") { c.aoAbrirLista(); return true; }
    return false;
  }), [mostrar]);
  useEffect(() => aoVoltar(() => {
    const c = d.current;
    if (c.listaAberta || coberto()) return false;
    if (c.botoes) { setBotoes(false); return true; }
    c.aoAbrirLista();
    return true;
  }), []);

  const matiz = useMemo(() => ({ "--matiz": corDe(p.canal.name) }) as CSSProperties, [p.canal.name]);
  return (
    <>
      <div ref={tela} className="tvv-tela" role="button" tabIndex={p.listaAberta ? -1 : 0} aria-label={`${p.canal.name} ao vivo`} onClick={() => p.aoAbrirLista()} />
      {(p.fase === "fora" || p.fase === "bloqueado") && !p.listaAberta && (
        <div className="tvv-fora" role="status">
          <h2>{p.fase === "fora" ? `${p.canal.name} está fora do ar agora` : p.canal.name}</h2>
          <p>{p.fase === "fora" ? "OK tenta de novo · ▲▼ troca de canal" : "Aperte OK para assistir"}</p>
        </div>
      )}
      {digitos && <div className="tvv-digitos" role="status">{digitos}</div>}
      <div className={`tvv-faixa${faixa && !p.listaAberta ? " visivel" : ""}`} style={matiz}>
        <LogoCanal c={p.canal} />
        <div className="tvv-faixa-texto">
          <p>{p.numero ? <b>{p.numero}</b> : null}{p.canal.name}{p.favorito && <i className="tvv-estrela">★</i>}</p>
          <h2>{p.atual?.title ?? "Ao vivo"}</h2>
          {p.atual && (
            <div className="tvv-faixa-tempo"><span>{hora(p.atual.start)}</span><span className="tvv-barra"><i style={{ width: `${progresso(p.atual, p.agora)}%` }} /></span><span>{hora(p.atual.end)}</span></div>
          )}
          {p.seguinte && !botoes && <small>A seguir, {hora(p.seguinte.start)} · {p.seguinte.title}</small>}
        </div>
        {botoes ? (
          <div ref={linha} className="tvv-botoes" data-tv-linha="" data-tv-parado="">
            <button type="button" className="tv-botao" onClick={p.aoAbrirLista}>Canais</button>
            <button type="button" className="tv-botao" onClick={() => { p.aoFavoritar(); mostrar(); }}>{p.favorito ? "Tirar dos favoritos" : "Favoritar"}</button>
            {p.aoTrocarFonte && <button type="button" className="tv-botao" onClick={() => { setBotoes(false); p.aoTrocarFonte?.(); }}>Travou? Trocar a fonte</button>}
          </div>
        ) : <p className="tvv-faixa-dica">▲▼ troca de canal · OK lista · ▶ opções</p>}
      </div>
    </>
  );
}

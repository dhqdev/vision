/**
 * O sino dos avisos: marca um jogo (ou um programa do guia) para a notificação
 * chegar no celular minutos antes. E a lista dos jogos das próximas horas, que
 * a TV ao vivo mostra na aba "Jogos".
 */
import { useEffect, useState } from "react";
import { errorMessage, get } from "../api";
import { avisoDe, marcarAviso, tirarAviso, useAvisos, type CanalDoAviso, type ProgramaDoAviso } from "../lib/avisos";
import { ativo } from "../perfis/perfis";
import { EsqueletoLinhas } from "./Carregando";
import { LogoCanal, hora, useAgora } from "./GuiaTv";
import { Toast } from "./ui";
import { createPortal } from "react-dom";
import "../styles/avisos.css";

export const IconeSino = ({ ligado = false }: { ligado?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={ligado ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5z" /><path d="M10.2 20a2 2 0 0 0 3.6 0" fill="none" />
  </svg>
);

/** Marca e desmarca o aviso de um programa que ainda vai começar. */
export function BotaoAviso({ canal, programa, texto = false, className = "" }: {
  canal: CanalDoAviso; programa: ProgramaDoAviso; texto?: boolean; className?: string;
}) {
  const avisos = useAvisos();
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);
  const marcado = avisoDe(avisos, canal, programa);
  const comecou = Date.parse(programa.start) <= Date.now();
  if (ativo().kids || (comecou && !recado)) return null;
  const alternar = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ocupado) return;
    setOcupado(true);
    try {
      if (marcado) { await tirarAviso(marcado.id); setRecado("Aviso tirado."); } else setRecado(await marcarAviso(canal, programa));
    } catch (err) {
      setRecado(`Não foi possível marcar: ${errorMessage(err)}`);
    } finally {
      setOcupado(false);
    }
  };
  const rotulo = marcado ? "Aviso marcado" : "Avisar antes";
  return (
    <>
      <button type="button" className={`${texto ? "av-botao " : "aviso-sino "}${marcado ? "marcado " : ""}${className}`} aria-pressed={!!marcado} aria-busy={ocupado}
        title={marcado ? "Tirar o aviso" : "Receber uma notificação antes de começar"} aria-label={texto ? undefined : `${rotulo}: ${programa.title}`} onClick={(e) => void alternar(e)}>
        <IconeSino ligado={!!marcado} />{texto && rotulo}
      </button>
      {recado && createPortal(<Toast message={recado} onDone={() => setRecado(null)} />, document.body)}
    </>
  );
}

/* ───────────── Os jogos das próximas horas ───────────── */

export interface Jogo { title: string; start: string; end: string; description?: string; channels: CanalDoAviso[] }

const DIA = 86_400_000;
function nomeDoDia(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  const dias = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(hoje).setHours(0, 0, 0, 0)) / DIA);
  return dias <= 0 ? "Hoje" : dias === 1 ? "Amanhã" : d.toLocaleDateString("pt-BR", { weekday: "long" });
}

function faltam(iso: string, agora: number): string {
  const min = Math.ceil((Date.parse(iso) - agora) / 60_000);
  if (min <= 0) return "";
  if (min < 60) return `em ${min} min`;
  const h = Math.floor(min / 60);
  return `em ${h}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
}

/** "Futebol: Flamengo x Palmeiras" → a competição pequena em cima e os dois lados grandes. */
function partes(titulo: string): { antes: string; lados: [string, string] | null } {
  const m = /^(.+?)\s+(?:x|×|vs\.?|versus)\s+(.+)$/i.exec(titulo);
  if (!m) return { antes: "", lados: null };
  const comeco = m[1].split(/\s*[:–|]\s+|\s+-\s+/);
  const a = comeco.pop() ?? "";
  const [b, ...resto] = m[2].split(/\s+[-–|]\s+|\s*[:(]\s*/);
  if (!a || !b) return { antes: "", lados: null };
  return { antes: [...comeco, ...resto.map((s) => s.replace(/\)$/, ""))].filter(Boolean).join(" · "), lados: [a, b] };
}

export function ListaJogos({ aoTocar, ativo: tocando }: { aoTocar: (c: CanalDoAviso) => void; ativo: string }) {
  const agora = useAgora();
  const [jogos, setJogos] = useState<Jogo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [rodada, setRodada] = useState(0);
  useEffect(() => {
    let vivo = true;
    let t = 0;
    get<{ games: Jogo[]; pending: number }>("/api/tv/games")
      .then((r) => {
        if (!vivo) return;
        setJogos(r.games);
        setErro(null);
        if (r.pending && rodada < 3) t = window.setTimeout(() => setRodada((n) => n + 1), 4000);
      })
      .catch((e) => vivo && setErro(errorMessage(e)));
    return () => { vivo = false; window.clearTimeout(t); };
  }, [rodada]);

  if (erro && !jogos) return <div className="tvo-painel-vazio">{erro}<br /><button type="button" className="tvo-botao" onClick={() => { setErro(null); setRodada((n) => n + 1); }}>Tentar de novo</button></div>;
  if (!jogos) return <EsqueletoLinhas linhas={6} rotulo="Procurando os jogos" />;
  const vivos = jogos.filter((j) => Date.parse(j.end) > agora);
  if (!vivos.length) return <div className="tvo-painel-vazio">Nenhum jogo no guia para as próximas horas. Qualquer programa do Guia também pode ser marcado.</div>;

  const grupos: { nome: string; itens: Jogo[] }[] = [];
  for (const j of vivos) {
    const nome = Date.parse(j.start) <= agora ? "Agora" : nomeDoDia(j.start);
    const g = grupos.find((x) => x.nome === nome);
    if (g) g.itens.push(j); else grupos.push({ nome, itens: [j] });
  }
  return (
    <>
      <p className="jogos-dica"><IconeSino /> Toque no sino e o Vision avisa no celular antes de começar.</p>
      {grupos.map((g) => (
        <section key={g.nome} className="tvo-grupo" aria-label={g.nome}>
          <h3 className="tvo-grupo-titulo"><span>{g.nome}</span><small>{g.itens.length}</small></h3>
          {g.itens.map((j) => {
            const c = j.channels[0];
            const noAr = Date.parse(j.start) <= agora;
            const { antes, lados } = partes(j.title);
            return (
              <div key={j.title + j.start} className={`jogo${noAr ? " no-ar" : ""}${tocando === `${c.type}/${c.id}` && noAr ? " tocando" : ""}`}>
                <span className="jogo-hora"><b>{hora(j.start)}</b><small>{noAr ? "ao vivo" : faltam(j.start, agora)}</small></span>
                <span className="jogo-info">
                  {antes && <small className="jogo-antes" title={antes}>{antes}</small>}
                  {lados
                    ? <strong className="jogo-lados" title={j.title}><span>{lados[0]}</span><i aria-label="contra">×</i><span>{lados[1]}</span></strong>
                    : <strong title={j.title}>{j.title}</strong>}
                  <span className="jogo-canais">
                    {j.channels.slice(0, 3).map((k) => (
                      <button key={k.name} type="button" onClick={() => aoTocar(k)} title={`Abrir ${k.name}`}><LogoCanal c={k} />{k.name}</button>
                    ))}
                    {j.channels.length > 3 && <small>+{j.channels.length - 3}</small>}
                  </span>
                </span>
                {noAr
                  ? <button type="button" className="jogo-assistir" onClick={() => aoTocar(c)}>Assistir</button>
                  : <BotaoAviso canal={c} programa={j} />}
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

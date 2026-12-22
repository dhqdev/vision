/** Ajustes → Avisos de jogos: as notificações deste aparelho, quanto antes elas vêm e o que está marcado. */
import { useEffect, useState } from "react";
import { errorMessage, get, patch } from "../api";
import { desligarNotificacoes, ligarNotificacoes, testarNotificacao, tirarAviso, useAvisos, useEstadoDasNotificacoes, carregarAvisos } from "../lib/avisos";
import { ehIos } from "../lib/instalar";
import { navigate } from "../router";
import type { Settings } from "../types";
import { LogoCanal, hora } from "./GuiaTv";
import "../styles/avisos.css";

const MINUTOS = [5, 10, 15, 30, 60];

const quando = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toDateString() === new Date().toDateString() ? "Hoje" : d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" });
  return `${dia}, ${hora(iso)}`;
};

export function AvisosDeJogos({ aoAvisar }: { aoAvisar: (m: string) => void }) {
  const situacao = useEstadoDasNotificacoes();
  const avisos = useAvisos();
  const [minutos, setMinutos] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ligado = situacao === "ligado";

  useEffect(() => {
    void carregarAvisos();
    get<Settings>("/api/settings").then((s) => setMinutos(s.tvReminderMinutes)).catch(() => undefined);
  }, []);

  const tentar = async (acao: () => Promise<string | void>) => {
    setOcupado(true);
    try {
      const m = await acao();
      if (m) aoAvisar(m);
    } catch (e) {
      aoAvisar(`Não foi possível: ${errorMessage(e)}`);
    } finally {
      setOcupado(false);
    }
  };
  const alternar = () => void tentar(async () => {
    if (ligado) { await desligarNotificacoes(); return "Este aparelho não recebe mais os avisos."; }
    return (await ligarNotificacoes()) ? "Pronto! Os avisos chegam neste aparelho." : "Não foi possível ligar: a permissão não foi dada.";
  });
  const mudarMinutos = (n: number) => void tentar(async () => {
    const antes = minutos;
    setMinutos(n);
    try { await patch<Settings>("/api/settings", { tvReminderMinutes: n }); } catch (e) { setMinutos(antes); throw e; }
  });

  const nota = situacao === "instalar"
    ? "No iPhone e no iPad, as notificações só funcionam com o Vision instalado: no Safari, toque em Compartilhar e em “Adicionar à Tela de Início”. Depois abra o Vision pelo ícone e volte aqui."
    : situacao === "bloqueado"
      ? `As notificações do Vision estão bloqueadas neste aparelho. ${ehIos() ? "Libere em Ajustes do iPhone → Notificações → Vision." : "Libere no cadeado ao lado do endereço (ou em Configurações → Apps → Vision → Notificações)."}`
      : situacao === "sem-suporte" ? "Este navegador não recebe notificações. Abra o Vision no celular para ligar os avisos nele." : "";

  return (
    <section className="ajc-secao" id="avisos" aria-labelledby="ajc-secao-avisos">
      <h2 className="ajc-secao-titulo" id="ajc-secao-avisos">Avisos de jogos</h2>
      <div className="avisos-cartao">
        {nota ? <p className="avisos-nota">{nota}</p> : (
          <button type="button" className={`ajc-interruptor${ligado ? " ligado" : ""}`} role="switch" aria-checked={ligado} disabled={ocupado} onClick={alternar}>
            <span className="ajc-interruptor-texto">
              <strong>Notificações neste aparelho</strong>
              <small>{ligado ? "Chegam mesmo com o Vision fechado. O toque abre o canal." : "Receba um aviso minutos antes do jogo que você marcar"}</small>
            </span>
            <span className="ajc-chave" aria-hidden="true"><i /></span>
          </button>
        )}
        {minutos !== null && (
          <div className="avisos-linha">
            <span>Avisar antes do início</span>
            <div className="avisos-minutos" role="group" aria-label="Minutos antes">
              {MINUTOS.map((n) => <button key={n} type="button" aria-pressed={minutos === n} onClick={() => mudarMinutos(n)}>{n === 60 ? "1 h" : `${n} min`}</button>)}
            </div>
          </div>
        )}
        {avisos.length > 0 ? (
          <ul className="avisos-lista" aria-label="Jogos e programas marcados">
            {avisos.map((a) => (
              <li key={a.id}>
                <LogoCanal c={{ name: a.channelName, logo: a.channelLogo }} />
                <div><b title={a.title}>{a.title}</b><small>{quando(a.start)} · {a.channelName}</small></div>
                <button type="button" onClick={() => void tentar(() => tirarAviso(a.id))} aria-label={`Tirar o aviso de ${a.title}`} title="Tirar o aviso">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="ajustes-dica">Nada marcado ainda. Na TV ao vivo, abra “Jogos” e toque no sino.</p>}
        <div className="gt-detalhe-acoes" style={{ marginTop: 0 }}>
          <button type="button" className="av-botao" onClick={() => navigate("/tv?jogos=1")}>Ver os jogos</button>
          {ligado && <button type="button" className="av-botao" disabled={ocupado} onClick={() => void tentar(async () => { await testarNotificacao(); return "Enviado: a notificação chega em instantes."; })}>Mandar um teste</button>}
        </div>
      </div>
    </section>
  );
}

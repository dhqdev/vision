/** Aba Painel: os números do servidor de hoje e do período, com gráficos (desenho do Ovion). */
import { useEffect, useState, type ReactNode } from "react";
import { mediaUrl } from "../api";
import { adminApi, duracao, somar, tamanho, type DiaGrafico, type Graficos, type Resumo } from "./api";
import { COR, ORDEM_CATEGORIAS } from "./cores";
import { Faisca, GraficoArea, GraficoBarras, NumeroAnimado, Rosca, Variacao } from "./Graficos";
import { CabecaBloco, Carregando, CarregandoBloco, episodio, horasCurto, inteiro, nomeFonte, tentar, Vazio } from "./pecas";
import type { IrPara } from "./rotas";

const PERIODOS = [7, 30, 90] as const;
const contar = (n: number, um: string, varios: string) => `${inteiro(n)} ${n === 1 ? um : varios}`;
const CHAVE_DIAS = "vision.admin.painel.dias";

/** As 5 maiores fatias e o resto em "Outros" (as cores nunca são recicladas). */
function fatias(lista: { name: string; value: number }[], nome: (s: string) => string = (s) => s) {
  const cabe = lista.slice(0, ORDEM_CATEGORIAS.length);
  const resto = lista.slice(ORDEM_CATEGORIAS.length).reduce((t, p) => t + p.value, 0);
  return [
    ...cabe.map((p, i) => ({ nome: nome(p.name), valor: p.value, cor: ORDEM_CATEGORIAS[i] })),
    ...(resto ? [{ nome: "Outros", valor: resto, cor: "#6b6585" }] : []),
  ];
}

export function Painel({ r, irPara }: { r: Resumo | null; irPara: IrPara }) {
  const [dias, setDias] = useState<number>(() => Number(localStorage.getItem(CHAVE_DIAS)) || 30);
  const [g, setG] = useState<Graficos | null>(null);
  useEffect(() => {
    localStorage.setItem(CHAVE_DIAS, String(dias));
    let vivo = true;
    void tentar(() => adminApi.graficos(dias)).then((x) => vivo && x && setG(x));
    return () => {
      vivo = false;
    };
  }, [dias, r]);

  if (!r) return <Carregando linhas={8} />;
  const periodo = `${dias} dias`;
  const serie = (f: (d: DiaGrafico) => number) => g?.series.map(f) ?? [];
  const pontos = (...f: ((d: DiaGrafico) => number)[]) => g?.series.map((d) => ({ dia: d.day, valores: f.map((x) => x(d)) })) ?? [];
  const soma = (f: (d: DiaGrafico) => number) => g?.series.reduce((t, d) => t + f(d), 0) ?? 0;
  const pctAtivos = r.users.total ? Math.min(100, Math.round((r.users.active30d / r.users.total) * 100)) : 0;
  const tg = r.telegram;
  const pequenos: { rotulo: string; valor: ReactNode; ir: Parameters<IrPara>[0]; alerta?: boolean; dica?: string }[] = [
    { rotulo: "Novos em 7 dias", valor: r.users.new7d, ir: { aba: "usuarios", filtro: "new" } },
    { rotulo: "Sem entrar há 30 dias", valor: Math.max(0, r.users.total - r.users.active30d), ir: { aba: "usuarios", filtro: "inactive" } },
    { rotulo: "Logins em 24 h", valor: r.logins24h, ir: { aba: "acessos" } },
    { rotulo: "Recusados em 24 h", valor: r.failedLogins24h, ir: { aba: "acessos", filtro: "falhas" }, alerta: r.failedLogins24h > 10 },
    { rotulo: "Erros em 24 h", valor: somar(r.errors24h), ir: { aba: "erros" }, alerta: somar(r.errors24h) > 0 },
    { rotulo: "Add-ons fora do ar", valor: `${r.addons.down} de ${r.addons.total}`, ir: { aba: "addons" }, alerta: r.addons.down > 0 },
    ...(tg ? [{ rotulo: "No Telegram", valor: tg.done, ir: { aba: "telegram" as const }, alerta: tg.failed > 0,
      dica: tg.failed ? `${tg.failed} com erro` : tg.pending ? `${tg.pending} na fila` : tamanho(tg.bytes) }] : []),
  ];
  const horas = g?.hours?.length === 24 ? g.hours : null;
  const fuso = -new Date().getTimezoneOffset() / 60;
  const pontosHora = horas
    ? Array.from({ length: 24 }, (_, h) => {
        const utc = Math.round((((h - fuso) % 24) + 24) % 24) % 24;
        return { hora: h, valor: horas[utc] };
      })
    : [];

  return (
    <div className="adm-painel">
      {!!r.unreadMessages && (
        <div className="adm-avisos-topo">
          <button className="adm-aviso-topo" onClick={() => irPara({ aba: "mensagens" })}>
            <span className="adm-aviso-ponto" /><strong>{r.unreadMessages}</strong> {r.unreadMessages === 1 ? "mensagem sem resposta" : "mensagens sem resposta"}<span className="adm-aviso-ir">Responder →</span>
          </button>
        </div>
      )}

      <div className="adm-painel-barra">
        <p>Números de hoje e dos últimos <b>{periodo}</b>, comparados com o período anterior.</p>
        <div className="adm-segmento" role="group" aria-label="Período dos gráficos">
          {PERIODOS.map((p) => (
            <button key={p} className={dias === p ? "ativo" : ""} aria-pressed={dias === p} onClick={() => setDias(p)}>{p} dias</button>
          ))}
        </div>
      </div>

      <div className="adm-destaques">
        <button className="adm-destaque principal" onClick={() => irPara({ aba: "assistindo" })}>
          <span>Tempo assistido em {periodo}</span>
          <strong>{g ? <NumeroAnimado valor={soma((d) => d.seconds)} formatar={(v) => duracao(v)} /> : "—"}</strong>
          {g ? <Variacao atual={soma((d) => d.seconds)} anterior={g.previous.seconds} periodo={periodo} /> : <small>&nbsp;</small>}
          <Faisca valores={serie((d) => d.seconds)} />
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: "assistindo" })}>
          <span>Assistindo agora</span>
          <strong className="adm-ao-vivo"><i className={r.watchingNow.sessions ? "vivo" : ""} /><NumeroAnimado valor={r.watchingNow.sessions} /></strong>
          <small>{r.watchingNow.users === 1 ? "1 pessoa" : `${r.watchingNow.users} pessoas`} · {r.users.watchedToday} assistiram hoje</small>
          <small className="adm-destaque-pe">{r.sessions15m} {r.sessions15m === 1 ? "aparelho ativo" : "aparelhos ativos"} em 15 min</small>
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: "usuarios" })}>
          <span>Contas ativas em 30 dias</span>
          <strong><NumeroAnimado valor={r.users.active30d} /><em> / {r.users.total}</em></strong>
          <small>{pctAtivos}% das contas entraram no último mês</small>
          <div className="adm-medidor" aria-hidden="true"><i style={{ width: `${pctAtivos}%` }} /></div>
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: "usuarios", filtro: "new" })}>
          <span>Cadastros em {periodo}</span>
          <strong>{g ? <NumeroAnimado valor={soma((d) => d.signups)} /> : "—"}</strong>
          {g ? <Variacao atual={soma((d) => d.signups)} anterior={g.previous.signups} periodo={periodo} /> : <small>&nbsp;</small>}
          <Faisca valores={serie((d) => d.signups)} cor={COR.azul} />
        </button>
        <button className="adm-destaque" onClick={() => irPara({ aba: "erros" })}>
          <span>Erros em {periodo}</span>
          <strong>{g ? <NumeroAnimado valor={soma((d) => d.errors)} /> : "—"}</strong>
          {g ? <Variacao atual={soma((d) => d.errors)} anterior={g.previous.errors} periodo={periodo} menorMelhor /> : <small>&nbsp;</small>}
          <Faisca valores={serie((d) => d.errors)} cor={COR.vermelho} />
        </button>
      </div>

      <div className="adm-chips">
        {pequenos.map((c) => (
          <button key={c.rotulo} className={`adm-chip-num ${c.alerta ? "alerta" : ""}`} onClick={() => irPara(c.ir)}>
            <span>{c.rotulo}</span><strong>{c.valor}</strong>{c.dica && <small>{c.dica}</small>}
          </button>
        ))}
      </div>

      {!g ? (
        <div className="adm-graficos"><CarregandoBloco /><CarregandoBloco /></div>
      ) : (
        <div className="adm-graficos">
          <section className="adm-bloco largo">
            <CabecaBloco titulo="Tempo assistido por dia" sub={`${duracao(soma((d) => d.seconds))} no período`}>
              <Variacao atual={soma((d) => d.seconds)} anterior={g.previous.seconds} periodo={periodo} />
            </CabecaBloco>
            <GraficoArea rotulo="Tempo assistido por dia" pontos={pontos((d) => d.seconds)} series={[{ nome: "Assistido", cor: COR.acento }]}
              formatar={duracao} formatarEixo={horasCurto} altura={250} tempo
              extra={(i) => <span className="adm-fraco">{g.series[i].viewers} {g.series[i].viewers === 1 ? "pessoa" : "pessoas"}</span>} />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Onde assistem" sub="Tempo por aparelho no período" />
            {g.devices.length === 0 ? <Vazio texto="Ninguém assistiu ainda." /> : <Rosca partes={fatias(g.devices)} rotuloTotal="aparelhos" />}
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Entradas no app" sub={`${contar(soma((d) => d.logins), "entrada", "entradas")} e ${contar(soma((d) => d.failed), "recusada", "recusadas")}`}>
              <Variacao atual={soma((d) => d.logins)} anterior={g.previous.logins} periodo={periodo} />
            </CabecaBloco>
            <GraficoBarras rotulo="Logins e recusados por dia" pontos={pontos((d) => d.logins, (d) => d.failed)}
              series={[{ nome: "Logins", cor: COR.azul }, { nome: "Recusados", cor: COR.vermelho }]} formatar={inteiro} />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="De onde vem o vídeo" sub="Tempo por tipo de fonte" />
            {g.sources.length === 0 ? <Vazio texto="Ninguém assistiu ainda." /> : <Rosca partes={fatias(g.sources, nomeFonte)} rotuloTotal="fontes" />}
          </section>
          {horas && (
            <section className="adm-bloco">
              <CabecaBloco titulo="Horários de pico" sub="Tempo assistido por hora do dia (seu horário)" />
              <div className="adm-horas" role="img" aria-label="Tempo assistido por hora do dia">
                {(() => {
                  const max = Math.max(1, ...pontosHora.map((p) => p.valor));
                  return pontosHora.map((p) => (
                    <span key={p.hora} title={`${String(p.hora).padStart(2, "0")}h · ${duracao(p.valor)}`}>
                      <i style={{ height: `${Math.max(3, (p.valor / max) * 100)}%` }} />
                      {p.hora % 6 === 0 && <small>{p.hora}h</small>}
                    </span>
                  ));
                })()}
              </div>
            </section>
          )}
        </div>
      )}

      <div className="adm-duas">
        <section className="adm-bloco">
          <CabecaBloco titulo="Assistindo agora">
            <button className="adm-link" onClick={() => irPara({ aba: "assistindo" })}>Ver tudo →</button>
          </CabecaBloco>
          {r.watchingNow.list.length === 0 ? <Vazio texto="Ninguém assistindo neste momento." /> : (
            <ul className="adm-lista">
              {r.watchingNow.list.slice(0, 8).map((p) => (
                <li key={p.id}><button onClick={() => irPara({ aba: "usuarios", usuario: p.userId })}>
                  {p.poster ? <img className="adm-capa-mini" src={mediaUrl(p.poster)} alt="" loading="lazy" /> : <span className="adm-avatar">{(p.userName || p.email || "?").charAt(0).toUpperCase()}</span>}
                  <span className="adm-lista-texto"><strong>{p.name}{episodio(p.videoId) && <small className="adm-fraco"> · {episodio(p.videoId)}</small>}</strong>
                    <small>{p.userName || p.email} · {p.device || "—"}</small></span>
                  <span className="adm-lista-fim">{p.duration ? <span className="adm-selo verde">{Math.min(100, Math.round((p.position / p.duration) * 100))}%</span> : <span className="adm-selo verde">Ao vivo</span>}</span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
        <section className="adm-bloco">
          <CabecaBloco titulo="Mais assistidos na semana" />
          {r.topTitles.length === 0 ? <Vazio texto="Nada assistido nos últimos 7 dias." /> : (
            <ul className="adm-lista">
              {r.topTitles.map((t, i) => (
                <li key={`${t.type}:${t.itemId}`}><div className="adm-lista-linha">
                  <span className="adm-rank">{i + 1}</span>
                  {t.poster && <img className="adm-capa-mini" src={mediaUrl(t.poster)} alt="" loading="lazy" />}
                  <span className="adm-lista-texto"><strong>{t.name}</strong><small>{t.viewers} {t.viewers === 1 ? "pessoa" : "pessoas"}</small></span>
                  <span className="adm-lista-fim">{duracao(t.seconds)}</span>
                </div></li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="adm-fraco adm-nota">Servidor ligado há {duracao(r.uptimeSeconds)} · versão {r.version.version}</p>
    </div>
  );
}

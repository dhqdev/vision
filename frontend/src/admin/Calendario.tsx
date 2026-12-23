/**
 * Painel › Pagamentos › Calendário: quando cada pessoa paga, mês a mês. Sai das assinaturas e dos Pix:
 *  - recebido: Pix aprovado, no dia em que foi aprovado;
 *  - previsto: o vencimento da assinatura paga e as renovações seguintes (a cada "duração do plano");
 *  - fim do teste: o dia em que o teste grátis acaba (e o 1º pagamento esperado, no preço do plano);
 *  - vencido: venceu (ou o teste acabou) e a pessoa não pagou;
 *  - recusado: Pix recusado, no dia da recusa.
 * As etiquetas da legenda filtram o que aparece.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { DIA, reais } from "../assinatura/estado";
import { adminApi, type Assinatura, type Pagamento } from "./api";
import { CarregandoBloco, msg } from "./pecas";
import "./calendario.css";

type Tipo = "recebido" | "previsto" | "fim-teste" | "vencido" | "recusado";
const TIPOS: Tipo[] = ["recebido", "previsto", "fim-teste", "vencido", "recusado"];

interface Evento {
  chave: string; dia: string; em: number; tipo: Tipo; usuarioId: string; nome: string; email: string;
  valor: number; detalhe: string;
}

interface Cliente { id: string; nome: string; email: string; assinatura: Assinatura | null }

interface Teste {
  cliente: Cliente; inicio: number; fim: number; total: number; faltam: number; acabou: boolean; valor: number;
}

const ROTULO: Record<Tipo, string> = {
  recebido: "Aprovado", previsto: "Vai vencer", "fim-teste": "Fim do teste", vencido: "Atrasado", recusado: "Recusado",
};
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
/** Quantos meses para frente o calendário projeta as renovações. */
const MESES_A_FRENTE = 24;

const chaveDia = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const chaveMes = (ano: number, mes: number) => `${ano}-${String(mes + 1).padStart(2, "0")}`;
const diaCurto = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const diaLongo = (dia: string) => {
  const [a, m, d] = dia.split("-").map(Number);
  const s = new Date(a, m - 1, d, 12).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const primeiroNome = (n: string) => n.split(/[\s@]/)[0] || n;
const dias = (n: number) => `${n} dia${n === 1 ? "" : "s"}`;

/** Quanto a pessoa paga por ciclo: o valor da assinatura paga ou o preço do plano. */
const valorDoCiclo = (a: Assinatura) => (!a.trial && a.priceCents > 0 ? a.priceCents : a.planPriceCents || a.priceCents);

/** De cada pessoa, a assinatura em vigor que vence por último; sem nenhuma em vigor, a mais nova. */
function assinaturaDeCadaUm(todas: Assinatura[]): Map<string, Assinatura> {
  const de = new Map<string, Assinatura>();
  const fim = (a: Assinatura) => a.expiresAt ?? Infinity;
  for (const a of todas) {
    const b = de.get(a.userId);
    const vale = a.state === "active";
    if (!b || (vale && (b.state !== "active" || fim(a) > fim(b))) || (!vale && b.state !== "active" && a.createdAt > b.createdAt)) de.set(a.userId, a);
  }
  return de;
}

function montar(assinaturas: Assinatura[], pagamentos: Pagamento[], agora: number) {
  const clientes = new Map<string, Cliente>();
  for (const [id, a] of assinaturaDeCadaUm(assinaturas)) clientes.set(id, { id, nome: a.userName || a.email, email: a.email, assinatura: a });
  const quem = (p: Pagamento): Cliente => {
    const c = clientes.get(p.userId) ?? { id: p.userId, nome: p.userName || p.email || "Conta apagada", email: p.email ?? "", assinatura: null };
    clientes.set(p.userId, c);
    return c;
  };
  const eventos: Evento[] = [];
  const add = (c: Cliente, tipo: Tipo, em: number, valor: number, detalhe: string, n = 0) =>
    eventos.push({ chave: `${tipo}-${c.id}-${em}-${n}`, dia: chaveDia(em), em, tipo, usuarioId: c.id, nome: c.nome, email: c.email, valor, detalhe });

  for (const p of pagamentos) {
    const em = p.decidedAt ?? p.createdAt;
    if (p.status === "approved") add(quem(p), "recebido", em, p.priceCents, `${p.planName || "Plano"} · +${dias(p.days)}`, p.id);
    else if (p.status === "refused") add(quem(p), "recusado", em, p.priceCents, p.reason ? `Motivo: ${p.reason}` : p.planName || "Plano", p.id);
  }

  const limite = new Date(agora);
  limite.setMonth(limite.getMonth() + MESES_A_FRENTE);
  const testes: Teste[] = [];
  for (const c of clientes.values()) {
    const a = c.assinatura;
    if (!a || a.status !== "active" || a.expiresAt === null) continue; // suspensa, cancelada ou sem vencimento
    const vence = a.expiresAt;
    const valor = valorDoCiclo(a);
    const ciclo = Math.max(1, a.planDays || 30) * DIA;
    const plano = a.planName || "Plano";
    const renovacoes = () => {
      for (let em = vence + ciclo, n = 1; em <= limite.getTime(); em += ciclo, n++) add(c, "previsto", em, valor, `Renovação · ${plano}`, n);
    };
    const acabou = vence <= agora;
    if (a.trial) {
      const total = Math.max(1, Math.round((vence - a.startsAt) / DIA));
      testes.push({ cliente: c, inicio: a.startsAt, fim: vence, total, acabou, valor, faltam: acabou ? 0 : Math.max(0, Math.ceil((vence - agora) / DIA)) });
      if (acabou) add(c, "vencido", vence, valor, "O teste grátis acabou e não pagou");
      else add(c, "fim-teste", vence, valor, `Acaba o teste grátis de ${dias(total)}`);
      continue;
    }
    if (acabou) { add(c, "vencido", vence, valor, `Venceu e não renovou · ${plano}`); continue; }
    add(c, "previsto", vence, valor, `Vence ${plano}`);
    renovacoes();
  }
  eventos.sort((x, y) => x.em - y.em);
  testes.sort((x, y) => Number(x.acabou) - Number(y.acabou) || (x.acabou ? y.fim - x.fim : x.fim - y.fim));
  const lista = [...clientes.values()]
    .filter((c) => eventos.some((e) => e.usuarioId === c.id))
    .sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
  return { eventos, testes, clientes: lista };
}

/* O mês e o cliente escolhidos continuam ao voltar de dentro de um cliente. */
const lembrar: { ano: number; mes: number; cliente: string | null; tipos: Tipo[] } = (() => {
  const d = new Date();
  return { ano: d.getFullYear(), mes: d.getMonth(), cliente: null, tipos: [] };
})();

const IconeVolta = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>;
const IconeVai = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>;
const IconeBusca = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
const IconeFiltro = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16l-6 7.5V19l-4 2v-8.5z" /></svg>;

export function CalendarioRecebimentos({ abrirCliente }: { abrirCliente: (id: string) => void }) {
  const [dados, setDados] = useState<{ assinaturas: Assinatura[]; pagamentos: Pagamento[]; agora: number } | null>(null);
  const [mostrar, setMostrar] = useState<Set<Tipo>>(() => new Set(lembrar.tipos));
  const [erro, setErro] = useState("");
  const [ano, setAno] = useState(lembrar.ano);
  const [mes, setMes] = useState(lembrar.mes);
  const [cliente, setCliente] = useState<string | null>(lembrar.cliente);
  const [diaEscolhido, setDiaEscolhido] = useState<string | null>(null);
  const listaRef = useRef<HTMLDivElement>(null);

  const buscar = () => {
    setErro("");
    Promise.all([adminApi.assinaturas(), adminApi.pagamentos()])
      .then(([assinaturas, pagamentos]) => setDados({ assinaturas, pagamentos, agora: Date.now() }))
      .catch((x) => setErro(msg(x)));
  };
  useEffect(buscar, []);
  useEffect(() => { lembrar.ano = ano; lembrar.mes = mes; lembrar.cliente = cliente; lembrar.tipos = [...mostrar]; }, [ano, mes, cliente, mostrar]);

  const agora = dados?.agora ?? 0;
  const base = useMemo(() => (dados ? montar(dados.assinaturas, dados.pagamentos, dados.agora) : null), [dados]);

  if (erro) return <div className="adm-vazio">{erro} <button className="adm-secundario" onClick={buscar}>Tentar de novo</button></div>;
  if (!base) return <CarregandoBloco />;

  const doCliente = cliente !== null ? base.clientes.find((c) => c.id === cliente) ?? null : null;
  const doFiltro = cliente !== null ? base.eventos.filter((e) => e.usuarioId === cliente) : base.eventos;
  const eventos = mostrar.size ? doFiltro.filter((e) => mostrar.has(e.tipo)) : doFiltro;
  const contaTipo = (t: Tipo) => doFiltro.filter((e) => e.tipo === t && e.dia.startsWith(chaveMes(ano, mes))).length;
  const alternar = (t: Tipo) => setMostrar((m) => { const n = new Set(m); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const testes = cliente !== null ? base.testes.filter((t) => t.cliente.id === cliente) : base.testes;
  const prefixo = chaveMes(ano, mes);
  const doMes = eventos.filter((e) => e.dia.startsWith(prefixo));
  const porDia = new Map<string, Evento[]>();
  for (const e of doMes) porDia.set(e.dia, [...(porDia.get(e.dia) ?? []), e]);
  // Os totais não mudam com as etiquetas: são sempre do mês (e do cliente, se escolhido).
  const doMesTudo = doFiltro.filter((e) => e.dia.startsWith(prefixo));
  const soma = (t: Tipo[]) => doMesTudo.filter((e) => t.includes(e.tipo)).reduce((s, e) => s + e.valor, 0);
  const conta = (t: Tipo[]) => doMesTudo.filter((e) => t.includes(e.tipo)).length;
  const hoje = chaveDia(agora);
  const noDia = diaEscolhido && diaEscolhido.startsWith(prefixo) ? diaEscolhido : null;
  const agenda = [...porDia.entries()].filter(([d]) => !noDia || d === noDia);
  const testesAtivos = testes.filter((t) => !t.acabou);
  const testesAcabados = testes.filter((t) => t.acabou && agora - t.fim < 30 * DIA);

  const irMes = (delta: number) => {
    const d = new Date(ano, mes + delta, 1);
    setAno(d.getFullYear()); setMes(d.getMonth()); setDiaEscolhido(null);
  };
  const irHoje = () => { const d = new Date(); setAno(d.getFullYear()); setMes(d.getMonth()); setDiaEscolhido(null); };
  const escolherDia = (d: string) => {
    setDiaEscolhido((x) => (x === d ? null : d));
    // No celular a lista fica embaixo do calendário: leva até ela.
    if (window.matchMedia("(max-width: 860px)").matches) setTimeout(() => listaRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };
  const filtrar = (id: string | null) => { setCliente(id); setDiaEscolhido(null); };
  const irPara = (e: Evento) => { const d = new Date(e.em); setAno(d.getFullYear()); setMes(d.getMonth()); setDiaEscolhido(e.dia); };

  // Grade do mês: começa no domingo da 1ª semana.
  const primeiro = new Date(ano, mes, 1);
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const celulas: (string | null)[] = [...Array(primeiro.getDay()).fill(null)];
  for (let d = 1; d <= diasNoMes; d++) celulas.push(`${prefixo}-${String(d).padStart(2, "0")}`);
  while (celulas.length % 7) celulas.push(null);

  const proximos = doCliente ? eventos.filter((e) => e.em >= agora - DIA && (e.tipo === "previsto" || e.tipo === "fim-teste")).slice(0, 6) : [];
  const ultimoRecebido = doCliente ? [...eventos].reverse().find((e) => e.tipo === "recebido") : undefined;
  const vencidoDele = doCliente ? eventos.find((e) => e.tipo === "vencido") : undefined;

  return (
    <div className="cal">
      <div className="cal-topo">
        <div className="cal-mes" role="group" aria-label="Mês">
          <button className="cal-seta" onClick={() => irMes(-1)} aria-label="Mês anterior">{IconeVolta}</button>
          <h2>{MESES[mes]} <span>{ano}</span></h2>
          <button className="cal-seta" onClick={() => irMes(1)} aria-label="Próximo mês">{IconeVai}</button>
          {prefixo !== hoje.slice(0, 7) && <button className="cal-hoje" onClick={irHoje}>Hoje</button>}
        </div>
        <BuscaCliente clientes={base.clientes} escolhido={doCliente} aoEscolher={filtrar} />
      </div>

      <div className="cal-etiquetas" role="group" aria-label="Mostrar só">
        <button className={mostrar.size === 0 ? "ativo" : ""} onClick={() => setMostrar(new Set())}>Tudo</button>
        {TIPOS.map((t) => {
          const n = contaTipo(t);
          return (
            <button key={t} className={`${t}${mostrar.has(t) ? " ativo" : ""}`} aria-pressed={mostrar.has(t)} onClick={() => alternar(t)}>
              <i />{ROTULO[t]}{n > 0 && <b>{n}</b>}
            </button>
          );
        })}
      </div>

      {doCliente && (
        <div className="cal-cliente">
          <button className="cal-cliente-abrir" onClick={() => abrirCliente(doCliente.id)}>
            <span className="adm-avatar">{doCliente.nome.charAt(0).toUpperCase()}</span>
            <span className="cal-cliente-nome"><strong>{doCliente.nome}</strong><small>{doCliente.email}</small></span>
            <span className="cal-cliente-ir">Abrir cliente {IconeVai}</span>
          </button>
          <div className="cal-cliente-info">
            <div><span>Paga</span><strong>{doCliente.assinatura ? reais(valorDoCiclo(doCliente.assinatura)) : "—"}</strong>
              <small>{doCliente.assinatura?.planId ? `${doCliente.assinatura.planName} · a cada ${dias(doCliente.assinatura.planDays || 30)}` : "sem plano"}</small></div>
            <div><span>Próximo</span><strong>{proximos[0] ? diaCurto(proximos[0].em) : vencidoDele ? "Atrasado" : "—"}</strong>
              <small>{proximos[0] ? ROTULO[proximos[0].tipo] : vencidoDele ? `desde ${diaCurto(vencidoDele.em)}` : "nada previsto"}</small></div>
            <div><span>Último Pix</span><strong>{ultimoRecebido ? diaCurto(ultimoRecebido.em) : "—"}</strong>
              <small>{ultimoRecebido ? reais(ultimoRecebido.valor) : "nenhum ainda"}</small></div>
          </div>
          {proximos.length > 1 && (
            <div className="cal-proximos" aria-label="Próximos pagamentos">
              {proximos.map((e) => (
                <button key={e.chave} className={`cal-proximo ${e.tipo}`} onClick={() => irPara(e)}>
                  <strong>{diaCurto(e.em)}</strong><small>{reais(e.valor)}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="cal-resumo">
        <div className="cal-total recebido"><span>Recebido</span><strong>{reais(soma(["recebido"]))}</strong><small>{conta(["recebido"])} Pix aprovado{conta(["recebido"]) === 1 ? "" : "s"}</small></div>
        <div className="cal-total previsto"><span>A receber</span><strong>{reais(soma(["previsto", "fim-teste"]))}</strong><small>{conta(["previsto", "fim-teste"])} vencimento{conta(["previsto", "fim-teste"]) === 1 ? "" : "s"}</small></div>
        <div className="cal-total vencido"><span>Não pagaram</span><strong>{reais(soma(["vencido"]))}</strong><small>{conta(["vencido"])} cliente{conta(["vencido"]) === 1 ? "" : "s"}</small></div>
        <div className="cal-total teste"><span>Em teste grátis</span><strong>{testesAtivos.length}</strong><small>{testesAtivos.length ? `próximo acaba ${diaCurto(testesAtivos[0].fim)}` : "ninguém agora"}</small></div>
      </div>

      <div className="cal-corpo">
        <div className="cal-grade-caixa">
          <div className="cal-grade" role="grid" aria-label={`${MESES[mes]} de ${ano}`}>
            {SEMANA.map((s) => <div key={s} className="cal-semana" role="columnheader">{s}</div>)}
            {celulas.map((d, i) => {
              if (!d) return <div key={`v${i}`} className="cal-dia vazio" />;
              const lista = porDia.get(d) ?? [];
              const total = lista.reduce((s, e) => s + (e.tipo === "recusado" ? 0 : e.valor), 0);
              return (
                <button key={d} role="gridcell" aria-selected={noDia === d}
                  className={`cal-dia${d === hoje ? " hoje" : ""}${noDia === d ? " escolhido" : ""}${lista.length ? " tem" : ""}${d < hoje ? " passou" : ""}`}
                  onClick={() => escolherDia(d)} aria-label={`${diaLongo(d)}: ${lista.length ? `${lista.length} pagamento${lista.length > 1 ? "s" : ""}` : "nada"}`}>
                  <span className="cal-dia-num">{Number(d.slice(8))}</span>
                  {lista.length > 0 && <>
                    <span className="cal-pilulas">
                      {lista.slice(0, 3).map((e) => <span key={e.chave} className={`cal-pilula ${e.tipo}`}>{primeiroNome(e.nome)}</span>)}
                      {lista.length > 3 && <span className="cal-mais">+{lista.length - 3}</span>}
                    </span>
                    <span className="cal-pontos" aria-hidden>
                      {lista.slice(0, 4).map((e) => <i key={e.chave} className={e.tipo} />)}
                    </span>
                    {total > 0 && <span className="cal-dia-total">{reais(total).replace(/,00$/, "")}</span>}
                  </>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="cal-agenda" ref={listaRef}>
          <div className="cal-agenda-topo">
            <h3>{noDia ? diaLongo(noDia) : `${MESES[mes]}: ${doMes.length ? `${doMes.length} pagamento${doMes.length > 1 ? "s" : ""}` : "nada"}`}</h3>
            {noDia && <button className="adm-secundario" onClick={() => setDiaEscolhido(null)}>Ver o mês todo</button>}
          </div>
          {agenda.length === 0 ? (
            <div className="adm-vazio">{mostrar.size ? "Nada com essas etiquetas aqui." : noDia ? "Nenhum pagamento neste dia." : doCliente ? `Nada de ${primeiroNome(doCliente.nome)} neste mês.` : "Nenhum pagamento neste mês."}</div>
          ) : agenda.map(([d, lista]) => (
            <section key={d} className="cal-agenda-dia">
              {!noDia && <h4 className={d === hoje ? "hoje" : ""}>{d === hoje ? "Hoje · " : ""}{diaLongo(d)}</h4>}
              {lista.map((e) => (
                <div key={e.chave} className={`cal-item ${e.tipo}`}>
                  <button className="cal-item-abrir" onClick={() => abrirCliente(e.usuarioId)} title="Abrir a conta">
                    <span className="adm-avatar">{e.nome.charAt(0).toUpperCase()}</span>
                    <span className="cal-item-texto">
                      <strong>{e.nome}</strong>
                      <small><b className={`cal-selo ${e.tipo}`}>{ROTULO[e.tipo]}</b>{e.detalhe}{e.tipo === "fim-teste" ? ` · às ${hora(e.em)}` : ""}</small>
                    </span>
                    <span className="cal-item-valor">{reais(e.valor)}</span>
                    <span className="cal-item-seta" aria-hidden>{IconeVai}</span>
                  </button>
                  {cliente === null && (
                    <button className="cal-item-filtro" onClick={() => filtrar(e.usuarioId)} aria-label={`Ver só ${e.nome}`} title="Ver só este cliente">{IconeFiltro}</button>
                  )}
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>

      <section className="cal-testes">
        <h3>Teste grátis</h3>
        {testesAtivos.length === 0 && testesAcabados.length === 0 ? (
          <div className="adm-vazio">{doCliente ? `${primeiroNome(doCliente.nome)} não está em teste grátis.` : "Ninguém em teste grátis agora."}</div>
        ) : (
          <div className="cal-testes-lista">
            {[...testesAtivos, ...testesAcabados].map((t) => (
              <button key={t.cliente.id} className={`cal-teste${t.acabou ? " acabou" : ""}`} onClick={() => abrirCliente(t.cliente.id)}>
                <span className="cal-teste-topo">
                  <span className="adm-avatar">{t.cliente.nome.charAt(0).toUpperCase()}</span>
                  <span className="cal-item-texto"><strong>{t.cliente.nome}</strong><small>{t.cliente.email}</small></span>
                  <span className={`cal-teste-faltam${t.fim - agora < 2 * DIA && !t.acabou ? " urgente" : ""}`}>
                    {t.acabou ? "Acabou" : t.fim - agora < DIA ? `Acaba em ${Math.max(1, Math.round((t.fim - agora) / 3_600_000))} h` : `Faltam ${dias(t.faltam)}`}
                  </span>
                </span>
                <span className="cal-barra" aria-hidden><i style={{ width: `${t.acabou ? 100 : Math.max(4, (Math.max(0, agora - t.inicio) / Math.max(1, t.fim - t.inicio)) * 100)}%` }} /></span>
                <span className="cal-teste-datas">
                  <span><small>Começou</small>{diaCurto(t.inicio)}</span>
                  <span><small>Duração</small>{dias(t.total)}</span>
                  <span><small>{t.acabou ? "Acabou" : "Acaba"}</small>{diaCurto(t.fim)} {hora(t.fim)}</span>
                  {t.valor > 0 && <span><small>{t.acabou ? "Não pagou" : "Depois paga"}</small>{reais(t.valor)}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Campo de busca de cliente: digita, aparece a lista, escolhe; com cliente escolhido vira um chip com ×. */
function BuscaCliente({ clientes, escolhido, aoEscolher }: { clientes: Cliente[]; escolhido: Cliente | null; aoEscolher: (id: string | null) => void }) {
  const [texto, setTexto] = useState("");
  const [aberto, setAberto] = useState(false);
  const [foco, setFoco] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, [aberto]);
  const termo = texto.trim().toLowerCase();
  const achados = clientes.filter((c) => !termo || c.nome.toLowerCase().includes(termo) || c.email.toLowerCase().includes(termo)).slice(0, 30);
  const escolher = (c: Cliente) => { aoEscolher(c.id); setTexto(""); setAberto(false); };

  if (escolhido) {
    return (
      <div className="cal-busca">
        <div className="cal-chip">
          <span>Só <strong>{escolhido.nome}</strong></span>
          <button onClick={() => aoEscolher(null)} aria-label="Ver todos os clientes">×</button>
        </div>
      </div>
    );
  }
  return (
    <div className="cal-busca" ref={caixa}>
      <label className="cal-busca-campo">
        {IconeBusca}
        <input value={texto} placeholder={`Filtrar por cliente (${clientes.length})`} aria-label="Filtrar por cliente"
          role="combobox" aria-expanded={aberto} aria-controls="cal-busca-lista" autoComplete="off"
          onFocus={() => setAberto(true)} onChange={(e) => { setTexto(e.target.value); setAberto(true); setFoco(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setFoco((f) => Math.min(achados.length - 1, f + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setFoco((f) => Math.max(0, f - 1)); }
            else if (e.key === "Enter" && achados[foco]) escolher(achados[foco]);
            else if (e.key === "Escape") setAberto(false);
          }} />
      </label>
      {aberto && (
        <ul className="cal-busca-lista" id="cal-busca-lista" role="listbox">
          {achados.length === 0 ? <li className="cal-busca-nada">Nenhum cliente com esse nome</li> : achados.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === foco}>
              <button className={i === foco ? "foco" : ""} onMouseEnter={() => setFoco(i)} onClick={() => escolher(c)}>
                <span className="adm-avatar">{c.nome.charAt(0).toUpperCase()}</span>
                <span className="cal-item-texto"><strong>{c.nome}</strong><small>{c.email}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

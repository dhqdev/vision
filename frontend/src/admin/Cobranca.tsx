/**
 * Painel › Pagamentos (o calendário de recebimentos e o Mercado Pago), Planos, e a assinatura de
 * cada pessoa (na ficha dela, em Usuários). O dinheiro cai direto na conta do Mercado Pago de quem
 * administra; sem o Access Token salvo a cobrança fica desligada e ninguém é bloqueado.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { DIA, reais } from "../assinatura/estado";
import { nomeDoPlano, SELO_PAGAMENTO, seloDa } from "../assinatura/situacao";
import type { User } from "../types";
import { adminApi, data, dataHora, type Assinatura, type Cobranca, type Pagamento, type Plano } from "./api";
import { CalendarioRecebimentos } from "./Calendario";
import { avisar, Campo, Carregando, CarregandoBloco, confirmar, Modal, pedir, Rolagem, tentar, Vazio } from "./pecas";
import { buildQrSvg } from "./qrCode";
import "./cobranca.css";

/** "1.234,56" e "1234.56" viram 123456. */
const centavos = (v: string) => Math.round(Number(v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v) * 100) || 0;
const emReais = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const paraCampo = (ms: number | null) => {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/* ───────────── pagamentos ───────────── */

export function Pagamentos({ aba, aoTrocar, abrirUsuario }: { aba: "calendario" | "config"; aoTrocar: (a: "calendario" | "config") => void; abrirUsuario: (id: string) => void }) {
  const [cobranca, setCobranca] = useState<Cobranca | null>(null);
  useEffect(() => { void tentar(adminApi.cobranca).then((r) => r && setCobranca(r)); }, []);
  return (
    <>
      <div className="adm-filtros">
        <button className={aba === "calendario" ? "ativo" : ""} onClick={() => aoTrocar("calendario")}>Calendário</button>
        <button className={aba === "config" ? "ativo" : ""} onClick={() => aoTrocar("config")}>Configuração</button>
      </div>
      {aba === "calendario" && cobranca && (!cobranca.enabled || cobranca.error) && (
        <div className="adm-aviso-pix">
          <span>{cobranca.enabled ? `Mercado Pago com problema: ${cobranca.error}` : "A cobrança está desligada: todos usam o Vision sem pagar. Salve o Access Token do Mercado Pago para ligar."}</span>
          <button className="adm-secundario" onClick={() => aoTrocar("config")}>Configurar</button>
        </div>
      )}
      {aba === "calendario" ? <CalendarioRecebimentos abrirCliente={abrirUsuario} />
        : cobranca ? <Configuracao cobranca={cobranca} aoSalvar={setCobranca} /> : <CarregandoBloco />}
    </>
  );
}

function Configuracao({ cobranca, aoSalvar }: { cobranca: Cobranca; aoSalvar: (c: Cobranca) => void }) {
  const [dias, setDias] = useState(String(cobranca.trialDays));
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const r = await tentar(() => adminApi.salvarCobranca({ trialDays: Number(dias) || 0 }), "Teste grátis salvo");
    if (r) aoSalvar(r);
  };
  return (
    <div className="adm-duas">
      <MercadoPago cobranca={cobranca} aoSalvar={aoSalvar} />
      <section className="adm-bloco">
        <h3>Teste grátis</h3>
        <form className="adm-form" onSubmit={enviar}>
          <Campo rotulo="Dias grátis (0 = nenhum)"><input type="number" min={0} max={365} value={dias} onChange={(e) => setDias(e.target.value)} /></Campo>
          <p className="adm-fraco">Vale uma vez por conta, na primeira vez que a pessoa abre o app com a cobrança ligada. Quem já usa o Vision também ganha.</p>
          <div className="adm-acoes"><button className="adm-primario">Salvar</button></div>
        </form>
      </section>
    </div>
  );
}

/** Pagamento pelo Mercado Pago (Pix): o banco confirma e o acesso libera sozinho. É a única forma de pagar. */
function MercadoPago({ cobranca: c, aoSalvar }: { cobranca: Cobranca; aoSalvar: (c: Cobranca) => void }) {
  const [token, setToken] = useState("");
  const [segredo, setSegredo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [trocando, setTrocando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: { token?: string; secret?: string } = {};
    if (token.trim()) corpo.token = token.trim();
    if (segredo.trim()) corpo.secret = segredo.trim();
    if (!corpo.token && !corpo.secret) return;
    if (corpo.token && !c.enabled && !(await confirmar("Ligar a cobrança?", `Quem não é administrador passa a precisar de um plano para assistir${c.trialDays ? `, depois de ${c.trialDays} dia${c.trialDays > 1 ? "s" : ""} de teste grátis` : ""}.`, { ok: "Ligar" }))) return;
    setOcupado(true);
    const r = await tentar(() => adminApi.salvarCobranca(corpo), corpo.token ? "Access Token conferido e salvo" : "Assinatura secreta salva");
    setOcupado(false);
    if (r) { aoSalvar(r); setToken(""); setSegredo(""); setTrocando(false); }
  };
  const testar = async () => {
    setOcupado(true);
    const r = await tentar(adminApi.testarCobranca);
    setOcupado(false);
    if (r) aoSalvar(r);
  };
  const desligar = async () => {
    if (!(await confirmar("Desligar o Mercado Pago?", "A cobrança para: ninguém consegue pagar e todos voltam a assistir sem assinatura.", { ok: "Desligar", perigo: true }))) return;
    const r = await tentar(() => adminApi.salvarCobranca({ token: "", secret: "" }), "Mercado Pago desligado");
    if (r) aoSalvar(r);
  };
  const ligado = c.enabled;
  const validado = ligado && !c.error && !!c.checkedAt;
  const selo = !ligado ? <span className="adm-selo cinza">Desligado</span>
    : c.error ? <span className="adm-selo vermelho">Com problema</span>
      : validado ? <span className="adm-selo verde">✓ Configurado e validado</span>
        : <span className="adm-selo amarelo">Salvo, ainda não conferido</span>;
  return (
    <section className="adm-bloco">
      <h3>Pagamento pelo Mercado Pago</h3>
      <p className="adm-mp-estado">{selo}{c.test && <span className="adm-selo azul">Modo teste (TEST-)</span>}</p>
      {ligado ? (
        <dl className="adm-mp-dados">
          <dt>Access Token</dt><dd><code>{c.tokenStart}••••••••{c.tokenEnd}</code></dd>
          {c.account && <><dt>Conta</dt><dd>{c.account}</dd></>}
          {c.checkedAt ? <><dt>Conferido em</dt><dd>{new Date(c.checkedAt).toLocaleString("pt-BR")}</dd></> : null}
          <dt>Aviso (webhook)</dt><dd>{c.secretSaved ? "Assinatura secreta salva" : "Sem assinatura secreta (opcional)"}</dd>
        </dl>
      ) : (
        <p className="adm-fraco">No Mercado Pago, abra Suas integrações, crie uma aplicação e, em <b>Credenciais de produção</b>, copie o <b>Access Token</b> (não a Public Key). Cole aqui. Sem ele, a cobrança fica desligada.</p>
      )}
      {c.error && <p className="adm-mp-erro" role="alert">{c.error}</p>}
      {validado && <p className="adm-fraco">Cada Pix vira uma cobrança no Mercado Pago e, quando cai, o acesso libera sozinho.</p>}
      {ligado && !trocando ? (
        <div className="adm-acoes">
          <button type="button" className="adm-secundario" disabled={ocupado} onClick={() => void testar()}>{ocupado ? "Conferindo…" : "Testar conexão"}</button>
          <button type="button" className="adm-secundario" onClick={() => setTrocando(true)}>Trocar chaves</button>
          <button type="button" className="adm-secundario" onClick={() => void desligar()}>Desligar</button>
        </div>
      ) : (
        <form className="adm-form" onSubmit={enviar}>
          <Campo rotulo={ligado ? "Novo Access Token (deixe vazio para manter)" : "Access Token de produção"}>
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="APP_USR-1234567890123456-…" />
          </Campo>
          <Campo rotulo={c.secretSaved ? "Nova assinatura secreta do webhook (deixe vazio para manter)" : "Assinatura secreta do webhook (opcional)"}>
            <input type="password" autoComplete="off" value={segredo} onChange={(e) => setSegredo(e.target.value)} />
          </Campo>
          <p className="adm-fraco">Ao salvar, o token é conferido direto no Mercado Pago. Webhook (evento Pagamentos): <code>{c.webhookUrl}</code>. Sem ele funciona também: o app pergunta ao banco enquanto mostra o QR.</p>
          <div className="adm-acoes">
            {trocando && <button type="button" className="adm-secundario" onClick={() => { setTrocando(false); setToken(""); setSegredo(""); }}>Cancelar</button>}
            <button className="adm-primario" disabled={ocupado}>{ocupado ? "Conferindo no Mercado Pago…" : "Salvar e conferir"}</button>
          </div>
        </form>
      )}
      {ligado && <PixDeTeste />}
    </section>
  );
}

const NOME_STATUS_MP: Record<string, string> = {
  pending: "Esperando o pagamento…", in_process: "Em análise…", approved: "✓ Pago! O Mercado Pago está funcionando.",
  rejected: "Recusado pelo banco", cancelled: "Cancelado / venceu", expired: "Venceu",
};

/** Pix real de R$ 1,00 para conferir o caminho inteiro: gera, mostra o QR e acompanha até cair. */
function PixDeTeste() {
  const [pix, setPix] = useState<{ id: string; code: string } | null>(null);
  const [status, setStatus] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const qr = useMemo(() => (pix ? buildQrSvg(pix.code, 180) : ""), [pix]);
  const gerar = async () => {
    setOcupado(true);
    const r = await tentar(adminApi.pixDeTeste);
    setOcupado(false);
    if (r) { setPix(r); setStatus("pending"); }
  };
  const esperando = !!pix && ["pending", "in_process"].includes(status);
  useEffect(() => {
    if (!pix || !esperando) return;
    const t = window.setInterval(() => { void adminApi.situacaoPixDeTeste(pix.id).then((r) => setStatus(r.status)).catch(() => undefined); }, 4000);
    return () => window.clearInterval(t);
  }, [pix, esperando]);
  const copiar = () => { if (pix) void navigator.clipboard?.writeText(pix.code).then(() => avisar("Código copiado")); };
  return (
    <div className="adm-mp-teste">
      <h4>Testar com R$ 1,00</h4>
      {!pix ? (
        <>
          <p className="adm-fraco">Gera um Pix de verdade de R$ 1,00 na sua conta do Mercado Pago. Pague com outro banco (o Mercado Pago não deixa pagar a própria conta) e veja confirmar aqui.</p>
          <div className="adm-acoes"><button type="button" className="adm-secundario" disabled={ocupado} onClick={() => void gerar()}>{ocupado ? "Gerando…" : "Gerar Pix de teste"}</button></div>
        </>
      ) : (
        <div className="adm-mp-teste-pix">
          <div className="adm-mp-qr" role="img" aria-label="QR Code do Pix de teste" dangerouslySetInnerHTML={{ __html: qr }} />
          <div>
            <p className={`adm-selo ${status === "approved" ? "verde" : esperando ? "amarelo" : "vermelho"}`}>{NOME_STATUS_MP[status] ?? status}</p>
            <div className="adm-acoes">
              <button type="button" className="adm-secundario" onClick={copiar}>Copiar Pix copia e cola</button>
              <button type="button" className="adm-secundario" onClick={() => { setPix(null); setStatus(""); }}>Fechar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── planos ───────────── */

export function Planos() {
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [editando, setEditando] = useState<Plano | "novo" | null>(null);
  const carregar = useCallback(() => { void tentar(adminApi.planos).then((r) => r && setPlanos(r)); }, []);
  useEffect(carregar, [carregar]);
  const apagar = async (p: Plano) => {
    if (!(await confirmar(`Apagar o plano ${p.name}?`, "Se ele já tiver assinaturas, só é desativado.", { ok: "Apagar", perigo: true }))) return;
    const r = await tentar(() => adminApi.apagarPlano(p.id));
    if (r) { avisar(r.deactivated ? "Plano desativado (tem histórico)" : "Plano apagado"); carregar(); }
  };
  return (
    <>
      <div className="adm-barra"><span className="adm-fraco">Os planos definem o preço e quantos dias de acesso cada Pix libera.</span>
        <button className="adm-primario" onClick={() => setEditando("novo")}>+ Novo plano</button></div>
      {!planos ? <CarregandoBloco /> : planos.length === 0 ? <Vazio texto="Nenhum plano ainda." /> : (
        <div className="adm-planos">
          {planos.map((p) => (
            <div key={p.id} className={`adm-plano ${p.active ? "" : "inativo"}`}>
              <header><h3>{p.name}</h3>{!p.active && <span className="adm-selo cinza">Inativo</span>}</header>
              <div className="adm-preco">{reais(p.priceCents)}<small> / {p.durationDays} dias</small></div>
              <p>{p.description || <span className="adm-fraco">Sem descrição</span>}</p>
              <ul><li>{p.subscribers} assinante{p.subscribers === 1 ? "" : "s"} ativo{p.subscribers === 1 ? "" : "s"}</li></ul>
              <div className="adm-botoes"><button onClick={() => setEditando(p)}>Editar</button><button className="perigo" onClick={() => void apagar(p)}>Apagar</button></div>
            </div>
          ))}
        </div>
      )}
      {editando && <EditarPlano plano={editando === "novo" ? null : editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); carregar(); }} />}
    </>
  );
}

function EditarPlano({ plano, aoFechar, aoSalvar }: { plano: Plano | null; aoFechar: () => void; aoSalvar: () => void }) {
  const [f, setF] = useState({
    nome: plano?.name ?? "", descricao: plano?.description ?? "", preco: plano ? emReais(plano.priceCents) : "",
    dias: String(plano?.durationDays ?? 30), ativo: plano?.active ?? true,
  });
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const d = { name: f.nome, description: f.descricao, priceCents: centavos(f.preco), durationDays: Number(f.dias) || 0, active: f.ativo };
    if (await tentar(() => adminApi.salvarPlano(plano?.id ?? null, d), plano ? "Plano salvo" : "Plano criado")) aoSalvar();
  };
  return (
    <Modal titulo={plano ? `Editar ${plano.name}` : "Novo plano"} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Nome"><input required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></Campo>
        <Campo rotulo="Descrição"><input value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} /></Campo>
        <div className="adm-linha">
          <Campo rotulo="Preço (R$)"><input inputMode="decimal" required value={f.preco} onChange={(e) => setF({ ...f, preco: e.target.value })} /></Campo>
          <Campo rotulo="Duração (dias)"><input type="number" min={1} required value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /> Plano ativo (aparece para quem vai pagar)</label>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

/* ───────────── a assinatura de uma pessoa ───────────── */

export function AssinaturaDoUsuario({ u }: { u: User }) {
  const [dados, setDados] = useState<{ assinaturas: Assinatura[]; pagamentos: Pagamento[]; planos: Plano[] } | null>(null);
  const [editando, setEditando] = useState<Assinatura | "nova" | null>(null);
  const carregar = useCallback(() => {
    void tentar(() => Promise.all([adminApi.assinaturas(u.id), adminApi.pagamentos(u.id), adminApi.planos()]))
      .then((r) => r && setDados({ assinaturas: r[0], pagamentos: r[1], planos: r[2] }));
  }, [u.id]);
  useEffect(carregar, [carregar]);
  if (!dados) return <div className="adm-bloco"><Carregando /></div>;

  const mudar = async (a: Assinatura, corpo: Record<string, unknown>, ok: string) => {
    if (await tentar(() => adminApi.editarAssinatura(a.id, corpo), ok)) carregar();
  };
  const renovar = async (a: Assinatura) => {
    const v = await pedir("Renovar por quantos dias?", { rotulo: "Dias", valor: String(a.planDays || 30), numero: true }, { ok: "Renovar" });
    if (v && await tentar(() => adminApi.renovarAssinatura(a.id, Number(v) || 0), "Assinatura renovada")) carregar();
  };
  const cancelar = async (a: Assinatura) => {
    if (await confirmar("Cancelar a assinatura?", "O acesso acaba agora.", { ok: "Cancelar a assinatura", perigo: true })) await mudar(a, { status: "cancelled" }, "Assinatura cancelada");
  };
  return (
    <>
      <div className="adm-barra"><span className="adm-fraco">Sem assinatura em dia, a pessoa só vê a tela de pagamento (com a cobrança ligada).</span>
        <button className="adm-primario" onClick={() => setEditando("nova")}>+ Nova assinatura</button></div>
      {dados.assinaturas.length === 0 ? <Vazio texto="Nenhuma assinatura ainda." /> : (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Plano</th><th>Situação</th><th>Início</th><th>Vence</th><th>Valor</th><th /></tr></thead>
            <tbody>
              {dados.assinaturas.map((a) => {
                const s = seloDa(a);
                return (
                  <tr key={a.id}>
                    <td data-rotulo="Plano">{nomeDoPlano(a)}{a.note && <small className="adm-fraco">{a.note}</small>}</td>
                    <td data-rotulo="Situação"><span className={`adm-selo ${s.cor}`}>{s.rotulo}</span></td>
                    <td data-rotulo="Início">{data(a.startsAt)}</td>
                    <td data-rotulo="Vence">{a.expiresAt ? data(a.expiresAt) : "Nunca"}</td>
                    <td data-rotulo="Valor">{a.priceCents ? reais(a.priceCents) : "Grátis"}</td>
                    <td className="adm-acoes-celula">
                      <div className="adm-botoes">
                        <button onClick={() => void renovar(a)}>Renovar</button>
                        <button onClick={() => setEditando(a)}>Editar</button>
                        {a.status === "active"
                          ? <button onClick={() => void mudar(a, { status: "suspended" }, "Assinatura suspensa")}>Suspender</button>
                          : <button onClick={() => void mudar(a, { status: "active" }, "Assinatura reativada")}>Reativar</button>}
                        {a.status !== "cancelled" && <button className="perigo" onClick={() => void cancelar(a)}>Cancelar</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Rolagem>
      )}
      {dados.pagamentos.length > 0 && (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Pix</th><th>Situação</th><th>Valor</th><th>Quando</th></tr></thead>
            <tbody>
              {dados.pagamentos.map((p) => (
                <tr key={p.id}>
                  <td>{p.planName || "Plano"} · {p.days} dias</td>
                  <td data-rotulo="Situação"><span className={`adm-selo ${SELO_PAGAMENTO[p.status].cor}`}>{SELO_PAGAMENTO[p.status].rotulo}</span>{p.reason && <small className="adm-fraco"> {p.reason}</small>}</td>
                  <td data-rotulo="Valor">{reais(p.priceCents)}</td>
                  <td data-rotulo="Quando">{dataHora(p.decidedAt ?? p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
      {editando && (editando === "nova"
        ? <NovaAssinatura u={u} planos={dados.planos} aoFechar={() => setEditando(null)} aoCriar={() => { setEditando(null); carregar(); }} />
        : <EditarAssinatura a={editando} aoFechar={() => setEditando(null)} aoSalvar={() => { setEditando(null); carregar(); }} />)}
    </>
  );
}

function EditarAssinatura({ a, aoFechar, aoSalvar }: { a: Assinatura; aoFechar: () => void; aoSalvar: () => void }) {
  const [inicio, setInicio] = useState(paraCampo(a.startsAt));
  const [vence, setVence] = useState(paraCampo(a.expiresAt));
  const [vitalicia, setVitalicia] = useState(a.expiresAt === null);
  const [valor, setValor] = useState(emReais(a.priceCents));
  const [obs, setObs] = useState(a.note);
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, unknown> = { note: obs, priceCents: centavos(valor) };
    // Só vai a data que mudou: a hora do vencimento original não se perde.
    if (inicio && inicio !== paraCampo(a.startsAt)) corpo.startsAt = new Date(`${inicio}T00:00:00`).getTime();
    if (vitalicia) corpo.lifetime = true;
    else if (vence && vence !== paraCampo(a.expiresAt)) corpo.expiresAt = new Date(`${vence}T23:59:59`).getTime();
    if (await tentar(() => adminApi.editarAssinatura(a.id, corpo), "Assinatura atualizada")) aoSalvar();
  };
  return (
    <Modal titulo="Editar assinatura" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={salvar}>
        <div className="adm-linha">
          <Campo rotulo="Início"><input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
          <Campo rotulo="Vencimento"><input type="date" required={!vitalicia} value={vence} disabled={vitalicia} onChange={(e) => setVence(e.target.value)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        <Campo rotulo="Valor pago (R$)"><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago via Pix em 10/12" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Salvar</button></div>
      </form>
    </Modal>
  );
}

function NovaAssinatura({ u, planos, aoFechar, aoCriar }: { u: User; planos: Plano[]; aoFechar: () => void; aoCriar: () => void }) {
  const ativos = planos.filter((p) => p.active);
  const [pid, setPid] = useState(ativos[0] ? String(ativos[0].id) : "");
  const [dias, setDias] = useState("");
  const [vitalicia, setVitalicia] = useState(false);
  const [obs, setObs] = useState("");
  const [agora] = useState(() => Date.now());
  const padrao = planos.find((p) => String(p.id) === pid)?.durationDays ?? 30;
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo = { userId: u.id, planId: Number(pid) || 0, days: Number(dias) || padrao, note: obs, ...(vitalicia ? { lifetime: true } : {}) };
    if (await tentar(() => adminApi.criarAssinatura(corpo), "Assinatura criada")) aoCriar();
  };
  return (
    <Modal titulo={`Nova assinatura · ${u.email}`} aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={enviar}>
        <Campo rotulo="Plano">
          <select value={pid} onChange={(e) => setPid(e.target.value)}>
            {ativos.map((p) => <option key={p.id} value={p.id}>{p.name} · {reais(p.priceCents)} · {p.durationDays} dias</option>)}
            <option value="">Personalizada (sem plano)</option>
          </select>
        </Campo>
        <div className="adm-linha">
          <Campo rotulo="Dias de acesso"><input type="number" min={1} disabled={vitalicia} placeholder={String(padrao)} value={dias} onChange={(e) => setDias(e.target.value)} /></Campo>
          <Campo rotulo="Vence em"><input disabled value={vitalicia ? "Nunca" : data(agora + (Number(dias) || padrao) * DIA)} /></Campo>
        </div>
        <label className="adm-check"><input type="checkbox" checked={vitalicia} onChange={(e) => setVitalicia(e.target.checked)} /> Sem vencimento (vitalícia)</label>
        <Campo rotulo="Observação"><input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pago em dinheiro" /></Campo>
        <div className="adm-acoes"><button type="button" className="adm-secundario" onClick={aoFechar}>Cancelar</button><button className="adm-primario">Criar assinatura</button></div>
      </form>
    </Modal>
  );
}

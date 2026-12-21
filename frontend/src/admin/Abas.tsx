/** Abas do painel: assistindo agora, monitoramento, acessos e segurança, erros, Telegram e atualização. */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ApiError, errorMessage, mediaUrl } from "../api";
import {
  adminApi, dataHora, duracao, haQuanto, somar, tamanho,
  type Acesso, type ArquivoTelegram, type Atualizacao, type Contagem, type ErroApp, type Estado2fa, type Monitoramento,
  type PainelTelegram, type Reproducao, type Sessao,
} from "./api";
import { CodigosDeRecuperacao, QrDoAutenticador } from "./DoisFatores";
import {
  aparelho, avisar, CabecaBloco, Campo, Carregando, confirmar, episodio, EVENTO_2FA, Modal, nomeTipo, pedir, Rolagem, tentar, Vazio,
} from "./pecas";
import { TabelaAcessos, TabelaReproducoes, TabelaSessoes } from "./Usuarios";

/* ───────────── assistindo agora ───────────── */

export function Assistindo({ abrirUsuario }: { abrirUsuario: (id: string) => void }) {
  const [agora, setAgora] = useState<Reproducao[] | null>(null);
  const [recentes, setRecentes] = useState<Reproducao[] | null>(null);
  const carregar = useCallback(() => {
    void tentar(() => adminApi.reproducoes(true)).then((r) => r && setAgora(r.playback));
    void tentar(() => adminApi.reproducoes(false)).then((r) => r && setRecentes(r.playback));
  }, []);
  useEffect(() => {
    carregar();
    const t = window.setInterval(carregar, 15000);
    return () => window.clearInterval(t);
  }, [carregar]);
  return (
    <>
      <div className="adm-barra">
        <p className="adm-fraco">Quem está assistindo neste momento (o app avisa a cada 30 segundos) e as últimas reproduções. Atualiza sozinho a cada 15 s.</p>
        <button className="adm-secundario" onClick={carregar}>Atualizar</button>
      </div>
      {!agora ? <Carregando linhas={3} /> : agora.length === 0 ? <Vazio texto="Ninguém assistindo agora." /> : (
        <div className="adm-agora">
          {agora.map((p) => {
            const pct = p.duration ? Math.min(100, Math.round((p.position / p.duration) * 100)) : 0;
            return (
              <button key={p.id} className="adm-agora-cartao" onClick={() => abrirUsuario(p.userId)}>
                {p.poster ? <img src={mediaUrl(p.poster)} alt="" loading="lazy" /> : <span className="adm-agora-sem-capa">{(p.name || "?").charAt(0)}</span>}
                <span className="adm-agora-texto">
                  <strong>{p.name}</strong>
                  <small>{nomeTipo(p.type)}{episodio(p.videoId) ? ` · ${episodio(p.videoId)}` : ""}</small>
                  <small className="adm-fraco">{p.userName || p.email} · {p.device || "—"}</small>
                  {p.duration ? <span className="adm-barra-tempo"><i style={{ width: `${pct}%` }} /></span> : <small className="adm-selo verde">Ao vivo</small>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <section className="adm-bloco" style={{ marginTop: 16 }}>
        <h3>Últimas reproduções</h3>
        {!recentes ? <Carregando linhas={5} /> : <TabelaReproducoes lista={recentes} comUsuario aoAbrir={abrirUsuario} />}
      </section>
    </>
  );
}

/* ───────────── monitoramento ───────────── */

export function MonitoramentoAdmin() {
  const [d, setD] = useState<Monitoramento | null>(null);
  const carregar = useCallback(() => {
    void tentar(adminApi.monitoramento).then((x) => x && setD(x));
  }, []);
  useEffect(() => {
    carregar();
    const t = window.setInterval(carregar, 30000);
    return () => window.clearInterval(t);
  }, [carregar]);
  if (!d) return <Carregando linhas={7} />;
  const memTotal = d.memory?.total ?? 0;
  const memUsada = memTotal ? memTotal - (d.memory?.available ?? 0) : 0;
  const pctMem = memTotal ? Math.round((memUsada / memTotal) * 100) : 0;
  const pctDisco = d.disk?.total ? Math.round((d.disk.used / d.disk.total) * 100) : 0;
  const acertos = d.cache.hits + d.cache.misses ? Math.round((d.cache.hits / (d.cache.hits + d.cache.misses)) * 100) : 0;
  const linhas = Object.entries(d.database.rows ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <div className="adm-barra">
        <p className="adm-fraco">Saúde do servidor do Vision. Atualiza sozinho a cada 30 segundos.</p>
        <button className="adm-secundario" onClick={carregar}>Atualizar agora</button>
      </div>
      <div className="adm-destaques">
        <div className="adm-destaque"><span>Banco de dados</span><strong>{d.database.latencyMs.toLocaleString("pt-BR", { maximumFractionDigits: d.database.latencyMs < 1 ? 2 : 1 })} ms</strong><small>{d.database.ok ? "Respondendo" : "Com problema"} · {tamanho(d.database.sizeBytes)}</small></div>
        <div className="adm-destaque"><span>Assistindo agora</span><strong>{d.watching.length}</strong><small>Aviso do app nos últimos 75 s</small></div>
        <div className="adm-destaque"><span>Aparelhos ativos</span><strong>{d.sessions15m}</strong><small>Nos últimos 15 minutos</small></div>
        <div className="adm-destaque"><span>Logins recusados</span><strong>{d.failedLogins1h}</strong><small>Na última hora</small></div>
        <div className="adm-destaque"><span>No ar há</span><strong>{duracao(d.uptimeSeconds)}</strong><small>Versão {d.version.version}</small></div>
      </div>
      <div className="adm-duas" style={{ marginTop: 16 }}>
        <section className="adm-bloco">
          <h3>Recursos da máquina</h3>
          <p className="adm-fraco">Memória: {memTotal ? `${tamanho(memUsada)} de ${tamanho(memTotal)} (${pctMem}%)` : "indisponível neste sistema"}</p>
          <div className="adm-medidor"><i style={{ width: `${pctMem}%` }} /></div>
          <p className="adm-fraco" style={{ marginTop: 18 }}>Disco dos dados: {d.disk ? `${tamanho(d.disk.used)} de ${tamanho(d.disk.total)} (${pctDisco}%) · ${tamanho(d.disk.free)} livres` : "indisponível"}</p>
          <div className="adm-medidor"><i style={{ width: `${Math.min(100, pctDisco)}%` }} /></div>
          <p className="adm-fraco" style={{ marginTop: 18 }}>Carga (1, 5 e 15 min): {d.load?.length ? d.load.map((v) => v.toFixed(2)).join(" · ") : "indisponível"} · {d.runtime.cpus} CPU{d.runtime.cpus > 1 ? "s" : ""}</p>
        </section>
        <section className="adm-bloco">
          <h3>Processo do Vision</h3>
          <p>Estado: <span className="adm-selo verde">Operacional</span></p>
          <p className="adm-fraco">Versão {d.version.version}{d.version.commit ? ` · ${d.version.commit.slice(0, 7)}` : ""} · {d.runtime.go} · {d.runtime.os}/{d.runtime.arch}</p>
          <p className="adm-fraco">Memória do processo: {tamanho(d.runtime.heapBytes)} em uso · {tamanho(d.runtime.sysBytes)} reservada · {d.runtime.goroutines} tarefas</p>
          <p className="adm-fraco">Cache dos add-ons: {d.cache.entries} de {d.cache.max} respostas · {acertos}% de acerto</p>
          <p className="adm-fraco">Conversão de vídeo (ffmpeg): {d.transcoder.enabled ? `ligada · ${d.transcoder.hlsSessions ?? 0} em HLS agora` : "desligada"}</p>
        </section>
        <section className="adm-bloco">
          <h3>Torrents</h3>
          {!d.torrents.enabled ? <Vazio texto="Motor de torrent desligado (VISION_TORRENT_ENABLED)." /> : (
            <>
              <p className="adm-fraco">{d.torrents.active ?? 0} ativos · {tamanho(d.torrents.downloadSpeed ?? 0)}/s baixando · {d.torrents.peers ?? 0} pares · {tamanho(d.torrents.uploaded ?? 0)} enviados</p>
              {d.torrents.cacheDisk && <p className="adm-fraco">Disco do cache: {tamanho(d.torrents.cacheDisk.free)} livres de {tamanho(d.torrents.cacheDisk.total)}</p>}
              {(d.torrents.list ?? []).length > 0 && (
                <ul className="adm-lista">
                  {(d.torrents.list ?? []).slice(0, 8).map((t) => (
                    <li key={t.infoHash}><div className="adm-lista-linha">
                      <span className="adm-lista-texto"><strong>{t.name || t.infoHash.slice(0, 12)}</strong><small>{tamanho(t.length)} · {t.peers} pares · {tamanho(t.downloadSpeed)}/s</small></span>
                      <span className="adm-lista-fim">{Math.round(t.progress * 100)}%</span>
                    </div></li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
        <section className="adm-bloco">
          <h3>Banco de dados</h3>
          {linhas.length === 0 ? <Vazio texto="Sem contagem." /> : (
            <ul className="adm-lista">
              {linhas.map(([t, n]) => (
                <li key={t}><div className="adm-lista-linha"><span className="adm-lista-texto"><strong className="adm-mono">{t}</strong></span><span className="adm-lista-fim">{n.toLocaleString("pt-BR")}</span></div></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

/* ───────────── acessos e segurança ───────────── */

type AbaAcessos = "acessos" | "falhas" | "sessoes" | "seguranca";

export function Acessos({ inicial, abrirUsuario, estado2fa, aoMudar2fa }: { inicial: string; abrirUsuario: (id: string) => void; estado2fa: Estado2fa; aoMudar2fa: (e: Estado2fa) => void }) {
  const [aba, setAba] = useState<AbaAcessos>(inicial === "falhas" || inicial === "sessoes" || inicial === "seguranca" ? inicial : "acessos");
  const [acessos, setAcessos] = useState<{ logins: Acesso[]; failuresByIP: Contagem[] } | null>(null);
  const [sessoes, setSessoes] = useState<Sessao[] | null>(null);
  const [busca, setBusca] = useState("");
  const carregar = useCallback(() => {
    if (aba === "sessoes") void tentar(() => adminApi.sessoes()).then((r) => r && setSessoes(r.sessions));
    else if (aba === "seguranca") void tentar(() => adminApi.estado2fa()).then((r) => r && aoMudar2fa(r));
    else void tentar(() => adminApi.acessos(aba === "falhas", busca.trim())).then((r) => r && setAcessos(r));
  }, [aba, busca, aoMudar2fa]);
  useEffect(() => {
    const t = setTimeout(carregar, 200);
    return () => clearTimeout(t);
  }, [carregar]);
  return (
    <>
      <div className="adm-barra">
        <div className="adm-filtros">
          {([["acessos", "Todos os logins"], ["falhas", "Tentativas recusadas"], ["sessoes", "Aparelhos conectados"], ["seguranca", "Segurança do painel"]] as const).map(([v, n]) => (
            <button key={v} className={aba === v ? "ativo" : ""} onClick={() => setAba(v)}>{n}</button>
          ))}
        </div>
        {(aba === "acessos" || aba === "falhas") && <input className="adm-busca" type="search" placeholder="E-mail ou IP" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 260 }} />}
        <button className="adm-secundario" onClick={carregar}>Atualizar</button>
      </div>
      {aba === "seguranca" ? <Seguranca estado={estado2fa} aoMudar={aoMudar2fa} />
        : aba === "sessoes" ? (!sessoes ? <Carregando /> : <TabelaSessoes lista={sessoes} aoMudar={carregar} comEmail aoAbrir={abrirUsuario} />)
        : !acessos ? <Carregando /> : (
          <>
            {aba === "falhas" && acessos.failuresByIP.length > 0 && (
              <div className="adm-erros-plataformas" title="IPs com mais tentativas recusadas">
                {acessos.failuresByIP.slice(0, 8).map((x) => <span key={x.name} className={`adm-selo ${x.value >= 10 ? "vermelho" : "cinza"}`}><span className="adm-mono">{x.name}</span>: <b>{x.value}</b></span>)}
              </div>
            )}
            {acessos.logins.length === 0 ? <Vazio texto="Nada registrado." /> : <TabelaAcessos lista={acessos.logins} aoAbrir={abrirUsuario} />}
          </>
        )}
    </>
  );
}

/** Verificação em duas etapas do painel: ligar, aparelhos lembrados, códigos novos e desligar. */
function Seguranca({ estado, aoMudar }: { estado: Estado2fa; aoMudar: (e: Estado2fa) => void }) {
  const [qr, setQr] = useState<{ secret: string; uri: string } | null>(null);
  const [codigo, setCodigo] = useState("");
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (codigos) {
    return (
      <div className="adm-bloco"><CodigosDeRecuperacao codigos={codigos} aoTerminar={() => setCodigos(null)} botao="Já guardei" /></div>
    );
  }

  const ligar = async () => {
    setOcupado(true);
    const r = await tentar(() => adminApi.ativar2fa(codigo.trim(), estado.rememberDays > 0), "Verificação em duas etapas ligada");
    setOcupado(false);
    setCodigo("");
    if (r) {
      aoMudar(r);
      setQr(null);
      if (r.recoveryCodes?.length) setCodigos(r.recoveryCodes);
    }
  };
  const desligar = async () => {
    const c = await pedir("Desligar a verificação em duas etapas?", { rotulo: "Código do app (ou de recuperação)", valor: "" }, {
      texto: "O painel volta a pedir só a senha. Os aparelhos lembrados são esquecidos.", ok: "Desligar", perigo: true,
    });
    if (!c) return;
    const r = await tentar(() => adminApi.desligar2fa(c.trim()), "Verificação em duas etapas desligada");
    if (r) aoMudar(r);
  };
  const novosCodigos = async () => {
    if (!(await confirmar("Gerar códigos de recuperação novos?", "Os códigos antigos param de valer na hora.", { ok: "Gerar" }))) return;
    const r = await tentar(() => adminApi.novosCodigos2fa(), "Códigos novos gerados");
    if (r) {
      setCodigos(r.recoveryCodes);
      void adminApi.estado2fa().then(aoMudar).catch(() => undefined);
    }
  };
  const esquecer = async (id?: number, atual?: boolean) => {
    const texto = atual ? "É este aparelho: na próxima vez, o painel pede o código de novo." : "Na próxima vez, o painel pede o código de novo nele.";
    if (!(await confirmar(id ? "Esquecer este aparelho?" : "Esquecer todos os aparelhos?", id ? texto : "Todos (este também) voltam a pedir o código.", { ok: "Esquecer", perigo: !id }))) return;
    const r = await tentar(() => (id ? adminApi.esquecerAparelho2fa(id) : adminApi.esquecerAparelhos2fa()), "Aparelho esquecido");
    if (r) aoMudar(r);
  };

  if (!estado.active) {
    return (
      <section className="adm-bloco adm-seguranca">
        <CabecaBloco titulo="Verificação em duas etapas" sub="Desligada: o painel abre só com a senha do super admin." />
        <p className="adm-fraco">Ligada, o painel pede também os 6 números de um app autenticador (Google Authenticator, Microsoft Authenticator, Authy ou 1Password). Recomendado: quem descobrir a senha não abre o painel sem o seu celular.{estado.required ? "" : " Para tornar obrigatória, use VISION_ADMIN_2FA_REQUIRED=true na stack."}</p>
        {!qr ? (
          <div className="adm-acoes esquerda"><button className="adm-primario" onClick={() => void tentar(adminApi.iniciar2fa).then((r) => r && setQr(r))}>Ligar a verificação</button></div>
        ) : (
          <form className="adm-form" onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
            <QrDoAutenticador uri={qr.uri} segredo={qr.secret} />
            <Campo rotulo="Os 6 números do app"><input className="adm-2fa-campo" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={8} value={codigo} onChange={(e) => setCodigo(e.target.value)} /></Campo>
            <div className="adm-acoes esquerda">
              <button type="button" className="adm-secundario" onClick={() => setQr(null)}>Voltar</button>
              <button className="adm-primario" disabled={ocupado || codigo.trim().length < 6}>{ocupado ? "Conferindo…" : "Ativar"}</button>
            </div>
          </form>
        )}
      </section>
    );
  }
  return (
    <div className="adm-duas">
      <section className="adm-bloco adm-seguranca">
        <CabecaBloco titulo="Verificação em duas etapas" sub="Ligada: o painel pede o código do app autenticador." />
        <p className="adm-fraco">{estado.recoveryLeft} código{estado.recoveryLeft === 1 ? "" : "s"} de recuperação sobrando. {estado.rememberDays ? `Aparelhos marcados ficam lembrados por ${estado.rememberDays} dias sem uso.` : `O código vale por ${estado.passHours} horas em cada aparelho.`}</p>
        <div className="adm-acoes esquerda">
          <button className="adm-secundario" onClick={() => void novosCodigos()}>Gerar códigos novos</button>
          {!estado.required && <button className="adm-perigo" onClick={() => void desligar()}>Desligar</button>}
        </div>
      </section>
      <section className="adm-bloco">
        <CabecaBloco titulo="Aparelhos lembrados" sub="Neles o painel não pede o código.">
          {estado.devices.length > 1 && <button className="adm-link" onClick={() => void esquecer()}>Esquecer todos</button>}
        </CabecaBloco>
        {estado.devices.length === 0 ? <Vazio texto="Nenhum aparelho lembrado. Marque “Não pedir o código de novo neste aparelho” ao digitar o código." /> : (
          <Rolagem>
            <table className="adm-tabela">
              <thead><tr><th>Aparelho</th><th>Último uso</th><th>Lembrado em</th><th>IP</th><th /></tr></thead>
              <tbody>
                {estado.devices.map((a) => (
                  <tr key={a.id}>
                    <td data-rotulo="Aparelho">{a.name} {a.current && <span className="adm-selo verde">Este aparelho</span>}</td>
                    <td data-rotulo="Último uso">{haQuanto(a.lastUsedAt)}</td>
                    <td data-rotulo="Lembrado em">{dataHora(a.createdAt)}</td>
                    <td data-rotulo="IP" className="adm-mono">{a.ip || "—"}</td>
                    <td className="adm-acoes-celula"><div className="adm-botoes"><button className="perigo" onClick={() => void esquecer(a.id, a.current)}>Esquecer</button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Rolagem>
        )}
      </section>
    </div>
  );
}

/* ───────────── erros ───────────── */

const NOME_TIPO_ERRO: Record<string, string> = { servidor: "Servidor", app: "App", reproducao: "Reprodução" };

export function Erros({ abrirUsuario }: { abrirUsuario: (id: string) => void }) {
  const [tipo, setTipo] = useState("");
  const [r, setR] = useState<{ errors: ErroApp[]; last24h: Record<string, number> | null } | null>(null);
  const [aberto, setAberto] = useState<number | null>(null);
  const carregar = useCallback(() => {
    void tentar(() => adminApi.erros(tipo)).then((x) => x && setR(x));
  }, [tipo]);
  useEffect(carregar, [carregar]);
  const limpar = async () => {
    if (!(await confirmar("Apagar todos os erros?", "A lista começa do zero. Os erros novos continuam chegando.", { ok: "Apagar", perigo: true }))) return;
    await tentar(() => adminApi.limparErros(), "Erros apagados");
    carregar();
  };
  const plataformas = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of r?.errors ?? []) m.set(e.platform || "Outro", (m.get(e.platform || "Outro") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [r]);
  return (
    <>
      <div className="adm-barra">
        <div className="adm-filtros">
          {([["", "Todos"], ["reproducao", "Reprodução"], ["app", "App"], ["servidor", "Servidor"]] as const).map(([v, n]) => (
            <button key={v} className={tipo === v ? "ativo" : ""} onClick={() => setTipo(v)}>{n}</button>
          ))}
        </div>
        <div className="adm-botoes">
          <button className="adm-secundario" onClick={carregar}>Atualizar</button>
          {!!r?.errors.length && <button className="adm-secundario" onClick={() => void limpar()}>Apagar todos</button>}
        </div>
      </div>
      {r && (
        <div className="adm-erros-plataformas">
          <span className={`adm-selo ${somar(r.last24h) ? "vermelho" : "verde"}`}>Últimas 24 h: <b>{somar(r.last24h)}</b></span>
          {plataformas.map(([p, n]) => <span key={p} className="adm-selo cinza">{p}: <b>{n}</b></span>)}
        </div>
      )}
      {!r ? <Carregando /> : r.errors.length === 0 ? <Vazio texto="Nenhum erro. O app e o player mandam os erros sozinhos." /> : (
        <Rolagem>
          <table className="adm-tabela">
            <thead><tr><th>Quando</th><th>Erro</th><th>Onde</th><th>Quem</th><th /></tr></thead>
            <tbody>
              {r.errors.map((e) => (
                <tr key={e.id} onClick={() => setAberto(aberto === e.id ? null : e.id)} style={{ cursor: "pointer" }}>
                  <td data-rotulo="Quando">{dataHora(e.createdAt)}</td>
                  <td data-rotulo="Erro">
                    <span className={`adm-selo ${e.kind === "servidor" ? "vermelho" : e.kind === "reproducao" ? "amarelo" : "cinza"}`}>{NOME_TIPO_ERRO[e.kind] ?? e.kind}</span>{" "}
                    {e.message}
                    {aberto === e.id && (
                      <pre className="adm-erro-detalhe">{[e.detail, e.path && `Tela: ${e.path}`, e.userAgent && `Aparelho: ${e.userAgent}`, e.ip && `IP: ${e.ip}`].filter(Boolean).join("\n")}</pre>
                    )}
                  </td>
                  <td data-rotulo="Onde">{e.platform || aparelho(e.userAgent ?? "")}</td>
                  <td data-rotulo="Quem">{e.userId ? <button className="adm-link" onClick={(x) => { x.stopPropagation(); abrirUsuario(e.userId!); }}>{e.email || "ver conta"}</button> : "—"}</td>
                  <td className="adm-acoes-celula"><div className="adm-botoes"><button onClick={(x) => { x.stopPropagation(); void tentar(() => adminApi.apagarErro(e.id)).then(carregar); }}>Apagar</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
    </>
  );
}

/* ───────────── Telegram ───────────── */

const rotuloTg = (x: ArquivoTelegram) => x.title;
const FASE: Record<string, string> = { preparando: "Preparando o vídeo…", convertendo: "Convertendo…", enviando: "Enviando…", miniatura: "Gerando a capa…" };

/** Um cartão por situação (no canal, na fila, enviando, com erro) com o nome dos títulos de cada uma. */
function QuadroTelegram({ d }: { d: PainelTelegram }) {
  const fila = d.inProgress.filter((x) => x.status === "pendente");
  const enviando = d.inProgress.filter((x) => x.status !== "pendente");
  const ir = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const cartoes: { chave: string; cor: string; nome: string; total: number; legenda: string; itens: ArquivoTelegram[]; vazio: string; alvo: string; extra?: (x: ArquivoTelegram) => string }[] = [
    { chave: "canal", cor: "verde", nome: "No canal", total: d.done, alvo: "tg-canal",
      legenda: d.bytesStored ? `${tamanho(d.bytesStored)} guardados` : "Tocam direto do Telegram",
      itens: d.archived, vazio: "Nada no canal ainda.", extra: (x) => tamanho(x.sizeBytes) + (x.parts?.length ? ` · ${x.parts.length} partes` : "") },
    { chave: "fila", cor: "amarelo", nome: "Na fila", total: d.pending, alvo: "tg-andamento",
      legenda: !d.settings.enabled ? "Parado: Telegram desligado" : "Um por vez, na ordem",
      itens: fila, vazio: "Ninguém na fila.", extra: (x) => (x.position ? `${x.position}º` : "") },
    { chave: "enviando", cor: "azul", nome: "Enviando agora", total: d.sending, alvo: "tg-andamento",
      legenda: d.watching && d.settings.watchLimitMbps && (!d.settings.limitMbps || d.settings.watchLimitMbps < d.settings.limitMbps)
        ? `Até ${d.settings.watchLimitMbps} Mbps (alguém assistindo)`
        : d.settings.limitMbps ? `Até ${d.settings.limitMbps} Mbps` : "Sem limite de velocidade",
      itens: enviando, vazio: "Nada sendo enviado.",
      extra: (x) => (x.sizeBytes > 0 && x.sentBytes > 0 ? `${Math.min(100, Math.round((x.sentBytes / x.sizeBytes) * 100))}%` : "preparando") },
    { chave: "erro", cor: "vermelho", nome: "Com erro", total: d.failed, alvo: "tg-falhas",
      legenda: d.failed ? "Não foram para o canal" : "Tudo certo", itens: d.failedList, vazio: "Nenhum erro." },
  ];
  return (
    <div className="adm-tg-quadro">
      {cartoes.map((c) => (
        <button key={c.chave} type="button" className={`adm-tg-cartao ${c.cor}`} onClick={() => c.total > 0 && ir(c.alvo)} title={c.total > 0 ? "Ver a lista completa" : undefined}>
          <span className="adm-tg-topo"><i />{c.nome}</span>
          <strong>{c.total}</strong>
          <small>{c.legenda}</small>
          {c.itens.length === 0 ? <em className="adm-tg-vazio">{c.vazio}</em> : (
            <ul>
              {c.itens.slice(0, 6).map((x) => <li key={x.id}><span>{rotuloTg(x)}</span>{c.extra && <b>{c.extra(x)}</b>}</li>)}
              {c.total > 6 && <li className="adm-tg-mais">e mais {c.total - 6}</li>}
            </ul>
          )}
        </button>
      ))}
    </div>
  );
}

const NOME_BOT: Record<string, [string, string]> = {
  ok: ["verde", "Bot respondendo"], erro: ["vermelho", "Bot com erro"], conflito: ["amarelo", "Bot em uso por outro sistema"], desligado: ["cinza", "Bot desligado"],
};

/** Bot, canal e api_id/api_hash: preenchidos aqui no painel (ficam no banco), sem mexer na stack. */
function ConexaoDoTelegram({ d, aoSalvar }: { d: PainelTelegram; aoSalvar: (d: PainelTelegram) => void }) {
  const c = d.credentials;
  const [aberto, setAberto] = useState(!d.configured);
  const [token, setToken] = useState("");
  const [canal, setCanal] = useState(c.channelId ?? "");
  const [apiId, setApiId] = useState(c.apiId ? String(c.apiId) : "");
  const [hash, setHash] = useState("");
  const [ver, setVer] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!d.configured) setAberto(true);
  }, [d.configured]);
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    try {
      const r = await adminApi.conectarTelegram({
        botToken: token.trim() || undefined,
        channelId: canal.trim() || undefined,
        apiId: Number(apiId) || undefined,
        apiHash: hash.trim() || undefined,
      });
      aoSalvar(r);
      setToken("");
      setHash("");
      setAberto(false);
      avisar(r.credentials.channelTitle ? `Conectado ao canal “${r.credentials.channelTitle}”` : "Telegram conectado");
    } catch (x) {
      if (x instanceof ApiError && x.status === 403 && (x.code === "2fa" || x.code === "2fa_setup")) window.dispatchEvent(new Event(EVENTO_2FA));
      const m = errorMessage(x).replace(/ \([a-z0-9_]+\)$/, "");
      setErro(m.charAt(0).toUpperCase() + m.slice(1));
    } finally {
      setOcupado(false);
    }
  };
  const desconectar = async () => {
    if (!(await confirmar("Desconectar o Telegram?", "O envio para o canal para e os vídeos de lá deixam de tocar no app até conectar de novo. Nada é apagado do canal.", { ok: "Desconectar", perigo: true }))) return;
    const r = await tentar(() => adminApi.conectarTelegram({ clear: true }), "Telegram desconectado");
    if (r) {
      aoSalvar(r);
      setCanal("");
      setApiId("");
    }
  };
  const origem = c.source === "stack" ? "vindo da stack (salve aqui para passar a valer pelo painel)" : c.source === "painel" && c.savedAt ? `salvo no painel em ${dataHora(c.savedAt)}` : "";
  return (
    <section className="adm-bloco" style={{ marginBottom: 16 }}>
      <CabecaBloco titulo="Conexão com o Telegram" sub={d.configured
        ? <>{c.botName ?? c.botTokenHint} no canal {c.channelTitle ? <strong>“{c.channelTitle}”</strong> : c.channelId}{origem && <> · {origem}</>}</>
        : "Preencha o bot, o canal e o api_id/api_hash. Tudo fica guardado no servidor: nada vai na stack."}>
        {d.configured && !aberto && <button type="button" className="adm-secundario" onClick={() => setAberto(true)}>Alterar</button>}
      </CabecaBloco>
      {aberto && (
        <form className="adm-form adm-tg-form" onSubmit={salvar} style={{ marginTop: 14 }}>
          <div className="adm-tg-campos">
            <Campo rotulo="Token do bot (@BotFather)">
              <input type={ver ? "text" : "password"} autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)}
                placeholder={c.botTokenHint ? `Guardado: ${c.botTokenHint} (deixe vazio para manter)` : "123456789:AAH..."} />
            </Campo>
            <Campo rotulo="ID do canal">
              <input inputMode="numeric" autoComplete="off" value={canal} onChange={(e) => setCanal(e.target.value)} placeholder="-1001234567890" />
            </Campo>
            <Campo rotulo="api_id (my.telegram.org)">
              <input inputMode="numeric" autoComplete="off" value={apiId} onChange={(e) => setApiId(e.target.value.replace(/\D/g, ""))} placeholder="1234567" />
            </Campo>
            <Campo rotulo="api_hash (my.telegram.org)">
              <input type={ver ? "text" : "password"} autoComplete="off" spellCheck={false} value={hash} onChange={(e) => setHash(e.target.value)}
                placeholder={c.apiHashSet ? "Guardado (deixe vazio para manter)" : "32 letras e números"} />
            </Campo>
          </div>
          <label className="adm-check"><input type="checkbox" checked={ver} onChange={(e) => setVer(e.target.checked)} /> Mostrar o que estou digitando</label>
          {erro && <p className="adm-tg-erro" role="alert">{erro}</p>}
          <div className="adm-acoes">
            {d.configured && <button type="button" className="adm-secundario" disabled={ocupado} onClick={() => { setAberto(false); setErro(""); }}>Cancelar</button>}
            {c.source && <button type="button" className="adm-perigo" disabled={ocupado} onClick={() => void desconectar()}>Desconectar</button>}
            <button type="submit" className="adm-primario" disabled={ocupado}>{ocupado ? "Conferindo com o Telegram…" : "Salvar e conectar"}</button>
          </div>
          <details className="adm-tg-ajuda">
            <summary>Onde pego cada um?</summary>
            <ol>
              <li><strong>Token do bot:</strong> no Telegram, fale com o @BotFather, mande /newbot e copie o token. Use um bot só do Vision: dois sistemas no mesmo bot brigam pelas mensagens.</li>
              <li><strong>Canal:</strong> crie um canal privado, entre em Administradores e adicione o bot com permissão de publicar e apagar mensagens.</li>
              <li><strong>ID do canal:</strong> encaminhe uma mensagem do canal para o @userinfobot; o número começa com -100.</li>
              <li><strong>api_id e api_hash:</strong> entre em my.telegram.org com o seu número, abra “API development tools” e crie um app (qualquer nome). Eles deixam enviar vídeos grandes (até 2 GB por mensagem; os maiores vão em partes).</li>
            </ol>
            <p className="adm-fraco">Ao salvar, o Vision confere com o Telegram se o bot existe, se enxerga o canal e se é administrador. Se algo faltar, ele explica aqui o que ajustar.</p>
          </details>
        </form>
      )}
    </section>
  );
}

export function TelegramAdmin() {
  const [d, setD] = useState<PainelTelegram | null>(null);
  const [busca, setBusca] = useState("");
  const [salvando, setSalvando] = useState(false);
  const carregar = useCallback(() => {
    void tentar(adminApi.telegram).then((x) => x && setD(x));
  }, []);
  // Enquanto algo está sendo enviado, atualiza a cada 3 s para o progresso andar; parado, a cada 15 s.
  const enviando = (d?.inProgress.length ?? 0) > 0;
  useEffect(() => {
    carregar();
    const t = window.setInterval(carregar, enviando ? 3000 : 15000);
    return () => window.clearInterval(t);
  }, [carregar, enviando]);
  const ajustar = async (mudanca: Partial<PainelTelegram["settings"]>, aviso: string) => {
    setSalvando(true);
    try {
      const r = await tentar(() => adminApi.ajustarTelegram(mudanca), aviso);
      if (r) setD(r);
    } finally {
      setSalvando(false);
    }
  };
  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (d?.archived ?? []).filter((x) => !termo || x.title.toLowerCase().includes(termo) || x.category.toLowerCase().includes(termo));
  }, [d, busca]);
  const apagar = async (x: ArquivoTelegram) => {
    if (!(await confirmar(`Tirar “${x.title}” do canal?`, "A mensagem sai do canal e o título volta a tocar só pelas fontes de sempre.", { ok: "Tirar do canal", perigo: true }))) return;
    if ((await tentar(() => adminApi.apagarTelegram(x.id).then(() => true), "Tirado do canal")) === true) carregar();
  };
  const s = d?.settings;
  const bot = d?.bot ? NOME_BOT[d.bot] : null;
  return (
    <>
      <div className="adm-barra">
        <p className="adm-fraco">Os títulos vão para um canal privado do Telegram e, de lá, tocam no app por trechos, sem gastar o disco do servidor. Só conteúdo seu ou com licença.</p>
        <div className="adm-botoes">
          {d?.configured && <button className="adm-secundario" onClick={() => void tentar(adminApi.testarTelegram, "O canal respondeu")}>Testar o canal</button>}
          <button className="adm-secundario" onClick={carregar}>Atualizar</button>
        </div>
      </div>
      {!d || !s ? <Carregando /> : (
        <>
          <ConexaoDoTelegram d={d} aoSalvar={setD} />
          <section className="adm-bloco" style={{ marginBottom: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div>
              <h3 style={{ margin: 0 }}>Telegram {!d.configured ? "parado (falta configurar)" : s.enabled ? "ligado" : "desligado"} {d.configured && bot && <span className={`adm-selo ${bot[0]}`}>{bot[1]}</span>}</h3>
              <p className="adm-fraco" style={{ margin: "4px 0 0" }}>{!d.configured
                ? "Assim que a conexão acima for salva, ele começa sozinho com estes ajustes."
                : s.enabled
                ? "Os títulos na fila vão para o canal, e os que já estão lá tocam de lá."
                : "Nada vai para o canal e nada toca de lá: o app usa só as fontes de sempre. O bot também para."}</p>
            </div>
            <button className={s.enabled ? "adm-secundario" : "adm-primario"} disabled={salvando} onClick={() => void ajustar({ enabled: !s.enabled }, s.enabled ? "Telegram desligado" : "Telegram ligado")}>
              {s.enabled ? "Desligar Telegram" : "Ligar Telegram"}
            </button>
          </section>
          <section className="adm-bloco adm-form" style={{ marginBottom: 16 }}>
            <h3>Como enviar</h3>
            <label className="adm-check">
              <input type="checkbox" checked={s.auto} disabled={salvando} onChange={(e) => void ajustar({ auto: e.target.checked }, e.target.checked ? "Arquivamento automático ligado" : "Arquivamento automático desligado")} />
              Guardar sozinho no canal o que as pessoas assistem por 20 s (filmes, séries e animes), mesmo se pararem depois
            </label>
            <label className="adm-check">
              <input type="checkbox" checked={s.bot} disabled={salvando} onChange={(e) => void ajustar({ bot: e.target.checked }, e.target.checked ? "Menu do bot ligado" : "Menu do bot desligado")} />
              Menu do bot (/catalogo mostra o que está no canal)
            </label>
            <label className="adm-fraco" style={{ display: "flex", alignItems: "center", gap: 8 }}>Velocidade máxima
              <select value={s.limitMbps} disabled={salvando} onChange={(e) => void ajustar({ limitMbps: Number(e.target.value) }, "Velocidade de envio atualizada")}>
                {[0, 100, 50, 20, 10, 5].map((v) => <option key={v} value={v}>{v === 0 ? "Sem limite" : `${v} Mbps`}</option>)}
              </select>
            </label>
            <label className="adm-fraco" style={{ display: "flex", alignItems: "center", gap: 8 }} title="Enquanto alguém assiste, o envio continua, só que mais devagar, para não tirar a internet de quem está vendo.">Velocidade enquanto alguém assiste
              <select value={s.watchLimitMbps} disabled={salvando} onChange={(e) => void ajustar({ watchLimitMbps: Number(e.target.value) }, "Velocidade com gente assistindo atualizada")}>
                {[0, 50, 20, 10, 5].map((v) => <option key={v} value={v}>{v === 0 ? "Sem limite" : `${v} Mbps`}</option>)}
              </select>
            </label>
            <label className="adm-check" title="H.264 e HEVC (quase todos os filmes) são só copiados, o que é leve. Outros formatos precisam ser convertidos, o que ocupa a CPU do servidor por horas.">
              <input type="checkbox" checked={!!s.convert} disabled={salvando} onChange={(e) => void ajustar({ convert: e.target.checked }, e.target.checked ? "Vai converter outros formatos" : "Não converte mais outros formatos")} />
              Converter outros formatos de vídeo (MPEG-4, VC-1, AV1…) para H.264. Pesa muito no servidor; desligado, essas fontes não vão para o canal
            </label>
            <p className="adm-fraco">Um vídeo por vez: o próximo só começa quando o atual termina. Vídeo maior que 2 GB vai em partes cortadas por tempo, sem perder qualidade: cada parte é um vídeo que toca sozinho no Telegram (“parte 1 de 2”), e no app o filme toca inteiro. O preparo roda com a menor prioridade do servidor, para não atrapalhar quem assiste.</p>
            <p className="adm-fraco">Para mandar um título à mão, abra a ficha dele no app (como super admin) e toque em “Guardar no Telegram” na fonte que preferir.</p>
          </section>
          <QuadroTelegram d={d} />

          <section id="tg-andamento" className="adm-bloco" style={{ marginTop: 16 }}>
            <h3>Enviando agora</h3>
            {d.inProgress.length === 0 ? <Vazio texto={s.enabled ? "Nenhum envio em andamento." : "Telegram desligado."} /> : (
              <div className="adm-lista">
                {d.inProgress.map((x) => {
                  const pct = x.sizeBytes > 0 ? Math.min(100, Math.round((x.sentBytes / x.sizeBytes) * 100)) : 0;
                  const naFila = x.status === "pendente";
                  return (
                    <div key={x.id} className="adm-lista-item" style={{ display: "block", padding: "10px 0" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <strong>{rotuloTg(x)}</strong>
                        <small className="adm-fraco">{naFila ? (!s.enabled ? "Parado" : x.position ? `Na fila · ${x.position}º` : "Na fila")
                          : x.sentBytes > 0 ? `${tamanho(x.sentBytes)} de ${tamanho(x.sizeBytes)} · ${pct}%` : FASE[x.phase ?? ""] ?? "Preparando…"}</small>
                      </div>
                      <div className="adm-medidor" style={{ marginTop: 8 }}><i style={{ width: `${naFila ? 0 : pct}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {d.failedList.length > 0 && (
            <section id="tg-falhas" className="adm-bloco" style={{ marginTop: 16 }}>
              <h3>Falharam</h3>
              <Rolagem>
                <table className="adm-tabela">
                  <thead><tr><th>Título</th><th>Motivo</th><th>Quando</th><th /></tr></thead>
                  <tbody>
                    {d.failedList.map((x) => (
                      <tr key={x.id}>
                        <td data-rotulo="Título"><strong>{rotuloTg(x)}</strong></td>
                        <td data-rotulo="Motivo"><small className="adm-erro">{x.error || "Erro desconhecido"}</small></td>
                        <td data-rotulo="Quando">{dataHora(x.updatedAt)}</td>
                        <td className="adm-acoes-celula"><div className="adm-botoes">
                          <button onClick={() => void tentar(() => adminApi.repetirTelegram(x.id), "Recolocado na fila").then(carregar)}>Tentar de novo</button>
                          <button className="perigo" onClick={() => void apagar(x)}>Tirar</button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Rolagem>
            </section>
          )}

          <section id="tg-canal" className="adm-bloco" style={{ marginTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <h3>No canal</h3>
              {d.archived.length > 0 && <input className="adm-busca" type="search" placeholder="Buscar título ou categoria" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ maxWidth: 280 }} />}
            </div>
            {d.archived.length === 0 ? <Vazio texto="Nada no canal ainda." /> : filtrados.length === 0 ? <Vazio texto="Nenhum título com esse nome." /> : (
              <Rolagem>
                <table className="adm-tabela">
                  <thead><tr><th>Título</th><th>Categoria</th><th>Qualidade</th><th>Tamanho</th><th>Enviado</th><th /></tr></thead>
                  <tbody>
                    {filtrados.map((x) => (
                      <tr key={x.id}>
                        <td data-rotulo="Título">
                          <div className="adm-pessoa">
                            {x.poster && <img className="adm-capa-mini" src={mediaUrl(x.poster)} alt="" loading="lazy" />}
                            <div><strong>{rotuloTg(x)}</strong><small className="adm-fraco">{nomeTipo(x.type)}{x.duration ? ` · ${duracao(x.duration)}` : ""}</small></div>
                          </div>
                        </td>
                        <td data-rotulo="Categoria">{x.category || "—"}</td>
                        <td data-rotulo="Qualidade">{x.height ? `${x.height}p` : "—"}</td>
                        <td data-rotulo="Tamanho">{tamanho(x.sizeBytes)}</td>
                        <td data-rotulo="Enviado">{dataHora(x.updatedAt)}</td>
                        <td className="adm-acoes-celula"><div className="adm-botoes">
                          <button title="Envia de novo (por exemplo, um vídeo que chegou ruim). O antigo sai do canal quando o novo ficar pronto."
                            onClick={() => void tentar(() => adminApi.repetirTelegram(x.id), "Na fila para enviar de novo").then(carregar)}>Enviar de novo</button>
                          <button className="perigo" onClick={() => void apagar(x)}>Tirar</button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Rolagem>
            )}
          </section>
        </>
      )}
    </>
  );
}

/* ───────────── atualização ───────────── */

export type FaseAtualizacao = "enviando" | "reiniciando" | "pronto" | "erro" | "demorou";
export interface Atualizando { fase: FaseAtualizacao; inicio: number; antes: string; mensagem?: string }

const TEXTO_FASE: Record<FaseAtualizacao, string> = {
  enviando: "Atualizando… pedindo a versão nova",
  reiniciando: "Atualizando… baixando e reiniciando o servidor",
  pronto: "Atualizado! Recarregando o painel…",
  erro: "A atualização falhou",
  demorou: "O servidor ainda não voltou com a versão nova",
};
const DURACAO_ESPERADA = 90_000;

export function BarraAtualizacao({ atualizando, info, compacta }: { atualizando: Atualizando | null; info?: Atualizacao | null; compacta?: boolean }) {
  const [agora, setAgora] = useState(() => Date.now());
  const ativa = !!atualizando && !["erro", "demorou"].includes(atualizando.fase);
  useEffect(() => {
    if (!ativa) return;
    const t = window.setInterval(() => setAgora(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [ativa]);
  let tipo: "parada" | "ativa" | "ok" | "erro" = "parada";
  let texto: string;
  let pct = 0;
  if (atualizando) {
    texto = TEXTO_FASE[atualizando.fase];
    if (atualizando.fase === "erro" || atualizando.fase === "demorou") {
      tipo = "erro";
      pct = 100;
      if (atualizando.mensagem) texto += `: ${atualizando.mensagem}`;
    } else if (atualizando.fase === "pronto") {
      tipo = "ok";
      pct = 100;
    } else {
      tipo = "ativa";
      const t = Math.max(0, agora - atualizando.inicio) / DURACAO_ESPERADA;
      pct = Math.min(95, Math.round(95 * (1 - Math.exp(-2.2 * t))));
    }
  } else if (info?.available) {
    texto = "Não está atualizando · tem versão nova esperando";
  } else if (info && !info.error) {
    tipo = "ok";
    pct = 100;
    texto = "Não está atualizando · em dia";
  } else {
    texto = "Não está atualizando";
  }
  return (
    <div className={`adm-barra-atualizacao ${tipo}${compacta ? " compacta" : ""}`} role="status" aria-live="polite">
      <div className="adm-barra-atualizacao-linha"><i aria-hidden="true" /><span>{texto}</span>{tipo === "ativa" && <b>{pct}%</b>}</div>
      <div className="adm-barra-atualizacao-trilho"><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** O serviço vision-updater, igual ao de deploy/swarm/vision.yml (copiar e colar na stack). */
const SERVICO_ATUALIZADOR = "  updater:\n    image: docker:cli\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n      - vision_data:/data\n    command:\n      - sh\n      - -c\n      - |\n        D=/data/updater\n        mkdir -p $$D && chmod 777 $$D\n        estado() { echo \"$$1 $$(date +%s) $$2\" > $$D/state.tmp && mv $$D/state.tmp $$D/state && chmod 666 $$D/state; }\n        servicos() { docker service ls --format '{{.Name}} {{.Image}}' | awk -v p=\"$$1\" '$$2 ~ p {print $$1}'; }\n        echo \"$$(date) vision-updater pronto\"\n        while true; do\n          date +%s > $$D/alive\n          if [ -f $$D/request ]; then\n            rm -f $$D/request\n            lista=\"$$(servicos 'dhqdev/vision-web') $$(servicos 'dhqdev/vision-api')\"\n            if [ -z \"$$(echo $$lista)\" ]; then\n              estado erro \"não achei os serviços do Vision no Docker\"\n            else\n              falhou=\"\"\n              for s in $$lista; do\n                img=$$(docker service inspect -f '{{.Spec.TaskTemplate.ContainerSpec.Image}}' \"$$s\")\n                img=$${img%%@*}\n                echo \"$$(date) atualizando $$s para $$img\"\n                estado atualizando \"baixando $$img\"\n                docker pull \"$$img\" >/dev/null 2>&1 || true\n                docker service update --quiet --with-registry-auth --image \"$$img\" --force \"$$s\" >/dev/null || falhou=\"$$falhou $$s\"\n              done\n              if [ -n \"$$falhou\" ]; then\n                estado erro \"o Docker não conseguiu atualizar:$$falhou (veja os logs do vision-updater)\"\n              else\n                estado ok \"web e API atualizados\"\n                docker image prune -f >/dev/null 2>&1 || true\n              fi\n            fi\n          fi\n          sleep 5\n        done\n    deploy:\n      mode: replicated\n      replicas: 1\n      placement:\n        constraints:\n          - node.role == manager # precisa do Docker do manager e do volume vision_data\n      restart_policy:\n        condition: any\n        delay: 10s\n      resources:\n        limits:\n          memory: 64M";

export function ModalAtualizacao({ info, atualizando, aoAtualizar, aoFechar, aoVerificar, aoMudar }: {
  info: Atualizacao; atualizando: Atualizando | null; aoAtualizar: () => void; aoFechar: () => void; aoVerificar: () => Promise<void>; aoMudar: (a: Atualizacao) => void;
}) {
  const [conferindo, setConferindo] = useState(false);
  const [mudando, setMudando] = useState(false);
  const rodando = !!atualizando && !["erro", "demorou"].includes(atualizando.fase);
  const ultimo = info.updater?.last;
  const sozinho = async (v: boolean) => {
    setMudando(true);
    const r = await tentar(() => adminApi.atualizarSozinho(v), v ? "Atualiza sozinho quando sair versão nova" : "Atualização só pelo botão");
    if (r) aoMudar(r);
    setMudando(false);
  };
  return (
    <Modal titulo="Atualização do Vision" aoFechar={aoFechar}>
      <div className="adm-atualizacao">
        <BarraAtualizacao atualizando={atualizando} info={info} />
        {info.available && !atualizando && <p>A versão {info.latest?.version} foi publicada nos pacotes do GitHub{info.latest?.publishedAt ? ` em ${dataHora(info.latest.publishedAt)}` : ""}.</p>}
        {info.dev && <p className="adm-fraco">Este servidor roda uma versão de desenvolvimento ({info.current.version}): não há o que comparar.</p>}
        {info.error && <p className="adm-erro-texto">{info.error}</p>}
        <div className="adm-versoes">
          <div><span>Rodando agora</span><strong>v{info.current.version}{info.current.commit && info.current.commit !== "none" ? ` · ${info.current.commit.slice(0, 7)}` : ""}</strong>
            <small className="adm-fraco">{info.current.buildDate && info.current.buildDate !== "unknown" ? `construída em ${dataHora(info.current.buildDate)}` : "data desconhecida"}</small></div>
          <div><span>Última nos pacotes</span><strong>{info.latest ? `v${info.latest.version}` : "—"}</strong>
            <small className="adm-fraco">{info.image ?? "ghcr.io"}{info.checkedAt ? ` · conferido ${haQuanto(info.checkedAt)}` : ""}</small></div>
        </div>
        {info.latest?.body && info.available && (
          <details className="adm-novidades"><summary>O que mudou</summary><pre className="adm-erro-detalhe">{info.latest.body}</pre></details>
        )}
        {info.canUpdate && (
          <label className="adm-check">
            <input type="checkbox" checked={!!info.auto} disabled={mudando} onChange={(e) => void sozinho(e.target.checked)} />
            Atualizar sozinho quando sair versão nova (confere a cada 3 min)
          </label>
        )}
        {info.mode === "atualizador" && (
          <p className="adm-fraco">Quem troca a versão é o serviço <code>vision-updater</code> da stack.{ultimo && <> {ultimo.phase === "ok" ? "Última troca" : ultimo.phase === "erro" ? "A última tentativa falhou" : "Trocando agora, desde"} {haQuanto(ultimo.at)}{ultimo.message ? `: ${ultimo.message}` : ""}.</>}</p>
        )}
        {(info.available || atualizando) && (info.canUpdate ? (
          <>
            {atualizando?.fase === "demorou" && <p className="adm-fraco">Confira no Portainer os logs do serviço vision-updater e recarregue a página.</p>}
            {rodando
              ? <p className="adm-fraco">Pode fechar esta janela: a barra continua no topo do painel, e ele recarrega sozinho quando o servidor voltar.</p>
              : <p className="adm-fraco">O servidor baixa a imagem nova do GitHub e reinicia o Vision (cerca de 1 minuto). Quem estiver assistindo pode ter uma pausa curta.</p>}
            <button className="adm-primario" disabled={rodando} onClick={aoAtualizar}>{rodando ? "Atualizando…" : atualizando ? "Tentar de novo" : "Atualizar agora"}</button>
          </>
        ) : (
          <div className="adm-como">
            <strong>Falta 1 passo para atualizar pelo painel (e sozinho)</strong>
            <span>Cole este serviço na stack do Vision no Portainer (dentro de <code>services:</code>, junto do <code>api</code> e do <code>web</code>) e clique em <i>Update the stack</i>. Ele baixa a imagem nova do GitHub e reinicia o Vision quando o painel pedir.</span>
            <pre className="adm-erro-detalhe adm-codigo-stack">{SERVICO_ATUALIZADOR}</pre>
            <button type="button" className="adm-secundario pequeno" onClick={() => void navigator.clipboard?.writeText(SERVICO_ATUALIZADOR).then(() => avisar("Serviço copiado"))}>Copiar o serviço</button>
            <small className="adm-fraco">Até lá, atualize pelo Portainer: <i>Update the stack</i> com <i>Re-pull image</i>.</small>
          </div>
        ))}
        <div className="adm-botoes">
          {info.latest?.url && <a className="adm-link" href={info.latest.url} target="_blank" rel="noreferrer">Ver no GitHub</a>}
          <button className="adm-secundario pequeno" disabled={conferindo || rodando} onClick={async () => { setConferindo(true); await aoVerificar(); setConferindo(false); }}>
            {conferindo ? "Conferindo…" : "Verificar de novo"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

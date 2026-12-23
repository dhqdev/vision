/** Aba Usuários: a lista, criar conta e a ficha completa de cada um (desenho do Ovion). */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { entrarComoConta, mediaUrl } from "../api";
import { avatarUrl } from "../perfis/perfis";
import type { User } from "../types";
import {
  adminApi, data, dataHora, duracao, haQuanto,
  type Acesso, type DetalheUsuario, type Reproducao, type Sessao, type UsuarioPainel,
} from "./api";
import { AssinaturaDoUsuario } from "./Cobranca";
import { COR } from "./cores";
import { GraficoBarras } from "./Graficos";
import {
  aparelho, avisar, CabecaBloco, Campo, Carregando, confirmar, episodio, horasCurto, Icone, Modal, motivo, nomeFonte, nomeTipo, Rolagem, tentar, Vazio,
} from "./pecas";

/* ───────────── ações ───────────── */

/** O super admin entra na conta do usuário (a conta dele volta ao sair). */
export async function entrarNoUsuario(u: Pick<User, "id" | "name" | "email">): Promise<void> {
  if (!(await confirmar(`Entrar como ${u.name || u.email}?`, "O app abre na conta desta pessoa, com os perfis dela. Ao sair de lá, você volta para a sua conta. O acesso fica registrado.", { ok: "Entrar" }))) return;
  const par = await tentar(() => adminApi.entrarComo(u.id));
  if (!par) return;
  entrarComoConta(par);
  location.href = "/#/";
}

async function alternarBloqueio(u: User): Promise<boolean> {
  if (!u.disabled && !(await confirmar(`Suspender ${u.name || u.email}?`, "Os aparelhos saem na hora e a pessoa não consegue entrar até você reativar.", { ok: "Suspender", perigo: true }))) return false;
  return !!(await tentar(() => adminApi.editarUsuario(u.id, { disabled: !u.disabled }), u.disabled ? "Conta reativada" : "Conta suspensa"));
}

async function apagarConta(u: User): Promise<boolean> {
  if (!(await confirmar(`Apagar ${u.name || u.email}?`, `${u.email}: a conta, os perfis, a biblioteca e as conversas somem. Isso não tem volta.`, { ok: "Apagar", perigo: true }))) return false;
  return (await tentar(() => adminApi.apagarUsuario(u.id).then(() => true), "Conta apagada")) === true;
}

function Papel({ u }: { u: Pick<User, "role" | "superAdmin"> }) {
  if (u.superAdmin) return <span className="adm-selo roxo">Super admin</span>;
  if (u.role === "admin") return <span className="adm-selo azul">Admin</span>;
  return null;
}

const nomeDe = (u: Pick<User, "name" | "email">) => u.name || u.email.split("@")[0];
const inicial = (u: Pick<User, "name" | "email">) => nomeDe(u).charAt(0).toUpperCase();

/* ───────────── lista ───────────── */

const FILTROS: [string, string][] = [
  ["", "Todos"], ["watching", "Assistindo agora"], ["new", "Novos (7 dias)"], ["inactive", "Sumidos (30 dias)"], ["blocked", "Suspensos"], ["admins", "Admins"],
];

export function Usuarios({ eu, filtro, aoFiltrar, abrir }: { eu: User; filtro: string; aoFiltrar: (f: string) => void; abrir: (id: string) => void }) {
  const [lista, setLista] = useState<UsuarioPainel[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busca, setBusca] = useState("");
  const [novo, setNovo] = useState(false);

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuarios(busca.trim(), filtro)).then((r) => {
      if (!r) return;
      setLista(r.users);
      setTotal(r.total);
    });
  }, [busca, filtro]);
  useEffect(() => {
    const t = setTimeout(carregar, 250);
    return () => clearTimeout(t);
  }, [carregar]);

  return (
    <>
      <div className="adm-barra">
        <input className="adm-busca" type="search" placeholder="Buscar por nome ou e-mail" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="adm-filtros">
          {FILTROS.map(([v, n]) => (
            <button key={v} className={filtro === v ? "ativo" : ""} onClick={() => aoFiltrar(v)}>{n}</button>
          ))}
        </div>
        <button className="adm-primario" onClick={() => setNovo(true)}>+ Novo usuário</button>
      </div>
      {!lista ? <Carregando /> : lista.length === 0 ? <Vazio texto={total ? "Nenhum usuário com esse filtro." : "Nenhum usuário ainda."} /> : (
        <Rolagem>
          <table className="adm-tabela clicavel">
            <thead><tr><th>Usuário</th><th>Situação</th><th>Último acesso</th><th title="Tempo assistido nos últimos 30 dias">Assistido 30 dias</th><th>Perfis</th><th /></tr></thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.id} onClick={() => abrir(u.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && abrir(u.id)}>
                  <td>
                    <div className="adm-pessoa">
                      <span className="adm-avatar">{inicial(u)}</span>
                      <div>
                        <strong>{nomeDe(u)}</strong> <Papel u={u} />
                        <small className="adm-fraco" title={u.email}>{u.email}</small>
                      </div>
                    </div>
                  </td>
                  <td data-rotulo="Situação">
                    {u.disabled ? <span className="adm-selo vermelho">Suspenso</span> : u.watching ? <span className="adm-selo verde">Assistindo</span> : <span className="adm-selo cinza">Ativo</span>}
                  </td>
                  <td data-rotulo="Último acesso">{u.lastLoginAt ? haQuanto(u.lastLoginAt) : "nunca"}<small className="adm-fraco">{u.sessions} {u.sessions === 1 ? "aparelho" : "aparelhos"}</small></td>
                  <td data-rotulo="Assistido 30 dias">{u.seconds30d ? duracao(u.seconds30d) : "—"}</td>
                  <td data-rotulo="Perfis">{Math.max(1, u.profiles)}</td>
                  <td className="adm-acoes-celula"><div className="adm-botoes adm-botoes-icone">
                    {!u.superAdmin && !u.disabled && (
                      <button className="adm-entrar" title="Entrar como: abrir o app logado nesta conta" aria-label="Entrar como esta pessoa"
                        onClick={(e) => { e.stopPropagation(); void entrarNoUsuario(u); }}>{Icone.entrarComo}<span>Entrar como</span></button>
                    )}
                    {!u.superAdmin && u.id !== eu.id && (
                      <button title={u.disabled ? "Reativar esta conta" : "Suspender esta conta"} aria-label={u.disabled ? "Reativar" : "Suspender"}
                        onClick={(e) => { e.stopPropagation(); void alternarBloqueio(u).then((ok) => ok && carregar()); }}>
                        {u.disabled ? Icone.reativar : Icone.pausar}<span>{u.disabled ? "Reativar" : "Suspender"}</span></button>
                    )}
                    {!u.superAdmin && u.id !== eu.id && (
                      <button className="perigo" title="Apagar esta conta" aria-label="Apagar"
                        onClick={(e) => { e.stopPropagation(); void apagarConta(u).then((ok) => ok && carregar()); }}>{Icone.apagar}<span>Apagar</span></button>
                    )}
                    <span className="adm-seta" aria-hidden="true">{Icone.seta}</span>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Rolagem>
      )}
      {novo && <NovoUsuario aoFechar={() => setNovo(false)} aoCriar={(id) => { setNovo(false); abrir(id); }} />}
    </>
  );
}

function EscolhaPapel({ valor, aoMudar, travado }: { valor: string; aoMudar: (v: string) => void; travado?: boolean }) {
  const opcoes: [string, string, string][] = [
    ["user", "Usuário", "Assiste e usa o app"],
    ["admin", "Admin", "Também responde as mensagens"],
  ];
  return (
    <Campo rotulo="Papel" grupo>
      <div className="adm-papeis">
        {opcoes.map(([v, n, d]) => (
          <button key={v} type="button" disabled={travado} className={`adm-papel ${valor === v ? "ativo" : ""}`} aria-pressed={valor === v} onClick={() => aoMudar(v)}>
            <strong>{n}</strong><small>{d}</small>
          </button>
        ))}
      </div>
    </Campo>
  );
}

function NovoUsuario({ aoFechar, aoCriar }: { aoFechar: () => void; aoCriar: (id: string) => void }) {
  const [f, setF] = useState({ name: "", email: "", password: "", role: "user" });
  const [ocupado, setOcupado] = useState(false);
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setOcupado(true);
    const u = await tentar(() => adminApi.criarUsuario(f), "Conta criada");
    setOcupado(false);
    if (u) aoCriar(u.id);
  };
  return (
    <Modal titulo="Novo usuário" aoFechar={aoFechar}>
      <form className="adm-form" onSubmit={salvar}>
        <div className="adm-linha">
          <Campo rotulo="Nome"><input autoFocus value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Campo>
          <Campo rotulo="E-mail"><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        </div>
        <Campo rotulo="Senha (mínimo 8)"><input required minLength={8} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Campo>
        <EscolhaPapel valor={f.role} aoMudar={(role) => setF({ ...f, role })} />
        <div className="adm-acoes">
          <button type="button" className="adm-secundario" onClick={aoFechar}>Voltar</button>
          <button className="adm-primario" disabled={ocupado}>{ocupado ? "Criando…" : "Criar conta"}</button>
        </div>
      </form>
    </Modal>
  );
}

/* ───────────── tabelas usadas aqui e na aba Acessos ───────────── */

export function TabelaAcessos({ lista, compacta, aoAbrir }: { lista: Acesso[]; compacta?: boolean; aoAbrir?: (id: string) => void }) {
  return (
    <Rolagem>
      <table className={`adm-tabela${aoAbrir ? " clicavel" : ""}`}>
        {!compacta && <thead><tr><th>Quando</th><th>E-mail</th><th>Resultado</th><th>Aparelho</th><th>IP</th></tr></thead>}
        <tbody>
          {lista.map((a) => (
            <tr key={a.id} onClick={aoAbrir && a.userId ? () => aoAbrir(a.userId!) : undefined}>
              <td data-rotulo="Quando">{dataHora(a.createdAt)}</td>
              <td data-rotulo="E-mail">{a.email || "—"}</td>
              <td data-rotulo="Resultado">{a.ok ? <span className={`adm-selo ${a.reason?.startsWith("entrou_como:") ? "amarelo" : "verde"}`}>{motivo(a.reason, true)}</span> : <span className="adm-selo vermelho">{motivo(a.reason, false)}</span>}</td>
              {!compacta && <td data-rotulo="Aparelho">{aparelho(a.userAgent)}</td>}
              {!compacta && <td data-rotulo="IP" className="adm-mono">{a.ip || "—"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Rolagem>
  );
}

export function TabelaSessoes({ lista, aoMudar, comEmail, aoAbrir }: { lista: Sessao[]; aoMudar: () => void; comEmail?: boolean; aoAbrir?: (id: string) => void }) {
  const [agora] = useState(() => Date.now());
  if (lista.length === 0) return <Vazio texto="Nenhum aparelho conectado." />;
  const desconectar = async (s: Sessao) => {
    if (!(await confirmar("Desconectar este aparelho?", `${aparelho(s.userAgent)} de ${s.email} precisa entrar de novo.`, { ok: "Desconectar", perigo: true }))) return;
    if ((await tentar(() => adminApi.encerrarSessao(s.id).then(() => true), "Aparelho desconectado")) === true) aoMudar();
  };
  return (
    <Rolagem>
      <table className="adm-tabela">
        <thead><tr>{comEmail && <th>Usuário</th>}<th>Aparelho</th><th>Visto</th><th>Entrou</th><th>IP</th><th /></tr></thead>
        <tbody>
          {lista.map((s) => (
            <tr key={s.id}>
              {comEmail && (
                <td data-rotulo="Usuário">
                  {aoAbrir ? <button className="adm-link" onClick={() => aoAbrir(s.userId)}>{s.name || s.email}</button> : s.name || s.email}
                  <small className="adm-fraco">{s.email}</small>
                </td>
              )}
              <td data-rotulo="Aparelho"><span className="adm-aparelho">{agora - Date.parse(s.lastUsedAt) < 15 * 60_000 && <span className="adm-online" title="Ativo nos últimos 15 min" />} {aparelho(s.userAgent)} {s.byAdmin && <span className="adm-selo amarelo">Pelo super admin</span>}</span></td>
              <td data-rotulo="Visto">{haQuanto(s.lastUsedAt)}</td>
              <td data-rotulo="Entrou">{dataHora(s.startedAt)}</td>
              <td data-rotulo="IP" className="adm-mono">{s.ip || "—"}</td>
              <td className="adm-acoes-celula"><div className="adm-botoes"><button className="perigo" onClick={() => void desconectar(s)}>Desconectar</button></div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Rolagem>
  );
}

export function TabelaReproducoes({ lista, comUsuario, aoAbrir }: { lista: Reproducao[]; comUsuario?: boolean; aoAbrir?: (id: string) => void }) {
  const [agora] = useState(() => Date.now());
  if (lista.length === 0) return <Vazio texto="Nada assistido ainda." />;
  return (
    <Rolagem>
      <table className="adm-tabela">
        <thead><tr><th>Título</th>{comUsuario && <th>Quem</th>}<th>Progresso</th><th>Assistido</th><th>Fonte</th><th>Aparelho</th><th>Quando</th></tr></thead>
        <tbody>
          {lista.map((p) => {
            const vivo = agora - Date.parse(p.lastSeenAt) < 75_000;
            const pct = p.duration ? Math.min(100, Math.round((p.position / p.duration) * 100)) : 0;
            return (
              <tr key={p.id}>
                <td>
                  <div className="adm-pessoa">
                    {p.poster ? <img className="adm-capa-mini" src={mediaUrl(p.poster)} alt="" loading="lazy" /> : <span className="adm-avatar">{(p.name || "?").charAt(0).toUpperCase()}</span>}
                    <div>
                      <strong>{p.name || p.itemId}</strong>{vivo && <span className="adm-selo verde">Agora</span>}
                      <small className="adm-fraco">{nomeTipo(p.type)}{episodio(p.videoId) ? ` · ${episodio(p.videoId)}` : ""}</small>
                    </div>
                  </div>
                </td>
                {comUsuario && <td data-rotulo="Quem">{aoAbrir ? <button className="adm-link" onClick={() => aoAbrir(p.userId)}>{p.userName || p.email}</button> : p.userName || p.email}</td>}
                <td data-rotulo="Progresso">
                  {p.duration ? <><div className="adm-barra-tempo" aria-label={`${pct}% assistido`}><i style={{ width: `${pct}%` }} /></div><small className="adm-fraco">{duracao(p.position)} de {duracao(p.duration)}</small></> : <span className="adm-fraco">Ao vivo</span>}
                </td>
                <td data-rotulo="Assistido">{duracao(p.seconds)}</td>
                <td data-rotulo="Fonte">{p.source ? nomeFonte(p.source) : "—"}</td>
                <td data-rotulo="Aparelho">{p.device || "—"}<small className="adm-fraco adm-mono">{p.ip}</small></td>
                <td data-rotulo="Quando">{haQuanto(p.lastSeenAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Rolagem>
  );
}

/* ───────────── um usuário, por inteiro ───────────── */

type AbaUsuario = "resumo" | "assinatura" | "assistido" | "perfis" | "aparelhos" | "acessos" | "dados";

export function DetalheDoUsuario({ id, eu, aoVoltar, abrirConversa }: { id: string; eu: User; aoVoltar: () => void; abrirConversa: (id: string) => void }) {
  const [d, setD] = useState<DetalheUsuario | null>(null);
  const [erro, setErro] = useState(false);
  const [aba, setAba] = useState<AbaUsuario>("resumo");

  const carregar = useCallback(() => {
    void tentar(() => adminApi.usuario(id)).then((r) => {
      if (r) setD(r);
      else setErro(true);
    });
  }, [id]);
  useEffect(carregar, [carregar]);

  const voltar = <button className="adm-voltar" onClick={aoVoltar}>{Icone.voltar}<span>Usuários</span></button>;
  if (!d) return <>{voltar}{erro ? <Vazio texto="Não consegui abrir este usuário." /> : <Carregando linhas={6} />}</>;

  const u = d.user;
  const souEu = u.id === eu.id;
  const criados = d.profiles.filter((p) => p.id !== u.id).length;
  const abas: [AbaUsuario, string][] = [
    ["resumo", "Resumo"],
    ...(u.role === "admin" ? [] : [["assinatura", "Assinatura"] as [AbaUsuario, string]]),
    ["assistido", `Assistido (${d.playback.length})`],
    ["perfis", `Perfis (${Math.max(1, d.profiles.length)})`],
    ["aparelhos", `Aparelhos (${d.sessions.length})`],
    ["acessos", "Acessos"],
    ["dados", "Dados da conta"],
  ];
  const dias = d.perDay.map((x) => ({ dia: x.day, valores: [x.seconds] }));

  return (
    <div className="adm-usuario">
      {voltar}
      <header className="adm-heroi">
        <span className="adm-avatar grande">{inicial(u)}</span>
        <div className="adm-heroi-texto">
          <h2>{nomeDe(u)}</h2>
          <p>{u.email}</p>
          <div className="adm-heroi-selos">
            <Papel u={u} />
            {u.disabled && <span className="adm-selo vermelho">Suspenso</span>}
            {d.watching && <span className="adm-selo verde">Assistindo agora</span>}
            {d.twoFA && <span className="adm-selo azul">2FA ligado</span>}
            <span className="adm-fraco">Conta desde {data(u.createdAt)}</span>
          </div>
        </div>
        <div className="adm-heroi-acoes">
          {!souEu && <button className="adm-secundario" onClick={() => abrirConversa(u.id)}>Mensagem</button>}
          {!u.superAdmin && !u.disabled && (
            <button className="adm-entrar" onClick={() => void entrarNoUsuario(u)} title="Abre o app nesta conta; a sua volta quando você sair de lá">
              Entrar como {nomeDe(u).split(" ")[0]}
            </button>
          )}
          {!u.superAdmin && !souEu && (
            <button className="adm-secundario" onClick={() => void alternarBloqueio(u).then((ok) => ok && carregar())}>{u.disabled ? "Reativar" : "Suspender"}</button>
          )}
          {!u.superAdmin && !souEu && <button className="adm-perigo" onClick={() => void apagarConta(u).then((ok) => ok && aoVoltar())}>Apagar conta</button>}
        </div>
      </header>

      <div className="adm-kpis">
        <button className="adm-kpi clicavel" onClick={() => setAba("assistido")} title="Ver o que assistiu">
          <span>Assistido em 30 dias</span><strong>{duracao(d.usage.seconds30d)}</strong>
          <small>{duracao(d.usage.secondsTotal)} no total · {d.usage.titles} {d.usage.titles === 1 ? "título" : "títulos"}</small>
        </button>
        <div className="adm-kpi"><span>Biblioteca</span><strong>{d.library.items}</strong><small>{d.library.inProgress} em andamento · {d.library.watched} vistos</small></div>
        <div className="adm-kpi"><span>Perfis</span><strong>{Math.max(1, d.profiles.length)}</strong><small>{criados ? `principal + ${criados} criado${criados > 1 ? "s" : ""}` : "só o principal"}</small></div>
        <div className="adm-kpi"><span>Aparelhos</span><strong>{d.sessions.length}</strong><small>{d.sessions.filter((s) => Date.now() - Date.parse(s.lastUsedAt) < 15 * 60_000).length} ativos agora</small></div>
        <div className="adm-kpi"><span>Último acesso</span><strong>{u.lastLoginAt ? haQuanto(u.lastLoginAt) : "nunca"}</strong>
          <small>{d.failedLogins ? `${d.failedLogins} tentativa${d.failedLogins > 1 ? "s" : ""} recusada${d.failedLogins > 1 ? "s" : ""}` : "nenhuma recusada"}</small></div>
      </div>

      <div className="adm-subabas" role="tablist">
        {abas.map(([v, n]) => (
          <button key={v} role="tab" aria-selected={aba === v} className={aba === v ? "ativo" : ""} onClick={() => setAba(v)}>{n}</button>
        ))}
      </div>

      {aba === "resumo" && (
        <div className="adm-duas">
          <section className="adm-bloco">
            <CabecaBloco titulo="Tempo assistido por dia" sub="Últimos 30 dias" />
            <GraficoBarras rotulo="Tempo assistido por dia" pontos={dias} series={[{ nome: "Assistido", cor: COR.acento }]} formatar={duracao} formatarEixo={horasCurto} altura={180} tempo />
          </section>
          <section className="adm-bloco">
            <CabecaBloco titulo="Assistiu por último">{d.playback.length > 0 && <button className="adm-link" onClick={() => setAba("assistido")}>Ver tudo →</button>}</CabecaBloco>
            {d.playback.length === 0 ? <Vazio texto="Ainda não assistiu nada." /> : (
              <ul className="adm-lista">
                {d.playback.slice(0, 5).map((p) => (
                  <li key={p.id}><div className="adm-lista-linha">
                    {p.poster ? <img className="adm-capa-mini" src={mediaUrl(p.poster)} alt="" loading="lazy" /> : <span className="adm-avatar">{(p.name || "?").charAt(0).toUpperCase()}</span>}
                    <span className="adm-lista-texto"><strong>{p.name}{episodio(p.videoId) && <small className="adm-fraco"> · {episodio(p.videoId)}</small>}</strong><small>{p.device || "—"} · {haQuanto(p.lastSeenAt)}</small></span>
                    <span className="adm-lista-fim">{duracao(p.seconds)}</span>
                  </div></li>
                ))}
              </ul>
            )}
          </section>
          <section className="adm-bloco">
            <h3>Perfis</h3>
            <ListaPerfis perfis={d.profiles} donoId={u.id} />
          </section>
          <section className="adm-bloco">
            <h3>Últimos acessos</h3>
            {d.logins.length === 0 ? <Vazio texto="Sem acessos registrados." /> : <TabelaAcessos lista={d.logins.slice(0, 5)} compacta />}
          </section>
        </div>
      )}
      {aba === "assinatura" && <AssinaturaDoUsuario u={u} />}
      {aba === "assistido" && <TabelaReproducoes lista={d.playback} />}
      {aba === "perfis" && <ListaPerfis perfis={d.profiles} donoId={u.id} />}
      {aba === "aparelhos" && (
        <>
          {d.sessions.length > 0 && (
            <button className="adm-secundario pequeno" onClick={async () => {
              if (!(await confirmar("Desconectar todos os aparelhos?", "A pessoa precisa entrar de novo em cada um.", { ok: "Desconectar todos", perigo: true }))) return;
              if ((await tentar(() => adminApi.encerrarSessoes(u.id).then(() => true), "Aparelhos desconectados")) === true) carregar();
            }}>Desconectar todos</button>
          )}
          <TabelaSessoes lista={d.sessions} aoMudar={carregar} />
        </>
      )}
      {aba === "acessos" && (d.logins.length === 0 ? <Vazio texto="Sem acessos registrados." /> : <TabelaAcessos lista={d.logins} />)}
      {aba === "dados" && <DadosDaConta u={u} souEu={souEu} aoMudar={carregar} aoApagar={aoVoltar} />}
    </div>
  );
}

function ListaPerfis({ perfis, donoId }: { perfis: DetalheUsuario["profiles"]; donoId: string }) {
  if (perfis.length === 0) return <Vazio texto="Só o perfil principal." />;
  return (
    <div className="adm-perfis compacta">
      {perfis.map((p) => {
        const img = avatarUrl(p.avatar);
        return (
          <div key={p.id} className="adm-perfil">
            <div className="adm-perfil-topo">
              {img ? <img src={img} alt="" className="adm-perfil-avatar" /> : <span className="adm-avatar">{(p.name || "?").charAt(0).toUpperCase()}</span>}
              <div>
                <strong>{p.name || "Sem nome"}</strong>
                <div className="adm-heroi-selos">
                  {p.id === donoId ? <span className="adm-selo roxo">Principal</span> : <span className="adm-selo cinza">Criado {data(p.createdAt)}</span>}
                  {p.kids && <span className="adm-selo amarelo">Kids {p.maxAge ? `até ${p.maxAge}` : "Livre"}</span>}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DadosDaConta({ u, souEu, aoMudar, aoApagar }: { u: User; souEu: boolean; aoMudar: () => void; aoApagar: () => void }) {
  const [f, setF] = useState({ name: u.name, email: u.email, role: u.role, password: "" });
  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    const corpo: Record<string, string> = {};
    if (f.name !== u.name) corpo.name = f.name;
    if (f.email !== u.email) corpo.email = f.email;
    if (f.role !== u.role) {
      if (f.role === "admin" && !(await confirmar("Tornar admin?", `${u.email} vai poder responder as mensagens dos usuários.`, { ok: "Tornar admin" }))) return;
      corpo.role = f.role;
    }
    if (f.password) corpo.password = f.password;
    if (Object.keys(corpo).length === 0) {
      avisar("Nada mudou");
      return;
    }
    if (await tentar(() => adminApi.editarUsuario(u.id, corpo), f.password ? "Dados salvos; os aparelhos saíram por causa da senha nova" : "Dados salvos")) {
      setF((x) => ({ ...x, password: "" }));
      aoMudar();
    }
  };
  return (
    <div className="adm-duas">
      <form className="adm-form adm-bloco" onSubmit={salvar}>
        <h3>Dados</h3>
        {u.superAdmin && <p className="adm-fraco">O e-mail, a senha e o papel do super admin são definidos na stack (VISION_SUPERADMIN_EMAIL e VISION_SUPERADMIN_PASSWORD).</p>}
        <div className="adm-linha">
          <Campo rotulo="Nome"><input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Campo>
          <Campo rotulo="E-mail"><input type="email" disabled={u.superAdmin} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Campo>
        </div>
        {!u.superAdmin && (
          <>
            <Campo rotulo="Nova senha (deixe vazio para manter)"><input minLength={8} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Campo>
            <EscolhaPapel valor={f.role} travado={souEu} aoMudar={(role) => setF({ ...f, role: role as User["role"] })} />
          </>
        )}
        <div className="adm-acoes esquerda"><button className="adm-primario">Salvar</button></div>
      </form>
      {!souEu && !u.superAdmin && (
        <section className="adm-bloco adm-perigosa">
          <h3>Ações da conta</h3>
          <p className="adm-fraco">Criada em {dataHora(u.createdAt)} · último acesso {dataHora(u.lastLoginAt)}</p>
          <div className="adm-acoes esquerda">
            <button type="button" className="adm-secundario" onClick={() => void alternarBloqueio(u).then((ok) => ok && aoMudar())}>{u.disabled ? "Reativar" : "Suspender"}</button>
            <button type="button" className="adm-secundario" onClick={async () => {
              if ((await tentar(() => adminApi.encerrarSessoes(u.id).then(() => true), "Aparelhos desconectados")) === true) aoMudar();
            }}>Desconectar aparelhos</button>
            <button type="button" className="adm-perigo" onClick={() => void apagarConta(u).then((ok) => ok && aoApagar())}>Apagar conta</button>
          </div>
        </section>
      )}
    </div>
  );
}

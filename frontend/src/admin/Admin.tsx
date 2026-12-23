/**
 * Painel do super admin, separado do app, em /admin (o desenho é o do Ovion):
 * painel com gráficos, assistindo agora, monitoramento, atualizações, mensagens, usuários, pagamentos e planos, acessos e segurança,
 * erros, Telegram e os add-ons do sistema. Conversa com /api/superadmin/* usando a sessão da conta.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { RaizDialogos } from "../components/Dialogo";
import { currentUser, get, logout, onAuthChange, updateUser } from "../api";
import { iniciarEstadoChat, useChat } from "../chat/estado";
import { MarcaVision } from "../components/Marca";
import Login from "../pages/Login";
import type { User } from "../types";
import { Acessos, Assistindo, Erros, MonitoramentoAdmin, TelegramAdmin } from "./Abas";
import { AtualizacoesAdmin, BarraAtualizacao, type Atualizando } from "./Atualizacoes";
import { adminApi, somar, type Atualizacao, type Estado2fa, type Resumo } from "./api";
import { Pagamentos, Planos } from "./Cobranca";
import { PortaoDoisFatores, TelaDoPortao } from "./DoisFatores";
import { Painel } from "./Painel";
import { Avisos, Carregando, EVENTO_2FA, Icone, Perguntas, tentar } from "./pecas";
import { hashDa, lerRota, type Aba, type IrPara, type Rota } from "./rotas";
import { DetalheDoUsuario, Usuarios } from "./Usuarios";
import "./admin.css";

const Mensagens = lazy(() => import("../pages/Mensagens"));
const AddonsDoSistema = lazy(() => import("../pages/SuperAdmin"));

const ABAS: { id: Aba; nome: string; descricao: string; grupo: string; icone: ReactNode }[] = [
  { id: "painel", nome: "Painel", descricao: "Números do servidor", grupo: "Geral", icone: Icone.painel },
  { id: "assistindo", nome: "Assistindo", descricao: "Quem está assistindo agora", grupo: "Geral", icone: Icone.assistindo },
  { id: "monitoramento", nome: "Monitoramento", descricao: "Saúde e desempenho do servidor", grupo: "Geral", icone: Icone.monitoramento },
  { id: "atualizacoes", nome: "Atualizações", descricao: "Versão do Vision, o que mudou e o botão de atualizar", grupo: "Geral", icone: Icone.atualizacoes },
  { id: "mensagens", nome: "Mensagens", descricao: "Chat com os usuários", grupo: "Pessoas", icone: Icone.mensagens },
  { id: "usuarios", nome: "Usuários", descricao: "Contas, perfis e aparelhos", grupo: "Pessoas", icone: Icone.usuarios },
  { id: "pagamentos", nome: "Pagamentos", descricao: "Mercado Pago e recebimentos", grupo: "Pessoas", icone: Icone.pagamentos },
  { id: "planos", nome: "Planos", descricao: "Preços e duração", grupo: "Pessoas", icone: Icone.planos },
  { id: "acessos", nome: "Acessos", descricao: "Logins, aparelhos e 2FA", grupo: "Segurança", icone: Icone.acessos },
  { id: "erros", nome: "Erros", descricao: "Falhas no app, no player e no servidor", grupo: "Segurança", icone: Icone.erros },
  { id: "telegram", nome: "Telegram", descricao: "Arquivo no canal e o bot", grupo: "Conteúdo", icone: Icone.telegram },
  { id: "addons", nome: "Add-ons", descricao: "Fontes do sistema e o failover", grupo: "Conteúdo", icone: Icone.addons },
];
const CHAVE_MENU = "vision.admin.menu-recolhido";
const CHAVE_ATUALIZOU = "vision.admin.atualizou";
const GRUPOS = [...new Set(ABAS.map((a) => a.grupo))];
/** Celular: só as seções do dia a dia vão na barra de baixo; o resto fica no "Mais". */
const ABAS_BARRA = ABAS.filter((a) => a.id === "painel" || a.id === "assistindo" || a.id === "mensagens" || a.id === "usuarios");
const ABAS_MAIS = ABAS.filter((a) => !ABAS_BARRA.includes(a));

/** A conta, conferida no servidor (o papel pode ter mudado desde o login). */
function useConta(): { user: User | null; conferida: boolean } {
  const [user, setUser] = useState<User | null>(currentUser);
  const [conferida, setConferida] = useState(false);
  useEffect(() => onAuthChange(setUser), []);
  useEffect(() => {
    if (!user) return;
    let vivo = true;
    get<User>("/api/me")
      .then((u) => {
        if (!vivo) return;
        updateUser(u);
        setConferida(true);
      })
      .catch(() => vivo && setConferida(true));
    return () => {
      vivo = false;
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return { user, conferida };
}

export default function Admin() {
  const { user, conferida } = useConta();
  const [portao, setPortao] = useState(0);
  // O passe do 2FA venceu no meio do uso: o portão confere de novo.
  useEffect(() => {
    const f = () => setPortao((n) => n + 1);
    window.addEventListener(EVENTO_2FA, f);
    return () => window.removeEventListener(EVENTO_2FA, f);
  }, []);
  useEffect(() => {
    document.documentElement.classList.add("adm-raiz");
    return () => document.documentElement.classList.remove("adm-raiz");
  }, []);

  if (!user) {
    return (
      <div className="adm-entrar-tela">
        <p className="adm-entrar-aviso"><MarcaVision tamanho={20} /> Painel do super admin</p>
        <Login />
      </div>
    );
  }
  if (!conferida) return <div className="adm-portao" aria-busy="true" />;
  if (!user.superAdmin) {
    return (
      <TelaDoPortao>
        <MarcaVision tamanho={56} />
        <h1>Sem permissão</h1>
        <p className="adm-portao-sub">{user.email} não é o super admin. O painel abre só com a conta definida na stack (VISION_SUPERADMIN_EMAIL).</p>
        <a className="adm-portao-botao" href="/#/">Ir para o app</a>
        <button type="button" className="adm-portao-link" onClick={() => void logout()}>Entrar com outra conta</button>
      </TelaDoPortao>
    );
  }
  return (
    <PortaoDoisFatores key={`${user.id}:${portao}`}>
      {(estado, mudar) => <PainelAdmin eu={user} estado2fa={estado} aoMudar2fa={mudar} />}
    </PortaoDoisFatores>
  );
}

function PainelAdmin({ eu, estado2fa, aoMudar2fa }: { eu: User; estado2fa: Estado2fa; aoMudar2fa: (e: Estado2fa) => void }) {
  const [rota, setRota] = useState<Rota>(lerRota);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [mais, setMais] = useState(false);
  const chat = useChat();
  useEffect(() => iniciarEstadoChat(), []);
  // Menu lateral recolhido (só ícones): a escolha fica guardada neste navegador.
  const [recolhido, setRecolhido] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_MENU) === "1";
    } catch {
      return false;
    }
  });
  const alternarMenu = useCallback(() => setRecolhido((r) => {
    try {
      localStorage.setItem(CHAVE_MENU, r ? "0" : "1");
    } catch {
      /* modo privado */
    }
    return !r;
  }), []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key?.toLowerCase() === "b") {
        const alvo = e.target as HTMLElement | null;
        if (alvo?.closest("input, textarea, select, [contenteditable=\"true\"]")) return;
        e.preventDefault();
        alternarMenu();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alternarMenu]);

  const [atualizacao, setAtualizacao] = useState<Atualizacao | null>(null);
  const [atualizando, setAtualizando] = useState<Atualizando | null>(() => {
    const antes = sessionStorage.getItem(CHAVE_ATUALIZOU);
    if (!antes) return null;
    sessionStorage.removeItem(CHAVE_ATUALIZOU);
    return { fase: "pronto", inicio: Date.now(), antes };
  });
  const abriuAqui = useRef(false);

  const naoLidas = chat.naoLidas;
  useEffect(() => {
    document.title = naoLidas ? `(${naoLidas}) Painel · Vision` : "Painel · Vision";
  }, [naoLidas]);
  useEffect(() => {
    const mudou = () => setRota(lerRota());
    window.addEventListener("hashchange", mudou);
    return () => window.removeEventListener("hashchange", mudou);
  }, []);
  // Tem versão nova publicada? Confere ao abrir e a cada 30 min (o servidor também confere sozinho a cada 3 min).
  const conferirAtualizacao = useCallback(async (forcar = false) => {
    try {
      setAtualizacao(await adminApi.atualizacao(forcar));
    } catch {
      /* sem aviso */
    }
  }, []);
  useEffect(() => {
    void conferirAtualizacao();
    const t = window.setInterval(() => void conferirAtualizacao(), 30 * 60_000);
    return () => window.clearInterval(t);
  }, [conferirAtualizacao]);
  // Depois de recarregar na versão nova, a barra mostra "Atualizado" por alguns segundos e some.
  useEffect(() => {
    if (atualizando?.fase !== "pronto") return;
    const t = window.setTimeout(() => setAtualizando(null), 6000);
    return () => window.clearTimeout(t);
  }, [atualizando]);
  const aplicarAtualizacao = useCallback(async () => {
    const antes = atualizacao?.current.version ?? "";
    const commitAntes = atualizacao?.current.commit ?? "";
    const inicio = Date.now();
    setAtualizando({ fase: "enviando", inicio, antes });
    try {
      await adminApi.aplicarAtualizacao();
    } catch (e) {
      setAtualizando({ fase: "erro", inicio, antes, mensagem: e instanceof Error ? e.message : "não consegui pedir a atualização" });
      return;
    }
    setAtualizando({ fase: "reiniciando", inicio, antes });
    const fim = inicio + 5 * 60_000;
    // Quando o servidor volta com outra versão (ou outro commit), recarrega o painel nela.
    while (Date.now() < fim) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const v = await get<{ version: string; commit: string }>("/api/version");
        if (v.version !== antes || (commitAntes && v.commit !== commitAntes)) {
          setAtualizando({ fase: "pronto", inicio, antes });
          sessionStorage.setItem(CHAVE_ATUALIZOU, antes);
          window.setTimeout(() => location.reload(), 1200);
          return;
        }
      } catch {
        /* reiniciando */
      }
    }
    setAtualizando({ fase: "demorou", inicio, antes });
  }, [atualizacao]);
  const atualizandoAgora = !!atualizando && !["erro", "demorou"].includes(atualizando.fase);

  // O resumo alimenta o Painel e os números do menu; renova a cada troca de aba e a cada minuto.
  const carregarResumo = useCallback(() => {
    void tentar(adminApi.resumo).then((x) => x && setResumo(x));
  }, []);
  useEffect(carregarResumo, [carregarResumo, rota.aba]);
  useEffect(() => {
    const t = window.setInterval(carregarResumo, 60_000);
    return () => window.clearInterval(t);
  }, [carregarResumo]);

  /** Troca de tela: abrir um usuário (ou uma conversa) entra no histórico; o resto só substitui. */
  const irPara = useCallback<IrPara>((r) => {
    const destino = hashDa(r);
    setMais(false);
    if (destino === location.hash) return;
    if (r.usuario) {
      abriuAqui.current = true;
      location.hash = destino;
    } else {
      history.replaceState(null, "", destino);
      setRota(lerRota());
    }
    window.scrollTo({ top: 0 });
  }, []);
  const voltar = useCallback((aba: Aba) => {
    // Aberto daqui: o voltar do navegador desfaz. Aberto por link direto: volta para a lista.
    if (abriuAqui.current) {
      abriuAqui.current = false;
      history.back();
    } else irPara({ aba });
  }, [irPara]);
  const abrirUsuario = useCallback((id: string) => irPara({ aba: "usuarios", usuario: id }), [irPara]);

  const titulo = useMemo(() => (rota.usuario && rota.aba === "usuarios" ? "Usuário" : ABAS.find((a) => a.id === rota.aba)?.nome ?? ""), [rota]);
  const contador: Partial<Record<Aba, ReactNode>> = resumo ? {
    assistindo: resumo.watchingNow.sessions ? <><i className="adm-online" /> {resumo.watchingNow.sessions}</> : undefined,
    mensagens: naoLidas ? <b className="adm-nav-alerta">{naoLidas}</b> : undefined,
    usuarios: resumo.users.total,
    acessos: resumo.failedLogins24h > 10 ? <b className="adm-nav-alerta">{resumo.failedLogins24h}</b> : undefined,
    erros: somar(resumo.errors24h) ? <b className="adm-nav-alerta">{somar(resumo.errors24h)}</b> : undefined,
    telegram: resumo.telegram?.failed ? <b className="adm-nav-alerta">{resumo.telegram.failed}</b> : resumo.telegram?.done || undefined,
    addons: resumo.addons.down ? <b className="adm-nav-alerta">{resumo.addons.down}</b> : resumo.addons.total || undefined,
  } : {};
  if (atualizacao?.available || atualizando) contador.atualizacoes = <b className="adm-nav-alerta">{atualizandoAgora ? "…" : "nova"}</b>;
  const nomeEu = eu.name || eu.email.split("@")[0];
  const naBarra = ABAS_BARRA.findIndex((a) => a.id === rota.aba);
  const versao = atualizacao?.current ?? resumo?.version;

  return (
    <div className={recolhido ? "adm vidro adm-recolhido" : "adm vidro"}>
      <Avisos />
      <Perguntas />
      <RaizDialogos />
      <aside className="adm-lateral" aria-label="Menu do painel">
        <div className="adm-marca">
          <MarcaVision tamanho={28} />
          <div className="adm-marca-texto"><strong>VISION</strong><small>Super admin</small></div>
          <button type="button" className="adm-recolher" onClick={alternarMenu} aria-expanded={!recolhido}
            aria-label={recolhido ? "Expandir menu" : "Recolher menu"} data-dica={recolhido ? "Expandir menu (Ctrl+B)" : undefined}
            title={recolhido ? undefined : "Recolher menu (Ctrl+B)"}>{Icone.recolher}</button>
        </div>
        <nav aria-label="Seções do painel">
          {GRUPOS.map((g) => (
            <div key={g} className="adm-grupo">
              <span className="adm-grupo-nome">{g}</span>
              {ABAS.filter((a) => a.grupo === g).map((a) => (
                <button key={a.id} className={rota.aba === a.id ? "ativo" : ""} aria-current={rota.aba === a.id ? "page" : undefined}
                  onClick={() => irPara({ aba: a.id })} aria-label={recolhido ? a.nome : undefined}
                  data-dica={recolhido ? a.nome : undefined} title={recolhido ? undefined : a.descricao}>
                  <span className="adm-nav-icone">{a.icone}</span>
                  <span className="adm-nav-texto">{a.nome}</span>
                  {contador[a.id] !== undefined && <span className="adm-nav-conta">{contador[a.id]}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        {resumo && (
          <button type="button" className="adm-lateral-receita" onClick={() => irPara({ aba: "assistindo" })} title="Ver quem está assistindo">
            <span>Assistindo agora</span>
            <strong>{resumo.watchingNow.sessions}</strong>
            <small>{resumo.users.watchedToday} assistiram hoje · {resumo.users.total} contas</small>
          </button>
        )}
        <div className="adm-lateral-rodape">
          {versao && (
            <button type="button" className="adm-versao" onClick={() => irPara({ aba: "atualizacoes" })}
              aria-label="Versão e atualizações" data-dica={recolhido ? `Versão ${versao.version}` : undefined}>
              <i className={atualizacao?.available || atualizandoAgora ? "nova" : ""} aria-hidden="true" />
              <span className="adm-versao-texto">Versão {versao.version}{versao.commit && !["none", "unknown"].includes(versao.commit) ? ` · ${versao.commit.slice(0, 7)}` : ""}</span>
              <span className={`adm-versao-estado${atualizacao?.available || atualizandoAgora ? " nova" : ""}`}>
                {atualizando?.fase === "pronto" ? "Atualizado" : atualizandoAgora ? "Atualizando…" : atualizacao?.available ? "Atualizar" : atualizacao && !atualizacao.error ? "Em dia" : "Verificar"}
              </span>
            </button>
          )}
          <div className="adm-lateral-eu">
            <span className="adm-avatar" title={recolhido ? `${nomeEu} · ${eu.email}` : undefined}>{nomeEu.charAt(0).toUpperCase()}</span>
            <div className="adm-lateral-eu-texto"><strong>{nomeEu}</strong><small title={eu.email}>{eu.email}</small></div>
            <div className="adm-lateral-acoes">
              <a href="/#/" aria-label="Abrir o app" data-dica="Abrir o app">{Icone.app}</a>
              <button type="button" onClick={() => void logout()} aria-label="Sair" data-dica="Sair">{Icone.sair}</button>
            </div>
          </div>
        </div>
      </aside>
      <main className="adm-principal">
        <header className="adm-topo">
          <MarcaVision tamanho={28} className="adm-topo-marca" />
          <h1>{titulo}</h1>
          {(atualizacao?.available || atualizando) && rota.aba !== "atualizacoes" && (
            <button className="adm-atualizar" onClick={() => irPara({ aba: "atualizacoes" })} title="Ver o que mudou e atualizar">
              <i aria-hidden="true" />
              <span className="adm-atualizar-longo">{atualizando?.fase === "pronto" ? "Atualizado" : atualizandoAgora ? "Atualizando o servidor…" : "Nova versão disponível"}</span>
              <span className="adm-atualizar-curto">{atualizando?.fase === "pronto" ? "Atualizado" : atualizandoAgora ? "Atualizando…" : "Atualizar"}</span>
            </button>
          )}
          <button className="adm-topo-eu" onClick={() => setMais(true)} aria-label="Minha conta">{nomeEu.charAt(0).toUpperCase()}</button>
        </header>
        {atualizando && rota.aba !== "atualizacoes" && (
          <button className="adm-barra-topo-atualizacao" onClick={() => irPara({ aba: "atualizacoes" })} aria-label="Ver a atualização">
            <BarraAtualizacao atualizando={atualizando} info={atualizacao} compacta />
          </button>
        )}
        <div className="adm-conteudo">
          {rota.aba === "painel" && <Painel r={resumo} irPara={irPara} />}
          {rota.aba === "assistindo" && <Assistindo abrirUsuario={abrirUsuario} />}
          {rota.aba === "monitoramento" && <MonitoramentoAdmin />}
          {rota.aba === "atualizacoes" && (
            <AtualizacoesAdmin info={atualizacao} atualizando={atualizando} aoAtualizar={() => void aplicarAtualizacao()}
              aoVerificar={() => conferirAtualizacao(true)} aoMudar={setAtualizacao} />
          )}
          {rota.aba === "mensagens" && (
            <Suspense fallback={<Carregando />}>
              <Mensagens usuario={rota.usuario} eu={eu} aoAbrir={(id) => irPara({ aba: "mensagens", usuario: id })} aoFechar={() => voltar("mensagens")} />
            </Suspense>
          )}
          {rota.aba === "usuarios" && (rota.usuario
            ? <DetalheDoUsuario key={rota.usuario} id={rota.usuario} eu={eu} aoVoltar={() => voltar("usuarios")} abrirConversa={(id) => irPara({ aba: "mensagens", usuario: id })} />
            : <Usuarios eu={eu} filtro={rota.filtro} aoFiltrar={(f) => irPara({ aba: "usuarios", filtro: f })} abrir={abrirUsuario} />)}
          {rota.aba === "pagamentos" && <Pagamentos aba={rota.filtro === "config" ? "config" : "calendario"} aoTrocar={(f) => irPara({ aba: "pagamentos", filtro: f === "config" ? f : "" })} abrirUsuario={abrirUsuario} />}
          {rota.aba === "planos" && <Planos />}
          {rota.aba === "acessos" && <Acessos key={rota.filtro} inicial={rota.filtro} abrirUsuario={abrirUsuario} estado2fa={estado2fa} aoMudar2fa={aoMudar2fa} />}
          {rota.aba === "erros" && <Erros abrirUsuario={abrirUsuario} />}
          {rota.aba === "telegram" && <TelegramAdmin />}
          {rota.aba === "addons" && (
            <div className="adm-legado">
              <Suspense fallback={<Carregando />}><AddonsDoSistema /></Suspense>
            </div>
          )}
        </div>
      </main>

      {/* Celular: barra de baixo suspensa, como a do app. */}
      <nav className="adm-nav-baixo" aria-label="Seções do painel"
        style={{ "--itens": ABAS_BARRA.length + 1, "--ativo": naBarra < 0 || mais ? ABAS_BARRA.length : naBarra } as CSSProperties}>
        <span className="adm-nav-baixo-pilula" aria-hidden="true" />
        {ABAS_BARRA.map((a) => {
          const ativa = !mais && rota.aba === a.id;
          return (
            <button key={a.id} className={ativa ? "ativa" : ""} aria-current={ativa ? "page" : undefined}
              onClick={() => (ativa && !rota.usuario ? window.scrollTo({ top: 0, behavior: "smooth" }) : irPara({ aba: a.id }))}>
              {a.icone}<span>{a.nome}</span>
              {a.id === "mensagens" && naoLidas > 0 && <b className="adm-nav-baixo-selo">{naoLidas > 9 ? "9+" : naoLidas}</b>}
            </button>
          );
        })}
        <button className={mais || naBarra < 0 ? "ativa" : ""} aria-current={!mais && naBarra < 0 ? "page" : undefined}
          onClick={() => setMais((m) => !m)} aria-expanded={mais}>{Icone.mais}<span>Mais</span></button>
      </nav>
      {mais && (
        <div className="adm-folha-fundo" onClick={() => setMais(false)}>
          <div className="adm-folha" role="dialog" aria-label="Mais" onClick={(e) => e.stopPropagation()}>
            <span className="adm-folha-alca" aria-hidden="true" />
            <div className="adm-eu"><span className="adm-avatar">{nomeEu.charAt(0).toUpperCase()}</span><div><strong>{nomeEu}</strong><small>{eu.email} · Super admin</small></div></div>
            {resumo && (
              <div className="adm-folha-numeros">
                <div><strong>{resumo.watchingNow.sessions}</strong><small>assistindo</small></div>
                <div><strong>{resumo.users.total}</strong><small>contas</small></div>
                <div><strong>{resumo.sessions15m}</strong><small>online</small></div>
              </div>
            )}
            {/* Tudo em cartões quadrados, três por linha no celular em pé. */}
            <div className="adm-folha-grade">
              {ABAS_MAIS.map((a) => (
                <button key={a.id} className={`adm-quadrado${rota.aba === a.id ? " ativa" : ""}`} aria-current={rota.aba === a.id ? "page" : undefined} onClick={() => irPara({ aba: a.id })}>
                  <span className="adm-quadrado-icone">{a.icone}</span>
                  <strong>{a.nome}</strong>
                  {contador[a.id] !== undefined && <span className="adm-quadrado-conta">{contador[a.id]}</span>}
                </button>
              ))}
              <button className="adm-quadrado" onClick={() => irPara({ aba: "acessos", filtro: "falhas" })}>
                <span className="adm-quadrado-icone">{Icone.acessos}</span><strong>Tentativas recusadas</strong>
                {resumo?.failedLogins24h ? <b className="adm-quadrado-conta alerta">{resumo.failedLogins24h}</b> : null}
              </button>
              <a className="adm-quadrado" href="/#/"><span className="adm-quadrado-icone">{Icone.app}</span><strong>Abrir o app</strong></a>
              <button className="adm-quadrado perigo" onClick={() => void logout()}><span className="adm-quadrado-icone">{Icone.sair}</span><strong>Sair</strong></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { contaDoAdmin, currentUser, onAuthChange, voltarParaAdmin } from "./api";
import { useBloqueio } from "./assinatura/estado";
import { TelaBloqueio } from "./assinatura/TelaBloqueio";
import { RaizChat } from "./chat/RaizChat";
import { CuboCarregando } from "./components/Carregando";
import { RaizNaTv } from "./components/NaTv";
import { RaizDialogos } from "./components/Dialogo";
import { AvisoConexao } from "./components/shell/Conexao";
import { BotaoTopo, FundoAmbiente } from "./components/shell/Fundo";
import { Rodape } from "./components/shell/Rodape";
import { administra, BarraTopo, NavegacaoMobile } from "./components/shell/Navegacao";
import { secaoDa, secaoDoDescobrir } from "./components/shell/secao";
import { ContextoCasca, ContextoSaindo, Tela } from "./components/shell/Tela";
import { direcaoPendente, poucoMovimento, telaTrocou, useClasseDaPagina, type Direcao } from "./components/tela";
import { Toast } from "./components/ui";
import { Ambiente } from "./epoca/Ambiente";
import { useClima, useClimaPausado } from "./epoca/efeitos";
import { carregarBiblioteca, esquecerBiblioteca } from "./lib/biblioteca";
import { EVENTO_JANELA_FECHOU, janelaAberta } from "./lib/janelaFlutuante";
import { EscolhaPerfil } from "./perfis/EscolhaPerfil";
import { Onboarding } from "./onboarding/Onboarding";
import { carregarPerfis } from "./perfis/perfis";
import Addons from "./pages/Addons";
import Admin from "./pages/Admin";
import Ajustes from "./pages/Ajustes";
import Assinatura from "./pages/Assinatura";
import Streaming from "./pages/Streaming";
import Console from "./pages/Console";
import Detail, { noPlayer } from "./pages/Detail";
import Discover from "./pages/Discover";
import Home from "./pages/Home";
import Landing from "./pages/Landing";
import Library from "./pages/Library";
import Login from "./pages/Login";
import Player from "./pages/Player";
import Search from "./pages/Search";
import SettingsPage from "./pages/SettingsPage";
import SuperAdmin from "./pages/SuperAdmin";
import TvAoVivo from "./pages/TvAoVivo";
import { navigate, replaceRoute, rolagemDaTelaAnterior, sobrepoe, useRoute, type Route } from "./router";
import type { User } from "./types";

const ConectarTv = lazy(() => import("./pages/ConectarTv"));
const NaTv = lazy(() => import("./pages/NaTv"));
const Mensagens = lazy(() => import("./pages/Mensagens"));

/** O super admin entrou nesta conta pelo painel: uma faixa lembra e leva de volta. */
function FaixaEntrouComo({ user }: { user: User }) {
  const admin = contaDoAdmin();
  if (!admin || admin === user.email) return null;
  return (
    <div className="vs-faixa-admin" role="status">
      <span>Você está na conta de <b>{user.name || user.email}</b> pelo painel</span>
      <button type="button" onClick={() => void voltarParaAdmin().then(() => { location.href = "/admin#usuarios/" + encodeURIComponent(user.id); })}>Voltar ao painel</button>
    </div>
  );
}

/** Aberto como app instalado (PWA): vai direto para o login, sem a página de apresentação. */
const ehApp = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function Restrito({ texto }: { texto: string }) {
  return (
    <Tela className="tela-vs">
      <div className="tela-miolo">
        <div className="tela-vazio">
          <h2>Acesso restrito</h2>
          <p>{texto}</p>
        </div>
      </div>
    </Tela>
  );
}

/** Tela antiga do Vision (formulários, tabelas) dentro do layout novo. */
const Miolo = ({ children }: { children: ReactNode }) => <Tela className="tela-vs">{children}</Tela>;

function telaDa(route: Route, user: User): ReactNode {
  switch (route.parts[0]) {
    case undefined:
      return <Home user={user} />;
    case "discover":
      return <Discover key={secaoDoDescobrir(route) || "tudo"} route={route} />;
    case "tv":
      return <TvAoVivo key="tv" route={route} />;
    case "search":
      return <Search route={route} />;
    case "library":
      return <Library />;
    case "streaming":
      return <Streaming route={route} />;
    case "ajustes":
      return <Ajustes user={user} />;
    case "assinatura":
      return <Assinatura user={user} />;
    case "addons":
      return administra(user) ? <Miolo><Addons /></Miolo> : <Restrito texto="Os add-ons são cuidados pela administração: todo o conteúdo já está nas abas Filmes, Séries e TV ao vivo." />;
    case "settings":
      return <Miolo><SettingsPage route={route} /></Miolo>;
    case "console":
      return administra(user) ? <Miolo><Console /></Miolo> : <Restrito texto="O console da API fica com a administração." />;
    case "admin":
      return user.role === "admin" ? <Miolo><Admin /></Miolo> : <Restrito texto="Só administradores abrem esta tela." />;
    case "superadmin":
      return user.superAdmin ? <Miolo><SuperAdmin /></Miolo> : <Restrito texto="Só o super admin abre esta tela." />;
    case "messages":
      return user.role === "admin" ? (
        <Tela className="tela-mensagens">
          <Suspense fallback={<CuboCarregando texto="Abrindo as mensagens" />}>
            <Mensagens usuario={route.query.get("user")} eu={user} />
          </Suspense>
        </Tela>
      ) : <Restrito texto="As mensagens dos usuários ficam com os administradores. Para falar com o suporte, use o balão no topo." />;
    default:
      return (
        <Tela>
          <div className="tela-miolo">
            <div className="tela-vazio">
              <h2>Página não encontrada</h2>
              <p><a href="#/">Voltar ao início</a></p>
            </div>
          </div>
        </Tela>
      );
  }
}

/** As telas de catálogo terminam com o rodapé (e a cena de Natal, na época). */
const COM_RODAPE = new Set(["inicio", "discover", "library", "search"]);

/** A tela que sai deslizando enquanto a nova entra (troca de aba). */
interface Saida { chave: string; rota: Route; dir: Direcao; y: number }
/** Quanto dura o deslize (o mesmo das animações em transicao.css). */
const DESLIZE_MS = 440;
/** O player saindo por cima do catálogo (styles/transicao.css). */
const FECHAR_PLAYER_MS = 420;

export default function App() {
  const [user, setUser] = useState<User | null>(currentUser);
  const route = useRoute();
  const clima = useClima();
  const climaPausado = useClimaPausado();
  const [notice, setNotice] = useState<string | null>(null);

  // Sem assinatura em dia (com a cobrança ligada), o app dá lugar à tela de planos.
  const bloqueio = useBloqueio(user?.id);

  useEffect(() => onAuthChange(setUser), []);
  useEffect(() => {
    if (user) {
      void carregarBiblioteca(true);
      void carregarPerfis().catch(() => undefined);
    } else esquecerBiblioteca();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const n = sessionStorage.getItem("vision.notice");
    if (n && user) {
      sessionStorage.removeItem("vision.notice");
      setNotice(n);
    }
  }, [user]);
  // Já entrou: o endereço do login volta para o início.
  useEffect(() => {
    if (user && route.parts[0] === "login") replaceRoute("/");
  }, [user, route.parts]);

  // A ficha e o player abrem por cima da tela de onde vieram (ela fica parada atrás).
  const fundoRef = useRef<Route | null>(null);
  const porCima = sobrepoe(route.path);
  if (!porCima) fundoRef.current = route;
  const fundo = porCima ? fundoRef.current : route;
  const chaveTela = fundo ? fundo.parts[0] ?? "inicio" : "";

  // Troca de aba: a tela de antes continua montada (o mesmo elemento, sem
  // recarregar nada) e sai deslizando para um lado enquanto a nova entra pelo
  // outro, como páginas lado a lado. Só transform: roda no compositor.
  const ultima = useRef<{ chave: string; rota: Route } | null>(null);
  const [vista, setVista] = useState(chaveTela);
  const [saida, setSaida] = useState<Saida | null>(null);
  if (vista !== chaveTela) {
    setVista(chaveTela);
    const antes = ultima.current;
    const dir = direcaoPendente();
    setSaida(antes && antes.chave && chaveTela && dir && !poucoMovimento()
      ? { chave: antes.chave, rota: antes.rota, dir, y: rolagemDaTelaAnterior() }
      : null);
  }
  useLayoutEffect(() => {
    if (fundo) ultima.current = { chave: chaveTela, rota: fundo };
  });
  useLayoutEffect(() => {
    if (chaveTela) telaTrocou();
  }, [chaveTela]);
  useEffect(() => {
    if (!saida) return;
    const t = window.setTimeout(() => setSaida(null), DESLIZE_MS + 40);
    return () => window.clearTimeout(t);
  }, [saida]);

  // O player fechando: fica mais um instante por cima do catálogo, saindo. Com o
  // vídeo seguindo na janela flutuante, ele encolhe para o canto onde ela fica.
  const noPlayerAgora = route.parts[0] === "player";
  useClasseDaPagina("player-aberto", noPlayerAgora && !!user && !bloqueio);
  // As telas com o menu do celular (deitado, ele fica na lateral e o conteúdo começa depois dele).
  useClasseDaPagina("com-menu", !!user && !bloqueio && !["conectar-tv", "instalar", "login"].includes(route.parts[0] ?? ""));
  const [playerNaTela, setPlayerNaTela] = useState(noPlayerAgora);
  const [aberturasDoPlayer, setAberturasDoPlayer] = useState(0);
  const [fechandoPlayer, setFechandoPlayer] = useState<"" | "leve" | "janela">("");
  // Com a janela aberta, o player segue montado, escondido, até ela fechar.
  const [naJanela, setNaJanela] = useState(false);
  if (playerNaTela !== noPlayerAgora) {
    setPlayerNaTela(noPlayerAgora);
    if (noPlayerAgora) {
      // Voltando da janela é o mesmo player, do ponto em que está.
      if (!naJanela) setAberturasDoPlayer((n) => n + 1);
      setNaJanela(false);
      setFechandoPlayer("");
    } else {
      const janela = janelaAberta();
      setNaJanela(janela);
      if (!poucoMovimento()) setFechandoPlayer(janela ? "janela" : "leve");
    }
  }
  useEffect(() => {
    const f = (e: Event) => {
      if (noPlayer()) return;
      if ((e as CustomEvent<{ continuar: boolean }>).detail.continuar) navigate("/player");
      else setNaJanela(false);
    };
    window.addEventListener(EVENTO_JANELA_FECHOU, f);
    return () => window.removeEventListener(EVENTO_JANELA_FECHOU, f);
  }, []);
  useEffect(() => {
    if (!fechandoPlayer) return;
    const t = window.setTimeout(() => setFechandoPlayer(""), FECHAR_PLAYER_MS);
    return () => window.clearTimeout(t);
  }, [fechandoPlayer]);

  // Conectar uma TV (/tv, ou o QR code dela): sem conta, entra antes e volta para cá.
  const conectandoTv = route.parts[0] === "conectar-tv";
  if (route.parts[0] === "instalar") return <Suspense fallback={null}><NaTv /></Suspense>;
  if (!user) {
    return route.parts[0] === "login" || conectandoTv || ehApp() ? <Login /> : <Landing />;
  }
  if (conectandoTv) return <Suspense fallback={null}><ConectarTv /></Suspense>;
  if (route.parts[0] === "login") return null;
  if (bloqueio) {
    return (
      <div className="app-vision">
        <TelaBloqueio user={user} assinatura={bloqueio.subscription} />
        <RaizChat />
        <RaizDialogos />
        <FaixaEntrouComo user={user} />
        <AvisoConexao />
      </div>
    );
  }

  const secao = fundo ? secaoDa(fundo) : null;

  return (
    <ContextoCasca.Provider value={{ secao, user }}>
      <div className={`app-vision vidro${noPlayerAgora ? " no-player" : ""}`}>
        <FundoAmbiente vidro={secao === "ajustes" || secao === "addons"} />
        {/* A barra do topo fica parada: só a pílula desliza até a aba nova. */}
        {fundo && <BarraTopo secao={secao} user={user} />}
        {fundo ? [
          saida && (
            <div key={saida.chave} className={`tela-raiz tela-saindo para-${saida.dir}`} aria-hidden="true" inert
              style={{ "--rolagem": `${-saida.y}px` } as React.CSSProperties}>
              <ContextoSaindo.Provider value={true}>{telaDa(saida.rota, user)}</ContextoSaindo.Provider>
              {COM_RODAPE.has(saida.chave) && <Rodape />}
            </div>
          ),
          <div key={chaveTela} className={`tela-raiz${saida ? ` tela-entrando para-${saida.dir}` : ""}`}>
            <ContextoSaindo.Provider value={false}>{telaDa(fundo, user)}</ContextoSaindo.Provider>
            {COM_RODAPE.has(chaveTela) && <Rodape />}
          </div>,
        ] : <div className="tela-raiz tela-raiz-vazia" />}
        {route.parts[0] === "detail" && <Detail key={route.parts.join("/")} route={route} />}
        {(noPlayerAgora || fechandoPlayer || naJanela) && (
          <div key={aberturasDoPlayer} className={`player-casca${noPlayerAgora ? "" : ` player-fechando ${fechandoPlayer || "na-janela"}`}`} inert={!noPlayerAgora || undefined}>
            <Player />
          </div>
        )}
        {!noPlayerAgora && <NavegacaoMobile secao={secao} route={fundo ?? route} />}
        <RaizChat />
        <RaizNaTv />
        <Toast message={notice} onDone={() => setNotice(null)} />
        <RaizDialogos />
        <EscolhaPerfil key={user.id} />
        <Onboarding key={`onb-${user.id}`} user={user} />
        <FaixaEntrouComo user={user} />
        {!noPlayerAgora && <AvisoConexao />}
        {!noPlayerAgora && <BotaoTopo />}
        {clima && !noPlayerAgora && <Ambiente clima={clima} pausado={climaPausado} />}
      </div>
    </ContextoCasca.Provider>
  );
}

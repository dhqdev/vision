import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { contaDoAdmin, currentUser, onAuthChange, voltarParaAdmin } from "./api";
import { RaizChat } from "./chat/RaizChat";
import { PreviaCartao } from "./components/Cartoes";
import { CuboCarregando } from "./components/Carregando";
import { MiniRadio } from "./components/MiniRadio";
import { AvisoConexao } from "./components/shell/Conexao";
import { BotaoTopo, FundoAmbiente } from "./components/shell/Fundo";
import { Rodape } from "./components/shell/Rodape";
import { administra, NavegacaoMobile } from "./components/shell/Navegacao";
import { secaoDa } from "./components/shell/secao";
import { ContextoCasca, Tela } from "./components/shell/Tela";
import { telaTrocou } from "./components/tela";
import { Toast } from "./components/ui";
import { Ambiente } from "./epoca/Ambiente";
import { useClima } from "./epoca/efeitos";
import { carregarBiblioteca, esquecerBiblioteca } from "./lib/biblioteca";
import { EscolhaPerfil } from "./perfis/EscolhaPerfil";
import { Onboarding } from "./onboarding/Onboarding";
import { carregarPerfis } from "./perfis/perfis";
import Addons from "./pages/Addons";
import Admin from "./pages/Admin";
import AoVivo from "./pages/AoVivo";
import Ajustes from "./pages/Ajustes";
import Streaming from "./pages/Streaming";
import Console from "./pages/Console";
import Detail from "./pages/Detail";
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
import { replaceRoute, sobrepoe, useRoute, type Route } from "./router";
import type { User } from "./types";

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
      return <Discover route={route} />;
    case "tv":
      return <TvAoVivo key="tv" route={route} />;
    case "radio":
      return <AoVivo key="radio" route={route} secao="radio" />;
    case "search":
      return <Search route={route} />;
    case "library":
      return <Library />;
    case "streaming":
      return <Streaming route={route} />;
    case "ajustes":
      return <Ajustes user={user} />;
    case "addons":
      return administra(user) ? <Miolo><Addons /></Miolo> : <Restrito texto="Os add-ons são cuidados pela administração: todo o conteúdo já está nas abas Filmes, Séries, Anime, TV ao vivo e Rádio." />;
    case "settings":
      return <Miolo><SettingsPage /></Miolo>;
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

export default function App() {
  const [user, setUser] = useState<User | null>(currentUser);
  const route = useRoute();
  const clima = useClima();
  const [notice, setNotice] = useState<string | null>(null);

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

  useLayoutEffect(() => {
    if (chaveTela) telaTrocou();
  }, [chaveTela]);

  if (!user) {
    return route.parts[0] === "login" || ehApp() ? <Login /> : <Landing />;
  }
  if (route.parts[0] === "login") return null;

  const noPlayer = route.parts[0] === "player";
  const secao = fundo ? secaoDa(fundo) : null;

  return (
    <ContextoCasca.Provider value={{ secao, user }}>
      <div className={`app-vision${noPlayer ? " no-player" : ""}`}>
        <FundoAmbiente />
        {fundo ? (
          <div key={chaveTela} className="tela-raiz">
            {telaDa(fundo, user)}
            {COM_RODAPE.has(chaveTela) && <Rodape />}
          </div>
        ) : <div className="tela-raiz tela-raiz-vazia" />}
        {route.parts[0] === "detail" && <Detail key={route.parts.join("/")} route={route} />}
        {noPlayer && <Player />}
        {!noPlayer && <NavegacaoMobile secao={secao} route={fundo ?? route} />}
        <MiniRadio escondido={fundo?.parts[0] === "radio"} />
        <PreviaCartao />
        <RaizChat />
        <Toast message={notice} onDone={() => setNotice(null)} />
        <EscolhaPerfil key={user.id} />
        <Onboarding key={`onb-${user.id}`} user={user} />
        <FaixaEntrouComo user={user} />
        {!noPlayer && <AvisoConexao />}
        {!noPlayer && <BotaoTopo />}
        {clima && !noPlayer && <Ambiente clima={clima} />}
      </div>
    </ContextoCasca.Provider>
  );
}

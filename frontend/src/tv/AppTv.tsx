/**
 * O Vision na TV: o menu lateral e a tela da vez. A ficha, o player e a TV ao
 * vivo são os mesmos do site, com o desenho da TV (styles/tv*.css); o Início,
 * os catálogos, a busca e a Minha lista são telas próprias daqui.
 */
import { useClasseDaPagina } from "../components/tela";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { currentUser, onAuthChange } from "../api";
import { useBloqueio } from "../assinatura/estado";
import { TelaBloqueio } from "../assinatura/TelaBloqueio";
import { RaizChat } from "../chat/RaizChat";
import { RaizDialogos } from "../components/Dialogo";
import { AvisoConexao } from "../components/shell/Conexao";
import { secaoDa } from "../components/shell/secao";
import { ContextoCasca } from "../components/shell/Tela";
import { carregarBiblioteca, esquecerBiblioteca } from "../lib/biblioteca";
import Detail from "../pages/Detail";
import Player from "../pages/Player";
import TvAoVivo from "../pages/TvAoVivo";
import { EscolhaPerfil } from "../perfis/EscolhaPerfil";
import { carregarPerfis } from "../perfis/perfis";
import { navigate, replaceRoute, sobrepoe, useRoute, type Route } from "../router";
import type { User } from "../types";
import { adiantarTelas } from "./adiantar";
import { AjustesTv } from "./AjustesTv";
import { BuscaTv } from "./BuscaTv";
import { CatalogoTv } from "./CatalogoTv";
import { ClimaTv } from "./ClimaTv";
import { EntrarTv } from "./EntrarTv";
import { InicioTv } from "./InicioTv";
import { ListaTv } from "./ListaTv";
import { MenuTv } from "./MenuTv";
import { medirMovimento } from "./movimento";
import { Palco } from "./Palco";
import { ligarRemoto } from "./remoto";
import { StreamingTv } from "./StreamingTv";

function telaDa(route: Route, user: User): ReactNode {
  switch (route.parts[0]) {
    case undefined: return <InicioTv />;
    case "discover": return <CatalogoTv route={route} />;
    case "tv": return <TvAoVivo route={route} />;
    case "search": return <BuscaTv route={route} />;
    case "library": return <ListaTv />;
    case "streaming": return <StreamingTv key={route.parts[1]} route={route} />;
    case "ajustes": case "settings": case "assinatura": return <AjustesTv user={user} />;
    default:
      return (
        <div className="tv-tela tv-vazia">
          <h1>Esta tela abre no celular ou no computador</h1>
          <p>O painel, as mensagens e os add-ons ficam no site do Vision.</p>
          <button type="button" className="tv-botao principal" onClick={() => navigate("/")}>Voltar ao início</button>
        </div>
      );
  }
}

export function AppTv() {
  const [user, setUser] = useState<User | null>(currentUser);
  const route = useRoute();
  const bloqueio = useBloqueio(user?.id);
  useEffect(() => onAuthChange(setUser), []);
  useEffect(() => {
    if (user) {
      void carregarBiblioteca(true);
      void carregarPerfis().catch(() => undefined);
    } else esquecerBiblioteca();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (user && route.parts[0] === "login") replaceRoute("/"); }, [user, route.parts]);
  // Com a tela parada, as outras do menu já vão chegando.
  useEffect(() => (user && !bloqueio ? adiantarTelas() : undefined), [user?.id, !!bloqueio]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (user && !bloqueio ? medirMovimento() : undefined), [user?.id, !!bloqueio]); // eslint-disable-line react-hooks/exhaustive-deps

  // O celular da mesma conta acha esta TV e manda para ela o que está assistindo.
  useEffect(() => (user && !bloqueio ? ligarRemoto() : undefined), [user?.id, !!bloqueio]); // eslint-disable-line react-hooks/exhaustive-deps

  // A ficha e o player abrem por cima da tela de onde vieram, que fica como estava.
  const fundoRef = useRef<Route | null>(null);
  const porCima = sobrepoe(route.path);
  if (!porCima) fundoRef.current = route;
  const fundo = porCima ? fundoRef.current : route;

  const noPlayer = route.parts[0] === "player";
  useClasseDaPagina("player-aberto", noPlayer && !!user && !bloqueio);

  if (!user) return <EntrarTv />;
  if (route.parts[0] === "login") return null;
  if (bloqueio) {
    return (
      <div className="app-vision app-tv">
        <TelaBloqueio user={user} assinatura={bloqueio.subscription} />
        <RaizChat />
        <RaizDialogos />
        <AvisoConexao />
      </div>
    );
  }
  const secao = fundo ? secaoDa(fundo) : null;
  return (
    <ContextoCasca.Provider value={{ secao, user }}>
      <div className="app-vision app-tv">
        {fundo && <Palco rota={fundo} user={user} telaDa={telaDa} coberto={porCima} />}
        {fundo && <MenuTv rota={fundo} user={user} coberto={porCima} />}
        {route.parts[0] === "detail" && <Detail key={route.parts.join("/")} route={route} />}
        {noPlayer && <div className="player-casca"><Player /></div>}
        {/* Nada se mexe por cima de um vídeo, nem atrás da ficha. */}
        {!noPlayer && route.parts[0] !== "tv" && <ClimaTv coberto={route.parts[0] === "detail"} ceu={!route.parts[0] || (route.parts[0] === "discover" && !route.query.get("catalog"))} />}
        <RaizChat />
        <RaizDialogos />
        {/* Um filme mandado do celular abre mesmo com a escolha de perfil na tela; ela volta depois dele. */}
        {!noPlayer && <EscolhaPerfil key={user.id} />}
        {!noPlayer && <AvisoConexao />}
      </div>
    </ContextoCasca.Provider>
  );
}

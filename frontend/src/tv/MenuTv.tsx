/**
 * O menu lateral da TV: só os ícones, colado na esquerda; com o controle nele,
 * abre com os nomes por cima da tela. Escolhida a tela, o foco vai para ela e o
 * menu fecha. Com a ficha ou o player por cima (`coberto`), ele espera escondido.
 */
import { useState, type ReactNode } from "react";
import { IconeAjustes, IconeAoVivo, IconeBusca, IconeFilmes, IconeInicio, IconeLista, IconeSeries } from "../components/Icones";
import { Avatar } from "../components/shell/Navegacao";
import { secaoDoDescobrir } from "../components/shell/secao";
import { temSecao, useSecoes } from "../lib/secoes";
import { abrirPerfis, ativo } from "../perfis/perfis";
import type { Route } from "../router";
import type { User } from "../types";
import { EnfeitadoTv } from "./ClimaTv";
import { irPara } from "./controle";

const IconeAnime = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M12 3c2.6 2.2 4 5.2 4 9s-1.4 6.8-4 9M3.6 9.2h7.2M3.6 14.8h7.2" /><circle cx="15.4" cy="12" r="0.6" />
  </svg>
);

interface Item { id: string; rota: string; nome: string; icone: ReactNode; precisa?: string }
const ITENS: Item[] = [
  { id: "busca", rota: "/search", nome: "Buscar", icone: <IconeBusca /> },
  { id: "inicio", rota: "/", nome: "Início", icone: <IconeInicio /> },
  { id: "movie", rota: "/discover?section=movie", nome: "Filmes", icone: <IconeFilmes />, precisa: "movie" },
  { id: "series", rota: "/discover?section=series", nome: "Séries", icone: <IconeSeries />, precisa: "series" },
  { id: "anime", rota: "/discover?section=anime", nome: "Anime", icone: <IconeAnime />, precisa: "anime" },
  { id: "tv", rota: "/tv", nome: "TV ao vivo", icone: <IconeAoVivo />, precisa: "tv" },
  { id: "lista", rota: "/library", nome: "Minha lista", icone: <IconeLista /> },
  { id: "ajustes", rota: "/ajustes", nome: "Ajustes", icone: <IconeAjustes /> },
];

/** O item aceso para a rota da tela. */
function aceso(r: Route | null): string {
  switch (r?.parts[0]) {
    case undefined: case "streaming": return "inicio";
    case "discover": return secaoDoDescobrir(r) || "movie";
    case "search": return "busca";
    case "tv": return "tv";
    case "library": return "lista";
    default: return "ajustes";
  }
}

export function MenuTv({ rota, user, coberto }: { rota: Route | null; user: User; coberto: boolean }) {
  const secoes = useSecoes();
  const [aberto, setAberto] = useState(false);
  const qual = aceso(rota);
  const perfil = ativo();
  return (
    <aside className={`menu-tv${aberto ? " aberto" : ""}${coberto ? " por-baixo" : ""}`} aria-label="Menu" inert={coberto || undefined}
      onFocus={() => setAberto(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAberto(false); }}>
      <nav data-tv-coluna="" data-tv-baixo="" data-tv-cima="">
        <button type="button" className="menu-tv-perfil" onClick={() => abrirPerfis("escolher")} aria-label={`Perfil ${perfil.name}. Trocar de perfil`}>
          <span className="menu-tv-icone"><EnfeitadoTv tamanho={66}><Avatar user={user} tamanho={66} /></EnfeitadoTv></span>
          <span className="menu-tv-nome"><b>{perfil.name || user.name || "Perfil"}</b><small>Trocar de perfil</small></span>
        </button>
        {ITENS.filter((i) => !i.precisa || temSecao(secoes, i.precisa)).map((i) => (
          <button key={i.id} type="button" className={`menu-tv-item${qual === i.id ? " aceso" : ""}`} aria-current={qual === i.id ? "page" : undefined} onClick={() => irPara(i.rota)}>
            <span className="menu-tv-icone">{i.icone}</span>
            <span className="menu-tv-nome">{i.nome}</span>
          </button>
        ))}
      </nav>
    </aside>
  );
}

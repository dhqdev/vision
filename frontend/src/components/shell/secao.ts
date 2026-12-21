/** Qual aba da navegação está acesa para uma rota do Vision. */
import type { Route } from "../../router";

export type Secao = "inicio" | "filmes" | "series" | "anime" | "tv" | "radio" | "lista" | "busca" | "addons" | "ajustes" | null;

/** A seção do catálogo (movie, series, anime) que a tela Descobrir mostra. */
export function secaoDoDescobrir(route: Route): "movie" | "series" | "anime" | "" {
  const s = route.query.get("section") ?? "";
  if (s === "movie" || s === "series" || s === "anime") return s;
  const tipo = route.query.get("type") ?? "";
  const cat = route.query.get("catalog") ?? "";
  if (tipo === "anime") return "anime";
  if (tipo === "series" || cat.split("/")[1] === "series") return "series";
  if (tipo === "movie" || cat.split("/")[1] === "movie") return "movie";
  return "";
}

export function secaoDa(route: Route): Secao {
  switch (route.parts[0]) {
    case undefined:
    case "streaming":
      return "inicio";
    case "discover": {
      const s = secaoDoDescobrir(route);
      // O Anime fica dentro de Séries (um atalho na barra de gêneros).
      return s === "series" || s === "anime" ? "series" : "filmes";
    }
    case "tv":
      return "tv";
    case "radio":
      return "radio";
    case "library":
      return "lista";
    case "search":
      return "busca";
    case "addons":
      return "addons";
    case "ajustes":
    case "settings":
    case "admin":
    case "superadmin":
    case "console":
    case "messages":
      return "ajustes";
    default:
      return null;
  }
}

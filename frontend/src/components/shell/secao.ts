/** Qual aba da navegação está acesa para uma rota do Vision. */
import type { Route } from "../../router";

export type Secao = "inicio" | "filmes" | "series" | "lista" | "addons" | "ajustes" | null;

export function secaoDa(route: Route): Secao {
  switch (route.parts[0]) {
    case undefined:
      return "inicio";
    case "discover": {
      const tipo = route.query.get("type") ?? "";
      const cat = route.query.get("catalog") ?? "";
      if (tipo === "series" || cat.split("/")[1] === "series") return "series";
      return "filmes";
    }
    case "library":
      return "lista";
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

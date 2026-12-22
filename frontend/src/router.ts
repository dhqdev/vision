// A tiny hash router: #/path?query. Hash routing works behind any static
// server without rewrite rules.
import { useEffect, useState } from "react";

export interface Route {
  path: string;
  parts: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [p, q = ""] = raw.split("?");
  const path = p || "/";
  return { path, parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
}

/** Telas que abrem por cima da anterior (a ficha e o player): a de baixo fica onde estava. */
export const sobrepoe = (path: string) => path.startsWith("/detail/") || path === "/player" || path.startsWith("/player/");

/* Posição de cada entrada no histórico do app, para o "voltar" saber se há para onde voltar. */
let indice = 0;
function marcarEntrada() {
  const st = window.history.state as { vsIdx?: number } | null;
  if (typeof st?.vsIdx === "number") {
    indice = st.vsIdx;
    return;
  }
  indice = indice + 1;
  window.history.replaceState({ ...(st ?? {}), vsIdx: indice }, "");
}
if (typeof window !== "undefined") {
  const st = window.history.state as { vsIdx?: number } | null;
  if (typeof st?.vsIdx === "number") indice = st.vsIdx;
  else window.history.replaceState({ ...(st ?? {}), vsIdx: 0 }, "");
  window.addEventListener("hashchange", marcarEntrada);
}

/** Onde a página estava rolada antes da última troca de tela (a tela que sai desliza dali). */
let rolagemAntes = 0;
export const rolagemDaTelaAnterior = () => rolagemAntes;

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    let antes = parse().path;
    const on = () => {
      const novo = parse();
      // Abrir ou fechar a ficha (ou o player) não leva a tela de baixo para o topo.
      if (novo.path !== antes && !sobrepoe(novo.path) && !sobrepoe(antes)) {
        rolagemAntes = window.scrollY;
        window.scrollTo(0, 0);
      }
      antes = novo.path;
      setRoute(novo);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export function navigate(to: string) {
  window.location.hash = to.startsWith("#") ? to : "#" + to;
}

/** Troca a rota sem criar uma entrada nova no histórico (filtros, episódio escolhido). */
export function replaceRoute(to: string) {
  const h = to.startsWith("#") ? to : "#" + to;
  if (window.location.hash === h) return;
  window.location.replace(h);
}

/** Volta uma tela; se o app abriu direto aqui (link), vai para `fallback`. */
export function goBack(fallback = "/") {
  if (indice > 0) window.history.back();
  else replaceRoute(fallback);
}

export function href(...segments: (string | number)[]): string {
  return "#/" + segments.map((s) => encodeURIComponent(String(s))).join("/");
}

export function withQuery(path: string, params: Record<string, string | number | boolean | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== false) q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

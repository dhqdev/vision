/**
 * O lugar das telas do menu. Trocando de tela, a de antes fica mais um instante e uma passa pela outra
 * (styles/tv-movimento.css): descendo no menu a nova vem de baixo, subindo vem de cima, e o que abre de dentro
 * de uma tela (um gênero, um streaming) vem do fundo. Com a ficha ou o player por cima, a tela espera escondida
 * e volta como estava, sem ser desenhada de novo.
 */
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { secaoDoDescobrir } from "../components/shell/secao";
import type { Route } from "../router";
import type { User } from "../types";
import { movimento } from "./movimento";

type Vinda = "" | "baixo" | "cima" | "dentro" | "fora";
interface NoPalco { chave: string; rota: Route }

/** Enquanto for a mesma chave, é a mesma tela: só muda o que ela mostra (as letras da busca, um filtro). */
function chaveDa(r: Route): string {
  const [parte, id] = r.parts;
  if (parte === "discover") return `discover/${secaoDoDescobrir(r) || "movie"}/${r.query.get("catalog") ?? ""}`;
  return parte === "streaming" ? `streaming/${id}` : parte ?? "inicio";
}

/** A ordem do menu (MenuTv.tsx). */
const ORDEM = ["search", "inicio", "discover/movie/", "discover/series/", "discover/anime/", "tv", "library"];
const deDentro = (chave: string) => /^streaming\/|^discover\/\w+\/./.test(chave);
function vindaDe(de: string, para: string): Vinda {
  if (deDentro(de) !== deDentro(para)) return deDentro(para) ? "dentro" : "fora";
  const lugar = (c: string) => { const i = ORDEM.indexOf(c); return i < 0 ? ORDEM.length : i; };
  return lugar(para) < lugar(de) ? "cima" : "baixo";
}

/** A TV ao vivo tem vídeo: na LG ele passa por um buraco da página, e tem de sair na hora. */
const semPassagem = (chave: string) => chave === "tv";
/** Quanto a tela de antes fica. */
const JUNTAS_MS = 420;

interface PropsDaTela { rota: Route; user: User; telaDa: (r: Route, u: User) => ReactNode }
const Tela = memo(function Tela({ rota, user, telaDa }: PropsDaTela) { return <>{telaDa(rota, user)}</>; });

export function Palco({ rota, user, telaDa, coberto }: PropsDaTela & { coberto: boolean }) {
  const [palco, setPalco] = useState<{ atual: NoPalco; antes: NoPalco | null; vinda: Vinda }>(() => ({ atual: { chave: chaveDa(rota), rota }, antes: null, vinda: "" }));
  /** A tela da vez estava à vista: uma escondida atrás da ficha não tem de onde sair. */
  const aVista = useRef(!coberto);
  useEffect(() => { aVista.current = !coberto; }, [coberto]);
  let p = palco;
  if (p.atual.rota !== rota) {
    const chave = chaveDa(rota), a = p.atual;
    if (chave !== a.chave) p = { atual: { chave, rota }, antes: movimento() === "completo" && aVista.current && !semPassagem(a.chave) ? a : null, vinda: semPassagem(chave) ? "" : vindaDe(a.chave, chave) };
    // Voltar da ficha traz a mesma rota outra vez: a tela continua com a que tinha.
    else if (a.rota.path !== rota.path || String(a.rota.query) !== String(rota.query)) p = { ...p, atual: { chave, rota } };
    if (p !== palco) setPalco(p);
  }
  const { atual, antes, vinda } = p;
  useEffect(() => {
    if (!antes) return;
    const t = window.setTimeout(() => setPalco((x) => (x.antes === antes ? { ...x, antes: null } : x)), JUNTAS_MS);
    return () => window.clearTimeout(t);
  }, [antes]);
  return (
    <>
      <div key={atual.chave} className={`tela-raiz${vinda ? ` chega vem-${vinda}` : ""}${coberto ? " por-baixo" : ""}`} inert={coberto || undefined}><Tela rota={atual.rota} user={user} telaDa={telaDa} /></div>
      {antes && antes.chave !== atual.chave && <div key={antes.chave} className={`tela-raiz sai sai-${vinda}`} inert aria-hidden="true"><Tela rota={antes.rota} user={user} telaDa={telaDa} /></div>}
    </>
  );
}

/**
 * Os enfeites das datas nesta TV: com movimento, parados ou desligados (Ajustes ›
 * Enfeites), e quanto movimento ela aguenta (ClimaTv.tsx mede e guarda aqui).
 * A data da vez é a mesma do site (epoca/epocas.ts).
 */
import { useSyncExternalStore } from "react";
import { efeitosLigados, ligarEfeitos, useClima, useEfeitosLigados, type Clima } from "../epoca/efeitos";
import { poucoMovimento } from "../components/tela";

export type ModoDosEnfeites = "mexe" | "parado" | "nao";
/** 0: só os enfeites parados; 1: poucas peças caindo; 2: todas. */
export type Folego = 0 | 1 | 2;

const CHAVE_MODO = "vision.enfeites-tv";
const CHAVE_FOLEGO = "vision.enfeites-tv.folego";
const ler = (chave: string) => { try { return localStorage.getItem(chave); } catch { return null; } };
const gravar = (chave: string, v: string | null) => { try { if (v === null) localStorage.removeItem(chave); else localStorage.setItem(chave, v); } catch { /* sem espaço: vale até fechar */ } };

/** O que já se sabe desta TV vale para esta versão do app: numa nova, ela é medida outra vez. */
function folegoGuardado(): Folego | null {
  const [versao, n] = (ler(CHAVE_FOLEGO) ?? "").split(":");
  return versao === __APP_VERSION__ && /^[012]$/.test(n) ? (Number(n) as Folego) : null;
}

const lenta = () => document.documentElement.classList.contains("tv-lenta");
let parado = ler(CHAVE_MODO) === "parado";
let folego: Folego | null = folegoGuardado();
/** Já foi medida: não precisa medir de novo a cada vez que os enfeites voltam. */
let medida = folego !== null;

const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

const folegoAgora = (): Folego => (parado || poucoMovimento() ? 0 : folego ?? (lenta() ? 1 : 2));

export const jaMedida = () => medida;
/** O resultado da medida. */
export function guardarFolego(n: Folego) {
  folego = n;
  medida = true;
  gravar(CHAVE_FOLEGO, `${__APP_VERSION__}:${n}`);
  avisar();
}

const modoAgora = (): ModoDosEnfeites => (!efeitosLigados() ? "nao" : parado ? "parado" : "mexe");
/** Escolher "Com movimento" mede a TV de novo. */
export function escolherModo(m: ModoDosEnfeites) {
  parado = m === "parado";
  gravar(CHAVE_MODO, parado ? "parado" : null);
  if (m === "mexe") { folego = null; medida = false; gravar(CHAVE_FOLEGO, null); }
  ligarEfeitos(m !== "nao");
  avisar();
}

export function useModoDosEnfeites(): ModoDosEnfeites {
  useEfeitosLigados();
  return useSyncExternalStore(assinar, modoAgora);
}
/** A data da vez e quanto movimento os enfeites podem ter. */
export function useEnfeitesTv(): { clima: Clima | null; folego: Folego } {
  return { clima: useClima(), folego: useSyncExternalStore(assinar, folegoAgora) };
}

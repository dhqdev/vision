/**
 * Quanto as telas da TV se mexem. A folha styles/tv-movimento.css segue a classe no <html>:
 *  - completo: a imagem do cartão cresce até virar a ficha, e uma tela do menu passa pela outra;
 *  - leve (tv-leve): a TV antiga ou fraca, com as mesmas passagens e menos coisas se mexendo juntas;
 *  - nenhum (tv-parada): só troca.
 *
 * Nas primeiras vezes em que a tela anda, os quadros são contados. A TV que não acompanha desce um degrau, e
 * isso vale para esta versão do app: numa nova, ela é medida outra vez. A escolha fica em Ajustes › Aparência.
 */
import { useSyncExternalStore } from "react";
import { poucoMovimento } from "../components/tela";

export type Movimento = "completo" | "leve" | "nenhum";
export type EscolhaDeMovimento = "auto" | "leve" | "nenhum";

const CHAVE = "vision.movimento-tv";
const CHAVE_MEDIDA = "vision.movimento-tv.medida";
const ler = (chave: string) => { try { return localStorage.getItem(chave) ?? ""; } catch { return ""; } };
const gravar = (chave: string, v: string) => { try { if (v) localStorage.setItem(chave, v); else localStorage.removeItem(chave); } catch { /* sem espaço: vale até fechar */ } };

const DEGRAUS: readonly Movimento[] = ["completo", "leve", "nenhum"];
const guardada = ler(CHAVE);
let escolha: EscolhaDeMovimento = guardada === "leve" || guardada === "nenhum" ? guardada : "auto";
/** O que esta TV mostrou que aguenta. */
let medido: Movimento | null = (() => {
  const [versao, nivel] = ler(CHAVE_MEDIDA).split(":");
  return versao === __APP_VERSION__ ? DEGRAUS.find((d) => d === nivel) ?? null : null;
})();

const raiz = () => document.documentElement.classList;
export function movimento(): Movimento {
  if (escolha === "nenhum" || poucoMovimento()) return "nenhum";
  const aguenta = medido ?? (raiz().contains("tv-lenta") ? "leve" : "completo");
  return escolha === "leve" && aguenta === "completo" ? "leve" : aguenta;
}

const ouvintes = new Set<() => void>();
/** Põe na página a classe do movimento da vez. Vale desde antes de a primeira tela abrir (telas.tsx). */
export function aplicarMovimento() {
  const m = movimento();
  raiz().toggle("tv-leve", m === "leve");
  raiz().toggle("tv-parada", m === "nenhum");
  ouvintes.forEach((f) => f());
}

export function escolherMovimento(e: EscolhaDeMovimento) {
  escolha = e;
  gravar(CHAVE, e === "auto" ? "" : e);
  if (e === "auto") { medido = null; gravar(CHAVE_MEDIDA, ""); } // mede de novo
  aplicarMovimento();
}
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const useEscolhaDeMovimento = () => useSyncExternalStore(assinar, () => escolha);
export const useMovimento = () => useSyncExternalStore(assinar, movimento);

/* ───────────── A TV acompanha? ───────────── */

/** Quantas vezes a tela anda antes da conta, por quanto tempo se olha cada uma, e o quadro (ms) que já é aos trancos. */
const VEZES = 8, JANELA = 260, TRAVADO = 46;
const meio = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const FIM = ["transitionend", "webkitTransitionEnd"] as const;

/** Conta os quadros de cada vez em que a tela anda, até saber. O AppTv liga com o app aberto; devolve como parar. */
export function medirMovimento(): () => void {
  if (medido || movimento() === "nenhum") return () => undefined;
  let vezes: number[] = [];
  let pedido = 0, conta = 0, andou = false;
  const parar = () => {
    cancelAnimationFrame(pedido);
    window.clearTimeout(conta);
    window.removeEventListener("keydown", tecla, true);
    FIM.forEach((n) => document.removeEventListener(n, acabou, true));
  };
  const saber = (quadro: number) => {
    vezes.push(quadro);
    if (vezes.length < VEZES) return;
    const travada = meio(vezes) >= TRAVADO, agora = movimento();
    vezes = [];
    medido = travada ? DEGRAUS[DEGRAUS.indexOf(agora) + 1] : agora;
    if (travada && medido !== "nenhum") { aplicarMovimento(); medido = null; return; } // no degrau de baixo, confere outra vez
    gravar(CHAVE_MEDIDA, `${__APP_VERSION__}:${medido}`);
    aplicarMovimento();
    parar();
  };
  const acabou = (e: Event) => { if (/transform/.test((e as TransitionEvent).propertyName)) andou = true; };
  function tecla() {
    cancelAnimationFrame(pedido);
    window.clearTimeout(conta);
    andou = false;
    if (document.hidden || document.querySelector("video")) return;
    const quadros: number[] = [];
    let antes = 0, fim = 0;
    const quadro = () => {
      const t = Date.now();
      if (antes) quadros.push(t - antes); else fim = t + JANELA;
      antes = t;
      if (t < fim) pedido = requestAnimationFrame(quadro);
    };
    // O primeiro quadro é o de montar o que mudou: a conta é do que vem depois dele. E só vale se algo andou mesmo.
    pedido = requestAnimationFrame(() => { pedido = requestAnimationFrame(quadro); });
    conta = window.setTimeout(() => { if (andou && quadros.length) saber(meio(quadros)); }, JANELA + 340);
  }
  window.addEventListener("keydown", tecla, true);
  FIM.forEach((n) => document.addEventListener(n, acabou, true));
  return parar;
}

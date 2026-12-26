/**
 * O controle remoto: as setas andam pela tela, OK abre, Voltar volta.
 *
 * As telas dizem como se anda nelas por atributos, sem medir nada:
 *   data-tv-linha     os filhos ficam lado a lado (uma fileira de capas, botões)
 *   data-tv-coluna    os filhos ficam um embaixo do outro (um menu, uma lista)
 *   data-tv-pilha     os filhos são linhas, umas embaixo das outras (as fileiras)
 *   data-tv-aberta    chegando ao fim daqui, o foco segue para o que vem depois
 *   data-tv-memoria   voltando à linha (ou coluna), o foco volta onde parou
 *   data-tv-cima, -baixo, -esquerda, -direita="seletor"
 *                     para onde ir quando se sai daqui naquele lado, da ponta (vazio: fica)
 *   data-tv-inicio    onde o foco começa quando a tela (ou a janela) abre
 *   data-tv-fora      o controle não entra aqui
 *   data-tv-parado    a tela se mexe sozinha: nada de rolar até o foco
 *   data-tv-setas     o elemento usa as setas dos lados para si (barra de tempo)
 *   data-tv-segura    segurar o OK abre as opções (evento tv:segurar)
 * O que não tem atributo anda pela posição na tela.
 *
 * O foco é o do navegador (element.focus) mais a classe dpad-focused, que é a
 * que o CSS da TV usa.
 */
import { goBack, navigate } from "../router";
import { esquecerLugares } from "./lugares";
import { apertar, definirVoltar, ehTv, marcaTv, pedirParaSair, pedirTeclado } from "./tv";

export type Direcao = "cima" | "baixo" | "esquerda" | "direita";

const FOCAVEIS = ["button", "a[href]", "input:not([type='hidden'])", "select", "textarea", "[role='button']", "[role='tab']", "[role='menuitem']", "[tabindex]:not([tabindex='-1'])"]
  .map((s) => `${s}:not([disabled]):not([aria-hidden='true'])`).join(",");
const JANELAS = "[role='dialog'],[role='alertdialog'],[aria-modal='true'],[data-tv-janela]";

let foco: HTMLElement | null = null;
export const focoAtual = () => foco;

const naPagina = (el: Element) => document.documentElement.contains(el); // TV antiga não tem isConnected

function visivel(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  if (el.closest("[aria-hidden='true'],[inert],[data-tv-fora]")) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.opacity !== "0" && s.pointerEvents !== "none";
}

/** Quão por cima da tela um elemento está: o maior z-index dele e dos pais. */
function altura(el: Element): number {
  let z = 0;
  for (let p: Element | null = el; p && p !== document.documentElement; p = p.parentElement) {
    const n = parseInt(getComputedStyle(p).zIndex, 10);
    if (n > z) z = n;
  }
  return z;
}

/** A janela que está por cima de tudo (um aviso, um painel, a ficha), se houver. */
export function janelaDeCima(): HTMLElement | null {
  let melhor: HTMLElement | null = null;
  let maior = -1;
  document.querySelectorAll<HTMLElement>(JANELAS).forEach((j) => {
    if (!j.getClientRects().length || j.closest("[inert],[data-tv-fora]") || getComputedStyle(j).visibility === "hidden") return;
    const z = altura(j);
    if (z >= maior) { maior = z; melhor = j; } // empate: a que veio depois
  });
  return melhor;
}

const area = (): HTMLElement => janelaDeCima() ?? document.body;
const focaveisEm = (raiz: ParentNode) => Array.from(raiz.querySelectorAll<HTMLElement>(FOCAVEIS));
const ehFocavel = (el: Element) => el.matches(FOCAVEIS);

/** O primeiro focável de um item (ele mesmo, ou o de dentro). */
function dentro(item: Element | null): HTMLElement | null {
  if (!item) return null;
  if (ehFocavel(item)) return visivel(item as HTMLElement) ? (item as HTMLElement) : null;
  const lista = focaveisEm(item);
  for (const el of lista) if (visivel(el)) return el;
  return null;
}

/* ───────────── Pôr o foco ───────────── */

const CAMPOS = ["text", "search", "email", "url", "tel", "password", "number", ""];
export function ehCampo(el: Element | null): el is HTMLInputElement {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && CAMPOS.indexOf((el as HTMLInputElement).type) >= 0;
}
/** O campo que a pessoa abriu com OK para digitar. */
let editando: HTMLElement | null = null;

interface OpcoesDeFoco { rolar?: boolean; suave?: boolean }

/** O React reescreve a classe de quem muda de estado (a pílula que o OK acabou de escolher) e levava a marca do foco junto: ela volta na hora. */
const guardaDaMarca = new MutationObserver(() => {
  if (foco && !foco.classList.contains("dpad-focused")) foco.classList.add("dpad-focused");
});

/** Leva o foco do controle para um elemento e traz ele para a vista. */
export function focar(el: HTMLElement | null, { rolar = true, suave = true }: OpcoesDeFoco = {}) {
  if (foco && foco !== el) foco.classList.remove("dpad-focused");
  foco = el;
  guardaDaMarca.disconnect();
  if (!el) return;
  el.classList.add("dpad-focused");
  guardaDaMarca.observe(el, { attributes: true, attributeFilter: ["class"] });
  // A fileira guarda onde parou: voltando a ela, o foco volta ao mesmo cartão.
  lembrar(el);
  if (ehCampo(el) && editando !== el) {
    // Só marca o campo: o teclado da TV abre no OK (senão ele tomava as setas ao passar por cima).
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== document.body && a !== el) a.blur();
    el.dispatchEvent(new CustomEvent("tv:foco", { bubbles: true }));
  } else if (document.activeElement !== el) el.focus({ preventScroll: true });
  if (rolar) trazer(el, suave);
}

const ultimos = new WeakMap<Element, Element>();
function lembrar(el: HTMLElement) {
  let filho: Element = el;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.hasAttribute("data-tv-linha") || p.hasAttribute("data-tv-coluna") || p.hasAttribute("data-tv-pilha")) ultimos.set(p, filho);
    filho = p;
  }
}

/* ───────────── Rolar até o foco ───────────── */

const rolaDeLado = (p: HTMLElement) => p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== "visible";
const rolaDeCima = (p: HTMLElement) => {
  if (p.scrollHeight <= p.clientHeight + 1) return false;
  const o = getComputedStyle(p).overflowY;
  return o === "auto" || o === "scroll" || p.hasAttribute("data-tv-rola");
};
/** O zoom do modo TV: as caixas podem vir na medida da tela, e o rolar é sempre na do desenho. */
const escala = (el: HTMLElement, r: DOMRect) => (el.offsetWidth ? r.width / el.offsetWidth : 1) || 1;

const lento = () => document.documentElement.classList.contains("tv-lenta");

function trazer(el: HTMLElement, suave: boolean) {
  if (el.closest("[data-tv-parado]")) return;
  const comportamento: ScrollBehavior = suave && !lento() ? "smooth" : "auto";
  let feitoDeLado = false;
  let feitoDeCima = false;
  // O bloco inteiro (a fileira com o título dela) precisa aparecer, não só o cartão.
  const bloco = el.closest<HTMLElement>("[data-tv-bloco], .fileira") ?? el;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p === document.body || p === document.documentElement) break;
    if (!feitoDeLado && rolaDeLado(p)) {
      feitoDeLado = true;
      const r = el.getBoundingClientRect();
      const c = p.getBoundingClientRect();
      const folga = Math.min(c.width * 0.16, r.width * 0.9);
      const falta = r.left < c.left + folga ? r.left - c.left - folga : r.right > c.right - folga ? r.right - c.right + folga : 0;
      if (Math.abs(falta) > 1) rolarPor(p, falta / escala(p, c), 0, comportamento);
    }
    if (!feitoDeCima && rolaDeCima(p)) {
      feitoDeCima = true;
      const c = p.getBoundingClientRect();
      const falta = faltaDeCima(el, bloco, c.top, c.height);
      if (falta) rolarPor(p, 0, falta / escala(p, c), comportamento);
    }
    // Uma janela que cabe na tela não faz rolar o que está atrás dela (o painel do player subia).
    if (p.matches(JANELAS) && p.getBoundingClientRect().height <= window.innerHeight + 1) return;
  }
  if (feitoDeCima) return;
  if (getComputedStyle(el).position === "fixed") return;
  const largo = document.documentElement.getBoundingClientRect().width || window.innerWidth;
  const k = largo / window.innerWidth || 1;
  const falta = faltaDeCima(el, bloco, 0, window.innerHeight * k);
  if (falta) window.scrollBy({ top: falta / k, behavior: comportamento });
}

function rolarPor(p: HTMLElement, x: number, y: number, behavior: ScrollBehavior) {
  if (typeof p.scrollBy === "function") p.scrollBy({ left: x, top: y, behavior });
  else { p.scrollLeft += x; p.scrollTop += y; }
}

/** Quanto rolar para o bloco do foco ficar à vista, com folga; 0 se já está bem. */
function faltaDeCima(el: HTMLElement, bloco: HTMLElement, topo: number, alto: number): number {
  const b = bloco.getBoundingClientRect();
  const r = b.height <= alto * 0.8 ? b : el.getBoundingClientRect();
  if (bloco !== el) {
    // Fileira de cartões: ela fica no meio, com um pedaço da de cima e da de baixo.
    const falta = r.top + r.height / 2 - (topo + alto / 2);
    return Math.abs(falta) > 4 ? falta : 0;
  }
  const margem = alto * 0.12;
  if (r.top < topo + margem) return r.top - topo - margem;
  if (r.bottom > topo + alto - margem) return Math.min(r.bottom - (topo + alto - margem), r.top - topo - margem);
  return 0;
}

/* ───────────── Andar ───────────── */

/** O filho direto de `pai` que contém `el`. */
function filhoDe(pai: Element, el: Element): Element | null {
  let f: Element | null = el;
  while (f && f.parentElement !== pai) f = f.parentElement;
  return f;
}

function irmao(pai: Element, el: Element, passo: 1 | -1): HTMLElement | null {
  for (let v = filhoDe(pai, el); v;) {
    v = passo > 0 ? v.nextElementSibling : v.previousElementSibling;
    const alvo = dentro(v);
    if (alvo) return alvo;
  }
  return null;
}

/** O que está escolhido num grupo (a aba aberta, a pílula ligada, o canal no ar, o episódio da vez). */
const ESCOLHIDO = "[aria-current='page'],[aria-current='true'],[aria-selected='true'],[aria-pressed='true'],[role='radio'][aria-checked='true']";

/** Onde o foco cai ao entrar num grupo (linha, coluna, painel) vindo de `de`. */
function entrar(grupo: Element, de: DOMRect, d: Direcao): HTMLElement | null {
  if (ehFocavel(grupo)) return visivel(grupo as HTMLElement) ? (grupo as HTMLElement) : null;
  const g = grupo.matches("[data-tv-linha],[data-tv-coluna]") ? grupo : grupo.querySelector("[data-tv-linha],[data-tv-coluna]") ?? grupo;
  if (g.hasAttribute("data-tv-memoria")) {
    // Já esteve aqui: volta para onde parou; se nunca esteve, começa do começo.
    const u = ultimos.get(g);
    const alvo = u && u.parentElement === g ? dentro(u) : null;
    if (alvo) return alvo;
    const escolhido = g.querySelector<HTMLElement>(ESCOLHIDO);
    if (escolhido && ehFocavel(escolhido) && visivel(escolhido)) return escolhido;
    return dentro(g.firstElementChild) ?? maisAlinhado(focaveisEm(g), de, d);
  }
  const escolhido = g.querySelector<HTMLElement>(ESCOLHIDO);
  if (escolhido && ehFocavel(escolhido) && visivel(escolhido)) return escolhido;
  return maisAlinhado(focaveisEm(g), de, d);
}

/** O mais na mesma reta: de cima para baixo, pela posição na largura; para os lados, pela altura. */
function maisAlinhado(lista: HTMLElement[], de: DOMRect, d: Direcao): HTMLElement | null {
  const lados = d === "esquerda" || d === "direita";
  const meio = lados ? de.top + de.height / 2 : de.left + Math.min(de.width / 2, 120);
  let melhor: HTMLElement | null = null;
  let menor = Infinity;
  for (const el of lista) {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    const ini = lados ? r.top : r.left;
    const fim = lados ? r.bottom : r.right;
    const longe = meio < ini ? ini - meio : meio > fim ? meio - fim : 0;
    if (longe < menor && visivel(el)) { menor = longe; melhor = el; }
  }
  return melhor;
}

/** A distância na direção pedida; Infinity quando não está nela. */
function distancia(a: DOMRect, b: DOMRect, d: Direcao): number {
  const vertical = d === "cima" || d === "baixo";
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  const bx = b.left + b.width / 2, by = b.top + b.height / 2;
  const f = 5;
  if (d === "cima" && by >= ay - f) return Infinity;
  if (d === "baixo" && by <= ay + f) return Infinity;
  if (d === "esquerda" && bx >= ax - f) return Infinity;
  if (d === "direita" && bx <= ax + f) return Infinity;
  // Para os lados, só o que está na mesma altura: a seta não pula para outra linha.
  const sobra = vertical ? Math.min(a.right, b.right) - Math.max(a.left, b.left) : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (!vertical && sobra <= 0) return Infinity;
  // E ao lado de verdade: os botões do destaque ficam escondidos embaixo da fileira em foco, e a seta para a
  // esquerda, no primeiro cartão, subia para eles em vez de abrir o menu.
  if (!vertical && Math.min(a.right, b.right) - Math.max(a.left, b.left) > Math.min(a.width, b.width) / 2) return Infinity;
  const reto = vertical ? (d === "cima" ? a.top - b.bottom : b.top - a.bottom) : (d === "esquerda" ? a.left - b.right : b.left - a.right);
  const lado = sobra > 0 ? 0 : -sobra;
  return Math.max(0, reto) * 1 + lado * 2.2 + (vertical ? Math.abs(bx - ax) * 0.02 : Math.abs(by - ay) * 0.4);
}

function porPosicao(de: HTMLElement, d: Direcao, raiz: ParentNode, menu: boolean): HTMLElement | null {
  const r = de.getBoundingClientRect();
  const lista: { el: HTMLElement; n: number }[] = [];
  for (const el of focaveisEm(raiz)) {
    if (el === de || de.contains(el)) continue;
    const c = el.getBoundingClientRect();
    if (!(c.width > 0 && c.height > 0)) continue;
    const n = distancia(r, c, d);
    if (n < Infinity) lista.push({ el, n });
  }
  lista.sort((x, y) => x.n - y.n);
  for (const { el } of lista) if ((menu || !el.closest(".menu-tv")) && visivel(el)) return el;
  return null;
}

/** Anda uma casa. Devolve false quando não há para onde ir. */
export function andar(d: Direcao): boolean {
  const raiz = area();
  if (!foco || !naPagina(foco) || !raiz.contains(foco) || !visivel(foco)) return comecar() || (d === "esquerda" && abrirMenu());
  const alvo = proximo(foco, d, raiz);
  if (!alvo) return false;
  if (alvo !== foco) focar(alvo);
  return true;
}

function proximo(de: HTMLElement, d: Direcao, raiz: HTMLElement): HTMLElement | null {
  const lados = d === "esquerda" || d === "direita";
  const passo = d === "direita" || d === "baixo" ? 1 : -1;
  const noMenu = !!de.closest(".menu-tv");
  if (noMenu && d === "direita") return sairDoMenu() ?? de;

  for (let p: HTMLElement | null = de.parentElement; p && raiz.contains(p); p = p.parentElement) {
    const naLinha = lados && p.hasAttribute("data-tv-linha");
    const naColuna = !lados && p.hasAttribute("data-tv-coluna");
    if (naLinha || naColuna) {
      const v = irmao(p, de, passo);
      if (v) return v;
    }
    if (!lados && p.hasAttribute("data-tv-pilha")) {
      const caixa = de.getBoundingClientRect();
      for (let v = filhoDe(p, de); v;) {
        v = passo > 0 ? v.nextElementSibling : v.previousElementSibling;
        const alvo = v && entrar(v, caixa, d);
        if (alvo) return alvo;
      }
      // Uma pilha dentro de outra (os episódios, com as temporadas em cima) passa para o bloco seguinte.
      if (d === "baixo" && !p.hasAttribute("data-tv-baixo") && !p.hasAttribute("data-tv-aberta")) return de;
    }
    const saida = p.getAttribute(`data-tv-${d}`);
    if (saida !== null) {
      // Só sai quem está na ponta: antes, o que há ao lado aqui dentro (as letras do teclado da busca).
      const aqui = porPosicao(de, d, p, noMenu);
      if (aqui) return aqui;
      if (!saida) return de;
      const destino = raiz.querySelector(saida);
      const alvo = destino && entrar(destino, de.getBoundingClientRect(), d);
      if (alvo) return alvo;
    }
    // No fim da fileira o foco fica onde está (à direita dela não há nada).
    if (naLinha && d === "direita" && !p.hasAttribute("data-tv-aberta")) return de;
    if (naColuna && !p.hasAttribute("data-tv-aberta")) return de;
    if (p === raiz) break;
  }

  const perto = porPosicao(de, d, raiz, false);
  if (perto) return perto;
  // Na ponta esquerda, a seta abre o menu lateral.
  if (d === "esquerda" && !noMenu && raiz === document.body) return itemDoMenu() ?? de;
  return de;
}

/* ───────────── O menu lateral ───────────── */

let antesDoMenu: HTMLElement | null = null;
function itemDoMenu(): HTMLElement | null {
  const menu = document.querySelector<HTMLElement>(".menu-tv");
  if (!menu || !menu.getClientRects().length || menu.closest("[inert]")) return null;
  antesDoMenu = foco;
  return menu.querySelector<HTMLElement>("[aria-current='page']") ?? menu.querySelector<HTMLElement>("[data-tv-inicio]") ?? dentro(menu);
}
function sairDoMenu(): HTMLElement | null {
  const a = antesDoMenu;
  if (a && naPagina(a) && visivel(a)) return a;
  return primeiro(area(), false);
}
/** Abre o menu lateral (o Voltar no Início). Devolve false quando a tela não tem menu ou ele já está aberto. */
export function abrirMenu(): boolean {
  if (foco?.closest(".menu-tv")) return false;
  const item = itemDoMenu();
  if (!item) return false;
  focar(item);
  return true;
}

/* ───────────── Onde o foco começa ───────────── */

function primeiro(raiz: ParentNode, menu: boolean): HTMLElement | null {
  const marcados = raiz.querySelectorAll<HTMLElement>("[data-tv-inicio]");
  for (let i = 0; i < marcados.length; i++) { const el = dentro(marcados[i]); if (el) return el; }
  for (const el of focaveisEm(raiz)) if ((menu || !el.closest(".menu-tv")) && visivel(el)) return el;
  return null;
}

/** Põe o foco no começo da tela (ou da janela aberta). */
export function comecar(menu = false): boolean {
  const el = primeiro(area(), menu);
  if (!el) return false;
  focar(el, { suave: false });
  return true;
}

/* ───────────── Voltar ───────────── */

const voltas: (() => boolean)[] = [];
/** A tela trata o Voltar antes de todo mundo (true: tratou). Devolve como parar. */
export function aoVoltar(f: () => boolean): () => void {
  voltas.push(f);
  return () => { const i = voltas.indexOf(f); if (i >= 0) voltas.splice(i, 1); };
}

export function voltar() {
  if (editando) { fecharTeclado(); return; }
  for (let i = voltas.length - 1; i >= 0; i--) if (voltas[i]()) return;
  // O Esc das janelas do app (ficha, painéis, avisos): quem fecha avisa com preventDefault.
  if (apertar("Escape", 27)) return;
  const rota = (window.location.hash.replace(/^#/, "").split("?")[0] || "/");
  if (rota !== "/" && rota !== "/login") { goBack("/"); return; }
  if (rota === "/" && abrirMenu()) return;
  pedirParaSair();
}

/* ───────────── Teclas ───────────── */

const teclas: ((tecla: string, e: KeyboardEvent) => boolean)[] = [];
/** A tela trata as setas e o OK antes do controle (true: tratou). Devolve como parar. */
export function aoTeclar(f: (tecla: string, e: KeyboardEvent) => boolean): () => void {
  teclas.push(f);
  return () => { const i = teclas.indexOf(f); if (i >= 0) teclas.splice(i, 1); };
}

const DIRECAO: Record<string, Direcao> = { ArrowUp: "cima", ArrowDown: "baixo", ArrowLeft: "esquerda", ArrowRight: "direita" };
/** Quanto a tecla esperou a tela ficar livre. */
const idade = (e: KeyboardEvent) => (e.timeStamp > 1e12 ? Date.now() : performance.now()) - e.timeStamp;
let ultimaSeta = 0;

function abrirTeclado(el: HTMLElement) {
  editando = el;
  el.focus({ preventScroll: true });
  // Android TV: um toque de verdade é o que abre o teclado.
  if (marcaTv() === "android") { el.click(); pedirTeclado(); }
}
function fecharTeclado() {
  const el = editando;
  editando = null;
  el?.blur();
  if (el && naPagina(el)) focar(el);
}

function aoApertar(e: KeyboardEvent) {
  const alvo = e.target as HTMLElement | null;
  const digitando = ehCampo(alvo) && alvo === editando;
  const d = DIRECAO[e.key];
  if (digitando) {
    // Com o teclado aberto, os lados andam nas letras; OK termina de digitar e desce.
    if (e.key === "Enter") {
      const campo = editando;
      fecharTeclado();
      // Formulário de um campo só (a busca): o OK envia. Nos outros, vai para o próximo.
      if (campo && proximo(campo, "baixo", area()) && campo.closest("form")) { e.preventDefault(); e.stopPropagation(); andar("baixo"); }
      return;
    }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    editando = null;
  }
  // A tecla de menu do controle (Fire TV, TV Box) abre as opções, como segurar o OK.
  if (e.key === "ContextMenu" && foco?.hasAttribute("data-tv-segura")) {
    e.preventDefault();
    e.stopPropagation();
    foco.dispatchEvent(new CustomEvent("tv:segurar", { bubbles: true }));
    return;
  }
  if (!d && e.key !== "Enter" && e.key !== " ") {
    for (let i = teclas.length - 1; i >= 0; i--) if (teclas[i](e.key, e)) { e.preventDefault(); e.stopPropagation(); return; }
    return;
  }
  if (alvo?.tagName === "TEXTAREA" && e.key === " ") return;

  if (d) {
    const agora = Date.now();
    // Setas acumuladas com a tela ocupada: andar por todas de uma vez passava do ponto.
    if (idade(e) > (e.repeat ? 300 : 1500) || (e.repeat && agora - ultimaSeta < 90)) { e.preventDefault(); e.stopPropagation(); return; }
    ultimaSeta = agora;
  }
  for (let i = teclas.length - 1; i >= 0; i--) if (teclas[i](e.key, e)) { e.preventDefault(); e.stopPropagation(); return; }

  if (d) {
    // Quem usa as setas dos lados para si (barra de tempo, volume): elas não mudam o foco.
    const lados = (d === "esquerda" || d === "direita") && foco && naPagina(foco) && document.activeElement === foco;
    if (lados && foco?.hasAttribute("data-tv-setas")) return;
    if (lados && foco?.tagName === "INPUT" && (foco as HTMLInputElement).type === "range") deslizar(foco as HTMLInputElement, d === "direita" ? 1 : -1);
    else andar(d);
    // Seta que o app não usou não pode cair na página (rolar) nem no vídeo da TV (pular sozinho).
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  // OK
  e.preventDefault();
  e.stopPropagation();
  if (e.repeat) return;
  if (!foco || !naPagina(foco)) { comecar(); return; }
  afundar(foco);
  if (ehCampo(foco)) { abrirTeclado(foco); return; }
  if (foco.tagName === "SELECT") { abrirEscolha(foco as HTMLSelectElement); return; }
  if (foco.hasAttribute("data-tv-segura")) {
    // O clique espera soltar: segurando, abrem as opções do cartão.
    const el = foco;
    window.clearTimeout(apertado?.relogio);
    apertado = { el, relogio: window.setTimeout(() => { apertado = null; el.dispatchEvent(new CustomEvent("tv:segurar", { bubbles: true })); }, 520) };
    return;
  }
  foco.click();
}

/**
 * Troca o valor de um campo como se a pessoa tivesse mexido nele. O React só vê a mudança pelo
 * setter do navegador; antes do Chrome 43 (LG até 2016) ele não fica no protótipo, e a troca direta basta.
 */
function porValor(el: HTMLInputElement | HTMLSelectElement, valor: string, evento: "input" | "change") {
  const doNavegador = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
  if (doNavegador) doNavegador.call(el, valor);
  else el.value = valor;
  el.dispatchEvent(new Event(evento, { bubbles: true }));
}

/** Um passo na barra deslizante (volume, brilho): a tecla traduzida (tv.ts) não mexe na do navegador, e na TV antiga todas são traduzidas. */
function deslizar(barra: HTMLInputElement, lado: 1 | -1) {
  const min = Number(barra.min || 0), max = Number(barra.max || 100);
  const v = String(Math.max(min, Math.min(max, Number(barra.value) + lado * (Number(barra.step) || 1))));
  if (v !== barra.value) porValor(barra, v, "input");
}

/** O que está com o OK apertado afunda na tela (styles/tv-movimento.css): a pessoa vê na hora que a TV ouviu. */
let fundo: { el: HTMLElement; relogio: number } | null = null;
function afundar(el: HTMLElement | null) {
  if (fundo) { window.clearTimeout(fundo.relogio); fundo.el.classList.remove("apertado"); fundo = null; }
  if (!el) return;
  el.classList.add("apertado");
  fundo = { el, relogio: window.setTimeout(() => afundar(null), 700) }; // há controle que não avisa que soltou
}

let apertado: { el: HTMLElement; relogio: number } | null = null;
function aoSoltar(e: KeyboardEvent) {
  if (e.key !== "Enter" && e.keyCode !== 13) return;
  afundar(null);
  if (!apertado) return;
  const { el, relogio } = apertado;
  apertado = null;
  window.clearTimeout(relogio);
  if (naPagina(el)) el.click();
}

/** A lista de um <select> na TV: o navegador dela abre uma pequena, difícil de usar com o controle. */
function abrirEscolha(sel: HTMLSelectElement) {
  const fundo = document.createElement("div");
  fundo.className = "tv-escolha";
  fundo.setAttribute("role", "dialog");
  fundo.setAttribute("aria-modal", "true");
  const caixa = document.createElement("div");
  caixa.className = "tv-escolha-caixa";
  const titulo = sel.getAttribute("aria-label") || sel.closest("label")?.querySelector("span,strong")?.textContent || "";
  if (titulo) { const h = document.createElement("h2"); h.textContent = titulo; caixa.appendChild(h); }
  const lista = document.createElement("div");
  lista.setAttribute("data-tv-coluna", "");
  const fechar = () => { tirar(); fundo.remove(); };
  const tirar = aoVoltar(() => { fechar(); return true; });
  Array.prototype.forEach.call(sel.options, (o: HTMLOptionElement, i: number) => {
    if (o.disabled) return;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = o.textContent;
    if (i === sel.selectedIndex) { b.setAttribute("aria-checked", "true"); b.setAttribute("data-tv-inicio", ""); }
    b.addEventListener("click", () => {
      fechar();
      if (sel.value !== o.value) porValor(sel, o.value, "change");
    });
    lista.appendChild(b);
  });
  caixa.appendChild(lista);
  fundo.appendChild(caixa);
  document.body.appendChild(fundo);
}

/* ───────────── O foco acompanha as mudanças da tela ───────────── */

function vigiar() {
  let janela: HTMLElement | null = null;
  const pilha: { janela: HTMLElement; antes: HTMLElement | null }[] = [];
  let agendado = 0;
  let semFoco = 0;

  const conferir = () => {
    agendado = 0;
    const nova = janelaDeCima();
    if (nova !== janela) {
      // As janelas que saíram da página (a ficha que deu lugar ao player) deixam para
      // a próxima o lugar de onde a pessoa veio: fechando tudo, o foco volta para lá.
      let antes: HTMLElement | null = null;
      const aberta = !!nova && pilha.some((p) => p.janela === nova);
      while (pilha.length && pilha[pilha.length - 1].janela !== nova && (aberta || !nova || !naPagina(pilha[pilha.length - 1].janela))) {
        antes = pilha.pop()?.antes ?? antes;
      }
      janela = nova;
      if (nova && !aberta) {
        // Abriu: o foco entra na janela.
        pilha.push({ janela: nova, antes: foco && naPagina(foco) && !nova.contains(foco) ? foco : antes });
        if (!foco || !nova.contains(foco)) { if (!comecar()) semFoco = Date.now(); }
      } else if (antes && naPagina(antes) && visivel(antes) && (!nova || nova.contains(antes))) focar(antes, { suave: false });
      else if (!foco || !naPagina(foco) || !visivel(foco) || (nova && !nova.contains(foco))) comecar();
      return;
    }
    // O elemento em foco saiu da tela (ou está na que vai saindo, Palco.tsx): o foco vai para o começo do que entrou no lugar.
    if (!foco || !naPagina(foco) || foco.closest(".tela-raiz.sai") || (janela && !janela.contains(foco))) {
      if (foco) { foco.classList.remove("dpad-focused"); foco = null; semFoco = Date.now(); }
      if (!semFoco) semFoco = Date.now();
      // Só o menu na tela: espera o conteúdo chegar (até 8 s), senão ele abria por cima de tudo.
      if (comecar(Date.now() - semFoco > 8000)) semFoco = 0;
      else pedir(300);
    }
  };
  const pedir = (ms = 70) => { if (!agendado) agendado = window.setTimeout(conferir, ms); };
  new MutationObserver(() => pedir()).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["inert", "role", "aria-modal", "hidden"] });
  pedir(0);
  window.setInterval(() => { if (!foco || !naPagina(foco) || (janela && !janela.contains(foco))) pedir(); }, 700);
}

/** Trocou de tela pelo menu: o foco sai dele e vai para a tela nova. */
export function irPara(rota: string) {
  if (foco?.closest(".menu-tv")) { foco.classList.remove("dpad-focused"); (document.activeElement as HTMLElement | null)?.blur?.(); foco = null; }
  antesDoMenu = null;
  esquecerLugares();
  navigate(rota);
}

let ligado = false;
/** Liga o controle remoto (uma vez, depois de montar o app). */
export function ligarControle() {
  if (ligado || !ehTv()) return;
  ligado = true;
  document.addEventListener("keydown", aoApertar, true);
  document.addEventListener("keyup", aoSoltar, true);
  definirVoltar(voltar);
  // Ponteiro (Magic Remote da LG, mouse na TV Box): o foco segue o clique e o que está embaixo dele.
  document.addEventListener("mousedown", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(FOCAVEIS);
    if (el && ehCampo(el)) editando = el;
  }, true);
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(FOCAVEIS);
    if (el && el !== foco && e.detail > 0) focar(el, { rolar: false });
  }, true);
  let mx = 0, my = 0;
  document.addEventListener("mousemove", (e) => {
    if (Math.abs(e.clientX - mx) + Math.abs(e.clientY - my) < 6) return;
    mx = e.clientX; my = e.clientY;
    const el = (e.target as Element | null)?.closest?.<HTMLElement>(FOCAVEIS);
    if (el && el !== foco && !editando && visivel(el)) focar(el, { rolar: false });
  }, { passive: true });
  // Foco que chega por outro caminho (autoFocus, focus() de uma tela) vira o foco do controle.
  document.addEventListener("focus", (e) => {
    const el = e.target as HTMLElement | null;
    if (!el || el === (document as unknown) || el === foco || !el.matches?.(FOCAVEIS)) return;
    if (ehCampo(el) && editando !== el) { el.blur(); focar(el); return; }
    focar(el);
  }, true);
  document.addEventListener("blur", (e) => { if (e.target === editando) editando = null; }, true);
  // LG: fechado o teclado da TV, o campo solta o foco e as setas voltam ao app.
  window.addEventListener("keyboardStateChange", (e) => {
    if ((e as CustomEvent<{ visibility?: boolean }>).detail?.visibility === false && editando) fecharTeclado();
  });
  vigiar();
}
